use std::fs;
use std::path::Path;
use std::process::Command;

use serde_json::{Value, json};

pub const WORKER: &str = "pawl";
const PROVIDER_LABEL: &str = "pawl";
const LOCAL_PORT: u16 = 8787;

fn label(value: &str) -> bool {
    (1..=63).contains(&value.len())
        && value
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-')
        && !value.starts_with('-')
        && !value.ends_with('-')
}

pub fn domain(value: &str) -> Result<String, String> {
    let domain = value.trim().to_ascii_lowercase();
    let domain = domain.strip_suffix('.').unwrap_or(&domain);
    let labels: Vec<&str> = domain.split('.').collect();
    let tld = labels.last().copied().unwrap_or_default();
    if domain.len() > 253
        || labels.len() < 2
        || !labels.iter().all(|part| label(part))
        || !(2..=63).contains(&tld.len())
        || !tld.bytes().all(|byte| byte.is_ascii_lowercase())
    {
        return Err(format!(
            "ROOT_DOMAIN must be a bare hostname such as example.com, not {value:?}."
        ));
    }
    Ok(domain.to_owned())
}

pub fn sender(root: &str) -> String {
    format!("Pawl <no-reply@{root}>")
}

pub fn issuer(root: &str) -> String {
    format!("https://{PROVIDER_LABEL}.{root}")
}

pub fn compatibility_date(root: &Path) -> Result<String, String> {
    let file = root.join("worker/wrangler.jsonc");
    let config =
        fs::read_to_string(&file).map_err(|error| format!("{}: {error}", file.display()))?;
    let start = config
        .find("\"compatibility_date\"")
        .ok_or("worker/wrangler.jsonc names no compatibility_date")?;
    config[start..]
        .split('"')
        .nth(3)
        .map(str::to_owned)
        .ok_or_else(|| "worker/wrangler.jsonc has an unreadable compatibility_date".to_owned())
}

fn short(sha: &str) -> Option<String> {
    let sha = sha.trim();
    (sha.len() >= 7 && sha.bytes().all(|byte| byte.is_ascii_hexdigit()))
        .then(|| sha[..7].to_owned())
}

pub fn build(root: &Path) -> String {
    std::env::var("GITHUB_SHA")
        .ok()
        .as_deref()
        .and_then(short)
        .or_else(|| {
            let output = Command::new("git")
                .args(["-c", "safe.directory=*", "rev-parse", "--short=7", "HEAD"])
                .current_dir(root)
                .output()
                .ok()?;
            short(&String::from_utf8(output.stdout).ok()?).filter(|_| output.status.success())
        })
        .unwrap_or_else(|| "dev".to_owned())
}

fn rate_limits(local: bool) -> Value {
    let limit = |production: u32| if local { 1000 } else { production };
    Value::Array(
        [
            ("AUTHORIZE_RATE_LIMIT", "3401", 30),
            ("TOKEN_RATE_LIMIT", "3402", 60),
            ("SIGNIN_RATE_LIMIT", "3403", 10),
            ("SIGNIN_TRY_LIMIT", "3404", 30),
            ("SIGNIN_FAILURE_LIMIT", "3405", 10),
        ]
        .into_iter()
        .map(|(name, namespace, production)| {
            json!({ "name": name, "namespace_id": namespace, "simple": { "limit": limit(production), "period": 60 } })
        })
        .collect(),
    )
}

pub struct Production<'a> {
    pub account_id: &'a str,
    pub root_domain: &'a str,
    pub d1_id: &'a str,
    pub compatibility_date: &'a str,
    pub build: &'a str,
}

pub fn production(input: &Production) -> Result<Value, String> {
    let root = domain(input.root_domain)?;
    Ok(json!({
        "name": WORKER,
        "account_id": input.account_id,
        "main": "../../worker/src/index.ts",
        "compatibility_date": input.compatibility_date,
        "workers_dev": false,
        "preview_urls": false,
        "observability": { "enabled": true },
        "assets": {
            "directory": "../../apps/key/dist",
            "binding": "ASSETS",
            "not_found_handling": "none",
            "run_worker_first": true,
        },
        "vars": {
            "ENVIRONMENT": "production",
            "BUILD": input.build,
            "PUBLIC_ORIGIN": issuer(&root),
            "ROOT_DOMAIN": root,
            "FROM_EMAIL": sender(&root),
        },
        "d1_databases": [{
            "binding": "DB",
            "database_name": WORKER,
            "database_id": input.d1_id,
            "migrations_dir": "../../worker/migrations",
        }],
        "ratelimits": rate_limits(false),
        "routes": [{ "pattern": format!("{PROVIDER_LABEL}.{root}"), "custom_domain": true }],
    }))
}

pub fn local(root: &Path, key_a: &str, key_b: &str) -> Result<Value, String> {
    let path = |relative: &str| root.join(relative).to_string_lossy().into_owned();
    Ok(json!({
        "name": format!("local-{WORKER}"),
        "main": path("worker/src/index.ts"),
        "compatibility_date": compatibility_date(root)?,
        "dev": { "port": LOCAL_PORT },
        "workers_dev": true,
        "preview_urls": false,
        "observability": { "enabled": true },
        "rules": [{ "type": "CompiledWasm", "globs": ["**/*.wasm"], "fallthrough": true }],
        "assets": {
            "directory": path("apps/key/dist"),
            "binding": "ASSETS",
            "not_found_handling": "none",
            "run_worker_first": true,
        },
        "vars": {
            "ENVIRONMENT": "development",
            "BUILD": build(root),
            "PUBLIC_ORIGIN": format!("http://localhost:{LOCAL_PORT}"),
            "ROOT_DOMAIN": "example.test",
            "FROM_EMAIL": sender("example.test"),
            "OIDC_KEY_A": key_a,
            "OIDC_KEY_B": key_b,
            "OIDC_SUB_SECRET": "local-pairwise-secret",
        },
        "d1_databases": [{
            "binding": "DB",
            "database_name": format!("local-{WORKER}"),
            "database_id": "00000000-0000-0000-0000-000000000000",
            "migrations_dir": path("worker/migrations"),
        }],
        "ratelimits": rate_limits(true),
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input() -> Production<'static> {
        Production {
            account_id: "account",
            root_domain: "Product.Test.",
            d1_id: "d1-id",
            compatibility_date: "2026-06-05",
            build: "3ff810f",
        }
    }

    fn root() -> std::path::PathBuf {
        crate::root()
    }

    #[test]
    fn normalises_a_root_domain_and_refuses_anything_but_a_hostname() {
        assert_eq!(domain(" Example.COM. ").unwrap(), "example.com");
        for bad in [
            "https://example.com",
            "example.com/",
            "example",
            "exa mple.com",
            "-a.com",
            "a.c0m",
            "",
            "example.com:443",
        ] {
            assert!(domain(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn is_one_worker_with_one_database_and_no_namespace_named_pawl() {
        let config = production(&input()).unwrap();
        assert_eq!(config["name"], "pawl");
        assert_eq!(config["d1_databases"][0]["database_name"], "pawl");
        assert_eq!(config["d1_databases"][0]["database_id"], "d1-id");
        assert!(config.get("kv_namespaces").is_none());
    }

    #[test]
    fn answers_only_on_its_own_domains_in_production() {
        assert_eq!(production(&input()).unwrap()["workers_dev"], false);
        let local = local(&root(), "key", "key").unwrap();
        assert_eq!(local["workers_dev"], true);
    }

    #[test]
    fn derives_every_origin_and_the_sender_from_the_root_domain() {
        let vars = &production(&input()).unwrap()["vars"];
        assert_eq!(vars["PUBLIC_ORIGIN"], "https://pawl.product.test");
        assert!(vars.get("OIDC_ISSUER").is_none());
        assert_eq!(vars["ROOT_DOMAIN"], "product.test");
        assert_eq!(vars["FROM_EMAIL"], "Pawl <no-reply@product.test>");
        assert_eq!(vars["ENVIRONMENT"], "production");
    }

    #[test]
    fn attaches_only_the_provider_host_and_names_its_issuer() {
        let config = production(&Production {
            account_id: "account",
            root_domain: "example.test",
            d1_id: "d1-id",
            compatibility_date: "2026-06-05",
            build: "3ff810f",
        })
        .unwrap();
        assert_eq!(config["routes"].as_array().unwrap().len(), 1);
        assert_eq!(config["routes"][0]["pattern"], "pawl.example.test");
        assert_eq!(config["routes"][0]["custom_domain"], true);
        assert_eq!(config["vars"]["PUBLIC_ORIGIN"], "https://pawl.example.test");
        assert_eq!(issuer("example.test"), "https://pawl.example.test");
    }

    #[test]
    fn serves_the_one_app_and_binds_no_other_worker() {
        let config = production(&input()).unwrap();
        assert_eq!(config["assets"]["directory"], "../../apps/key/dist");
        assert!(config.get("services").is_none());
        assert!(config["vars"].get("ESTATE_MANIFEST").is_none());
        let local = local(&root(), "key", "key").unwrap();
        assert!(local.get("services").is_none());
        assert!(local["vars"].get("ESTATE_MANIFEST").is_none());
    }

    #[test]
    fn keeps_production_limits_tight_and_lets_a_local_suite_through() {
        let limit = |config: &Value| config["ratelimits"][0]["simple"]["limit"].clone();
        assert_eq!(limit(&production(&input()).unwrap()), 30);
        assert_eq!(limit(&local(&root(), "key", "key").unwrap()), 1000);
    }

    #[test]
    fn counts_sign_ins_at_the_edge() {
        let config = production(&input()).unwrap();
        let named = |name: &str| {
            config["ratelimits"]
                .as_array()
                .unwrap()
                .iter()
                .find(|entry| entry["name"] == name)
                .map(|entry| entry["simple"]["limit"].clone())
        };
        assert_eq!(named("SIGNIN_RATE_LIMIT"), Some(json!(10)));
        assert_eq!(named("SIGNIN_TRY_LIMIT"), Some(json!(30)));
        assert_eq!(named("SIGNIN_FAILURE_LIMIT"), Some(json!(10)));
    }

    #[test]
    fn renders_a_local_worker_with_two_throwaway_keys() {
        let config = local(&root(), "local-key-a", "local-key-b").unwrap();
        assert_eq!(config["name"], "local-pawl");
        assert_eq!(config["d1_databases"][0]["database_name"], "local-pawl");
        assert_eq!(config["vars"]["OIDC_KEY_A"], "local-key-a");
        assert_eq!(config["vars"]["OIDC_KEY_B"], "local-key-b");
        assert!(config["vars"].get("OIDC_KEY_C").is_none());
        assert!(config["vars"].get("OIDC_SIGNING_KEY").is_none());
        assert!(config["vars"].get("OIDC_ISSUER").is_none());
        assert_eq!(config["vars"]["PUBLIC_ORIGIN"], "http://localhost:8787");
        assert_eq!(config["dev"]["port"], 8787);
    }

    #[test]
    fn carries_the_build_the_title_block_reads() {
        assert_eq!(production(&input()).unwrap()["vars"]["BUILD"], "3ff810f");
        let built = local(&root(), "key", "key").unwrap();
        let build = built["vars"]["BUILD"].as_str().unwrap();
        assert!(build == "dev" || short(build).as_deref() == Some(build));
    }

    #[test]
    fn shortens_a_commit_to_seven_hex_digits_and_refuses_anything_else() {
        assert_eq!(
            short("3ff810f5a1b2c3d4e5f60718293a4b5c6d7e8f90").as_deref(),
            Some("3ff810f")
        );
        assert_eq!(
            short(
                " 3ff810f
"
            )
            .as_deref(),
            Some("3ff810f")
        );
        for bad in ["", "3ff81", "not-a-commit", "3ff810g"] {
            assert_eq!(short(bad), None, "{bad}");
        }
    }

    #[test]
    fn renders_the_origin_the_app_is_built_with_for_every_row_of_the_shared_table() {
        let file = root().join("tooling/e2e/fixture/issuers.json");
        let table: Vec<Value> = serde_json::from_str(&fs::read_to_string(file).unwrap()).unwrap();
        assert!(table.len() >= 3);
        for row in table {
            let rendered = match row["root"].as_str().filter(|text| !text.is_empty()) {
                None => local(&root(), "key", "key").unwrap(),
                Some(root_domain) => production(&Production {
                    root_domain,
                    ..input()
                })
                .unwrap(),
            };
            assert_eq!(rendered["vars"]["PUBLIC_ORIGIN"], row["origin"], "{row}");
        }
    }

    #[test]
    fn renders_on_the_compatibility_date_of_the_workers_own_config() {
        let date = compatibility_date(&root()).unwrap();
        assert_eq!(
            local(&root(), "key", "key").unwrap()["compatibility_date"],
            date.as_str()
        );
    }
}
