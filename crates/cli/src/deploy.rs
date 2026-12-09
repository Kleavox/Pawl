use std::collections::BTreeMap;
use std::path::Path;
use std::{env, fs};

use crate::d1::{self, capture, find, scratch, wrangler};
use crate::render::{self, Production, WORKER};
use crate::{admin, keygen, root, rotate};

const REQUIRED: [&str; 4] = [
    "CLOUDFLARE_API_TOKEN",
    "CLOUDFLARE_ACCOUNT_ID",
    "ROOT_DOMAIN",
    "ADMIN_EMAIL",
];

pub const OUTSIDE: [&str; 6] = [
    "RESEND_API_KEY",
    "TURNSTILE_SECRET_KEY",
    "GOOGLE_CLIENT_ID",
    "GOOGLE_CLIENT_SECRET",
    "GITHUB_CLIENT_ID",
    "GITHUB_CLIENT_SECRET",
];

pub const MADE: [&str; 5] = [
    "OIDC_KEY_A",
    "OIDC_KEY_B",
    "OIDC_KEY_C",
    "OIDC_SUB_SECRET",
    "IP_HASH_SECRET",
];

const DIST: &str = "apps/key/dist";
const DEV_FALLBACK: &str = "dev-fallback";

fn built_files(dir: &Path, found: &mut Vec<(bool, String)>) -> Result<(), String> {
    let entries = fs::read_dir(dir).map_err(|error| format!("{}: {error}", dir.display()))?;
    for entry in entries {
        let path = entry.map_err(|error| error.to_string())?.path();
        if path.is_dir() {
            built_files(&path, found)?;
            continue;
        }
        let script = path.extension().is_some_and(|extension| extension == "js");
        if script
            || path
                .extension()
                .is_some_and(|extension| extension == "html")
        {
            let text = fs::read_to_string(&path)
                .map_err(|error| format!("{}: {error}", path.display()))?;
            found.push((script, text));
        }
    }
    Ok(())
}

pub fn production_build(dist: &Path, issuer: &str) -> Result<(), String> {
    let rebuild = "Rebuild it with ROOT_DOMAIN and VITE_TURNSTILE_SITE_KEY set (pnpm build), then deploy again. Nothing was deployed.";
    if !dist.is_dir() {
        return Err(format!("Refusing to deploy: {DIST} is missing. {rebuild}"));
    }
    let mut files = Vec::new();
    built_files(dist, &mut files)?;
    let mut faults = Vec::new();
    if !files.iter().any(|(_, text)| text.contains(issuer)) {
        faults.push(format!(
            "was not built for {issuer} (ROOT_DOMAIN was not the production domain)"
        ));
    }
    if files
        .iter()
        .any(|(script, text)| *script && text.contains(DEV_FALLBACK))
    {
        faults.push(
            "still carries the Turnstile development fallback (VITE_TURNSTILE_SITE_KEY was not set)"
                .to_owned(),
        );
    }
    if faults.is_empty() {
        return Ok(());
    }
    Err(format!(
        "Refusing to deploy: {DIST} {}. {rebuild}",
        faults.join(", and ")
    ))
}

pub fn missing_settings(get: impl Fn(&str) -> Option<String>) -> Vec<&'static str> {
    REQUIRED
        .iter()
        .chain(OUTSIDE.iter())
        .copied()
        .filter(|name| get(name).is_none_or(|value| value.trim().is_empty()))
        .collect()
}

pub fn held_secrets(listed: Result<String, String>) -> Result<Vec<String>, String> {
    let text = match listed {
        Ok(text) => text,
        Err(error)
            if error.contains("10007")
                || error.to_lowercase().contains("does not exist")
                || error.contains(&format!("Worker \"{WORKER}\" not found")) =>
        {
            return Ok(Vec::new());
        }
        Err(error) => return Err(error),
    };
    let start = text.find('[').unwrap_or(0);
    let parsed: serde_json::Value = serde_json::from_str(&text[start..])
        .map_err(|_| format!("Could not read the Worker's secret names:\n{text}"))?;
    Ok(parsed
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|entry| entry["name"].as_str().map(str::to_owned))
        .collect())
}

pub fn to_make(held: &[String]) -> Vec<&'static str> {
    MADE.iter()
        .copied()
        .filter(|name| !held.iter().any(|held| held == name))
        .collect()
}

fn clock_for(made: &[&str]) -> Option<&'static str> {
    made.iter()
        .any(|name| name.starts_with("OIDC_KEY_"))
        .then_some(rotate::ROTATED_SQL)
}

fn make(name: &str) -> String {
    if name.starts_with("OIDC_KEY_") {
        keygen::generate().signing_key
    } else {
        keygen::secret()
    }
}

fn status(args: &[&str]) -> Result<(), String> {
    let status = wrangler()
        .args(args)
        .status()
        .map_err(|error| format!("could not run wrangler: {error}"))?;
    if status.success() {
        Ok(())
    } else {
        Err(format!("wrangler {} exited with {status}.", args.join(" ")))
    }
}

fn found_or_created(
    list: &[&str],
    create: &[&str],
    key: &str,
    id: &str,
    what: &str,
) -> Result<String, String> {
    if let Some(found) = find(&capture(list)?, key, WORKER, id)? {
        println!("Using the existing {what} {WORKER}.");
        return Ok(found);
    }
    println!("Creating the {what} {WORKER}.");
    capture(create)?;
    find(&capture(list)?, key, WORKER, id)?
        .ok_or_else(|| format!("The {what} {WORKER} was created but cannot be found."))
}

fn write_private(file: &Path, contents: &str) -> Result<(), String> {
    let mut options = fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut options, 0o600);
    let mut handle = options
        .open(file)
        .map_err(|error| format!("{}: {error}", file.display()))?;
    std::io::Write::write_all(&mut handle, contents.as_bytes()).map_err(|error| error.to_string())
}

fn refusal(account: Option<&serde_json::Value>) -> Option<&'static str> {
    let Some(account) = account else {
        return Some(
            "ADMIN_EMAIL has no account yet. Sign up with it, verify it, then deploy again.",
        );
    };
    if account["role"] == "ADMIN" {
        return Some("The account in ADMIN_EMAIL is already an admin.");
    }
    if account["email_verified_at"].is_null() {
        return Some(
            "The address in ADMIN_EMAIL is not verified yet; verify it, then deploy again. Nobody was promoted.",
        );
    }
    None
}

fn promotion(email: &str) -> String {
    format!(
        "UPDATE users SET role='ADMIN', updated_at=datetime('now') WHERE email='{email}' AND email_verified_at IS NOT NULL"
    )
}

fn promote_admin(email: &str) -> String {
    let email = email.trim().to_lowercase();
    if !admin::safe_email(&email) {
        return "ADMIN_EMAIL is not a usable address; nobody was promoted.".into();
    }
    let Ok(rows) = d1::query(
        &format!("SELECT role, email_verified_at FROM users WHERE email = '{email}'"),
        false,
    ) else {
        return "Could not look up the account in ADMIN_EMAIL; nobody was promoted.".into();
    };
    if let Some(message) = refusal(rows.first()) {
        return message.into();
    }
    if d1::run(&promotion(&email), false).is_err() {
        return "Could not promote the account in ADMIN_EMAIL.".into();
    }
    "Promoted the account in ADMIN_EMAIL to admin.".into()
}

fn setting(name: &str) -> String {
    env::var(name).unwrap_or_default().trim().to_owned()
}

pub trait Remote {
    fn migrate(&mut self) -> Result<(), String>;
    fn sql(&mut self, sql: &str) -> Result<(), String>;
    fn held(&mut self) -> Result<Vec<String>, String>;
    fn deploy(&mut self, secrets: &BTreeMap<String, String>) -> Result<(), String>;
}

fn unset(secrets: &BTreeMap<String, String>, held: &[String]) -> Vec<&'static str> {
    MADE.iter()
        .chain(OUTSIDE.iter())
        .copied()
        .filter(|name| {
            let sent = secrets
                .get(*name)
                .is_some_and(|value| !value.trim().is_empty());
            !sent && !held.iter().any(|held| held == name)
        })
        .collect()
}

pub fn ship(
    remote: &mut impl Remote,
    outside: BTreeMap<String, String>,
) -> Result<Vec<&'static str>, String> {
    remote.migrate().map_err(|error| {
        format!(
            "d1 migrations apply failed. Nothing was deployed.
{error}"
        )
    })?;
    remote.sql(rotate::SEED_SQL)?;

    let held = remote.held()?;
    let made: BTreeMap<&'static str, String> = to_make(&held)
        .into_iter()
        .map(|name| (name, make(name)))
        .collect();
    let mut secrets = outside;
    for (name, value) in &made {
        secrets.insert((*name).to_owned(), value.clone());
    }
    let gone = unset(&secrets, &held);
    if !gone.is_empty() {
        return Err(format!(
            "Refusing to deploy: {} would be missing from the Worker after the make step. Nothing was deployed.",
            gone.join(", ")
        ));
    }
    let names: Vec<&'static str> = made.keys().copied().collect();
    if let Some(sql) = clock_for(&names) {
        remote.sql(sql)?;
    }
    remote.deploy(&secrets)?;
    Ok(names)
}

struct Live {
    config_path: String,
}

impl Remote for Live {
    fn migrate(&mut self) -> Result<(), String> {
        status(&[
            "d1",
            "migrations",
            "apply",
            "DB",
            "--remote",
            "--config",
            &self.config_path,
        ])
    }

    fn sql(&mut self, sql: &str) -> Result<(), String> {
        d1::run(sql, false)
    }

    fn held(&mut self) -> Result<Vec<String>, String> {
        held_secrets(capture(&[
            "secret", "list", "--name", WORKER, "--format", "json",
        ]))
    }

    fn deploy(&mut self, secrets: &BTreeMap<String, String>) -> Result<(), String> {
        let dir = scratch("secrets")?;
        let secrets_file = dir.0.join("secrets.json");
        write_private(
            &secrets_file,
            &serde_json::to_string(secrets).map_err(|error| error.to_string())?,
        )?;
        status(&[
            "deploy",
            "--strict",
            "--config",
            &self.config_path,
            "--secrets-file",
            &secrets_file.to_string_lossy(),
        ])
    }
}

pub fn run() -> Result<(), String> {
    let missing = missing_settings(|name| env::var(name).ok());
    if !missing.is_empty() {
        return Err(format!(
            "Missing deployment settings: {}.\nSet them in GitHub: Settings → Secrets and variables → Actions.",
            missing.join(", ")
        ));
    }
    let root_dir = root();
    let root_domain = render::domain(&setting("ROOT_DOMAIN"))?;
    let admin_email = setting("ADMIN_EMAIL").to_lowercase();
    if !admin::safe_email(&admin_email) {
        return Err("ADMIN_EMAIL must be a plain address such as you@example.com.".into());
    }

    production_build(&root_dir.join(DIST), &render::issuer(&root_domain))?;

    let d1_id = found_or_created(
        &["d1", "list", "--json"],
        &["d1", "create", WORKER, "--location", "apac"],
        "name",
        "uuid",
        "D1 database",
    )?;

    let config = render::production(&Production {
        account_id: &setting("CLOUDFLARE_ACCOUNT_ID"),
        root_domain: &root_domain,
        d1_id: &d1_id,
        compatibility_date: &render::compatibility_date(&root_dir)?,
        build: &render::build(&root_dir),
    })?;
    let out = root_dir.join(".wrangler/deploy");
    fs::create_dir_all(&out).map_err(|error| format!("{}: {error}", out.display()))?;
    let config_file = out.join("pawl.json");
    fs::write(&config_file, format!("{config:#}\n")).map_err(|error| error.to_string())?;
    let config_path = config_file.to_string_lossy().into_owned();

    let outside: BTreeMap<String, String> = OUTSIDE
        .iter()
        .map(|name| ((*name).to_owned(), setting(name)))
        .collect();
    let made = ship(&mut Live { config_path }, outside)?;

    if made.is_empty() {
        println!("The Worker already held every secret Pawl makes; none was replaced.");
    } else {
        println!(
            "Made and stored the secrets the Worker did not hold: {}.",
            made.join(", ")
        );
    }
    println!("{}", promote_admin(&admin_email));
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD;
    use p256::SecretKey;
    use p256::pkcs8::DecodePrivateKey;

    #[test]
    fn names_every_missing_setting_at_once() {
        let set = ["CLOUDFLARE_API_TOKEN", "ROOT_DOMAIN", "RESEND_API_KEY"];
        let missing = missing_settings(|name| set.contains(&name).then(|| "value".to_owned()));
        assert!(missing.contains(&"CLOUDFLARE_ACCOUNT_ID"));
        assert!(missing.contains(&"TURNSTILE_SECRET_KEY"));
        assert!(!missing.contains(&"ROOT_DOMAIN"));
        assert!(missing.contains(&"ADMIN_EMAIL"));
        assert!(missing_settings(|_| Some("  ".into())).contains(&"ROOT_DOMAIN"));
    }

    #[test]
    fn makes_only_what_the_worker_does_not_hold() {
        assert_eq!(to_make(&[]), MADE.to_vec());
        let held = vec!["OIDC_KEY_B".to_owned(), "RESEND_API_KEY".to_owned()];
        assert_eq!(
            to_make(&held),
            [
                "OIDC_KEY_A",
                "OIDC_KEY_C",
                "OIDC_SUB_SECRET",
                "IP_HASH_SECRET"
            ]
        );
        let all: Vec<String> = MADE.iter().map(|name| (*name).to_owned()).collect();
        assert!(to_make(&all).is_empty());
    }

    #[test]
    fn reads_the_secret_names_a_worker_holds_and_treats_a_missing_worker_as_none() {
        let listed = r#"[{"name":"OIDC_KEY_A","type":"secret_text"}]"#;
        assert_eq!(held_secrets(Ok(listed.into())).unwrap(), ["OIDC_KEY_A"]);
        assert!(
            held_secrets(Err(
                "This Worker does not exist on your account. [code: 10007]".into()
            ))
            .unwrap()
            .is_empty()
        );
        assert!(
            held_secrets(Err(
                "wrangler secret exited with exit status: 1:\n✘ [ERROR] Worker \"pawl\" not found.\n  If this is a new Worker, run `wrangler deploy` first to create it.".into()
            ))
            .unwrap()
            .is_empty()
        );
        assert!(held_secrets(Err("Authentication error [code: 10000]".into())).is_err());
        assert!(held_secrets(Err("Account \"x\" not found.".into())).is_err());
    }

    #[test]
    fn promotes_only_an_account_whose_address_is_verified() {
        let unverified = serde_json::json!({ "role": "USER", "email_verified_at": null });
        assert!(refusal(Some(&unverified)).unwrap().contains("not verified"));
        let verified = serde_json::json!({ "role": "USER", "email_verified_at": "2026-10-12" });
        assert_eq!(refusal(Some(&verified)), None);
        let admin = serde_json::json!({ "role": "ADMIN", "email_verified_at": "2026-10-12" });
        assert!(refusal(Some(&admin)).unwrap().contains("already"));
        assert!(refusal(None).unwrap().contains("no account"));
        assert!(promotion("a@example.com").ends_with("AND email_verified_at IS NOT NULL"));
    }

    #[test]
    fn makes_a_signing_key_for_every_slot_and_fresh_secrets_otherwise() {
        for slot in rotate::SLOTS {
            let der = STANDARD
                .decode(make(&rotate::secret_name(slot)))
                .expect("base64");
            assert!(SecretKey::from_pkcs8_der(&der).is_ok(), "{slot}");
        }
        assert_ne!(make("OIDC_SUB_SECRET"), make("OIDC_SUB_SECRET"));
        assert_ne!(make("OIDC_KEY_A"), make("OIDC_KEY_A"));
    }

    #[test]
    fn starts_the_rotation_clock_whenever_it_makes_a_signing_key() {
        for slot in rotate::SLOTS {
            let made = [rotate::secret_name(slot)];
            let names: Vec<&str> = made.iter().map(String::as_str).collect();
            assert_eq!(clock_for(&names), Some(rotate::ROTATED_SQL), "{slot}");
        }
        assert_eq!(
            clock_for(&["OIDC_KEY_A", "OIDC_KEY_B", "OIDC_KEY_C", "OIDC_SUB_SECRET"]),
            Some(rotate::ROTATED_SQL)
        );
        assert!(rotate::ROTATED_SQL.contains("'rotated_at'"));
        assert!(rotate::ROTATED_SQL.contains("strftime('%Y-%m-%dT%H:%M:%fZ', 'now')"));
    }

    #[test]
    fn leaves_the_rotation_clock_alone_when_it_makes_no_signing_key() {
        assert_eq!(clock_for(&[]), None);
        assert_eq!(clock_for(&["OIDC_SUB_SECRET", "IP_HASH_SECRET"]), None);
    }

    #[derive(Default)]
    struct Fake {
        held: Vec<String>,
        fail_migrate: bool,
        fail_sql: Option<&'static str>,
        fail_deploy: bool,
        calls: Vec<String>,
        deployed: Vec<BTreeMap<String, String>>,
    }

    impl Remote for Fake {
        fn migrate(&mut self) -> Result<(), String> {
            self.calls.push("migrate".into());
            if self.fail_migrate {
                return Err("wrangler d1 migrations apply exited with exit status: 1.".into());
            }
            Ok(())
        }

        fn sql(&mut self, sql: &str) -> Result<(), String> {
            let name = if sql == rotate::SEED_SQL {
                "seed"
            } else if sql == rotate::ROTATED_SQL {
                "clock"
            } else {
                "sql"
            };
            self.calls.push(name.into());
            if self.fail_sql == Some(name) {
                return Err(format!("wrangler exited with {name}."));
            }
            Ok(())
        }

        fn held(&mut self) -> Result<Vec<String>, String> {
            self.calls.push("held".into());
            Ok(self.held.clone())
        }

        fn deploy(&mut self, secrets: &BTreeMap<String, String>) -> Result<(), String> {
            self.calls.push("deploy".into());
            if self.fail_deploy {
                return Err("wrangler deploy exited with exit status: 1.".into());
            }
            self.deployed.push(secrets.clone());
            Ok(())
        }
    }

    fn outside() -> BTreeMap<String, String> {
        OUTSIDE
            .iter()
            .map(|name| ((*name).to_owned(), format!("value of {name}")))
            .collect()
    }

    #[test]
    fn migrates_seeds_makes_and_deploys_in_that_order_with_every_secret_present() {
        let mut fake = Fake::default();
        let made = ship(&mut fake, outside()).unwrap();
        assert_eq!(fake.calls, ["migrate", "seed", "held", "clock", "deploy"]);
        let mut every = MADE.to_vec();
        every.sort_unstable();
        assert_eq!(made, every);
        let sent = &fake.deployed[0];
        for name in MADE.iter().chain(OUTSIDE.iter()) {
            assert!(
                sent.get(*name).is_some_and(|value| !value.is_empty()),
                "{name}"
            );
        }
    }

    #[test]
    fn replaces_no_secret_the_worker_already_holds() {
        let mut fake = Fake {
            held: MADE.iter().map(|name| (*name).to_owned()).collect(),
            ..Fake::default()
        };
        let made = ship(&mut fake, outside()).unwrap();
        assert!(made.is_empty());
        assert_eq!(fake.calls, ["migrate", "seed", "held", "deploy"]);
        let sent = &fake.deployed[0];
        assert!(MADE.iter().all(|name| !sent.contains_key(*name)));
        assert_eq!(sent.len(), OUTSIDE.len());
    }

    #[test]
    fn refuses_and_runs_nothing_after_a_failed_migration_and_names_it() {
        let mut fake = Fake {
            fail_migrate: true,
            ..Fake::default()
        };
        let error = ship(&mut fake, outside()).unwrap_err();
        assert_eq!(fake.calls, ["migrate"]);
        assert!(error.contains("d1 migrations apply failed"), "{error}");
        assert!(error.contains("Nothing was deployed"), "{error}");
        assert!(error.contains("exit status: 1"), "{error}");
        assert!(fake.deployed.is_empty());
    }

    #[test]
    fn refuses_to_deploy_when_a_required_secret_is_missing_after_the_make_step() {
        for gone in OUTSIDE {
            let mut settings = outside();
            settings.remove(gone);
            let mut fake = Fake::default();
            let error = ship(&mut fake, settings).unwrap_err();
            assert!(error.contains(gone), "{error}");
            assert!(error.contains("Nothing was deployed"), "{error}");
            assert_eq!(fake.calls, ["migrate", "seed", "held"], "{gone}");
            assert!(fake.deployed.is_empty());
        }
    }

    #[test]
    fn counts_a_secret_set_to_nothing_as_missing() {
        for blank in ["", "   "] {
            let mut settings = outside();
            settings.insert("RESEND_API_KEY".into(), blank.into());
            let mut fake = Fake::default();
            let error = ship(&mut fake, settings).unwrap_err();
            assert!(error.contains("RESEND_API_KEY"), "{error}");
            assert_eq!(fake.calls, ["migrate", "seed", "held"]);
        }
    }

    #[test]
    fn counts_a_secret_the_worker_holds_as_present_even_when_it_is_not_resent() {
        let mut settings = outside();
        settings.remove("GITHUB_CLIENT_ID");
        let mut fake = Fake {
            held: vec!["GITHUB_CLIENT_ID".into()],
            ..Fake::default()
        };
        assert!(ship(&mut fake, settings).is_ok());
        assert_eq!(fake.calls.last().unwrap(), "deploy");
    }

    #[test]
    fn stops_at_the_first_step_that_fails() {
        for (step, expected) in [
            ("seed", vec!["migrate", "seed"]),
            ("clock", vec!["migrate", "seed", "held", "clock"]),
        ] {
            let mut fake = Fake {
                fail_sql: Some(step),
                ..Fake::default()
            };
            assert!(ship(&mut fake, outside()).is_err(), "{step}");
            assert_eq!(fake.calls, expected, "{step}");
            assert!(fake.deployed.is_empty(), "{step}");
        }
        let mut fake = Fake {
            fail_deploy: true,
            ..Fake::default()
        };
        assert!(ship(&mut fake, outside()).unwrap_err().contains("deploy"));
    }

    #[test]
    fn makes_the_slots_the_ring_names_and_no_retired_key() {
        for slot in rotate::SLOTS {
            assert!(MADE.contains(&rotate::secret_name(slot).as_str()), "{slot}");
        }
        assert!(!MADE.iter().any(|name| name.contains("SIGNING_KEY")));
        let held: Vec<String> = ["OIDC_KEY_A", "OIDC_KEY_C"].map(str::to_owned).to_vec();
        assert!(to_make(&held).contains(&"OIDC_KEY_B"));
        assert!(!to_make(&held).contains(&"OIDC_KEY_A"));
    }

    fn dist(label: &str, files: &[(&str, &str)]) -> crate::d1::Scratch {
        let dir = scratch(label).unwrap();
        for (name, text) in files {
            let path = dir.0.join(name);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(path, text).unwrap();
        }
        dir
    }

    const ISSUER: &str = "https://pawl.example.com";

    #[test]
    fn refuses_a_missing_dist_and_says_what_to_build() {
        let dir = dist("dist-missing", &[]);
        let error = production_build(&dir.0.join("none"), ISSUER).unwrap_err();
        assert!(error.contains("apps/key/dist"), "{error}");
        assert!(error.contains("missing"), "{error}");
        assert!(error.contains("VITE_TURNSTILE_SITE_KEY"), "{error}");
        assert!(error.contains("Nothing was deployed"), "{error}");
    }

    #[test]
    fn refuses_a_dist_built_for_another_issuer() {
        let dir = dist(
            "dist-local",
            &[
                ("assets/index-a.js", r#"{issuer:"http://localhost:8787"}"#),
                ("index.html", "<title>http://localhost:8787</title>"),
            ],
        );
        let error = production_build(&dir.0, ISSUER).unwrap_err();
        assert!(error.contains(ISSUER), "{error}");
        assert!(error.contains("ROOT_DOMAIN"), "{error}");
        assert!(!error.contains("development fallback"), "{error}");
        assert!(error.contains("Nothing was deployed"), "{error}");
    }

    #[test]
    fn refuses_a_dist_that_still_carries_the_turnstile_fallback() {
        let dir = dist(
            "dist-fallback",
            &[(
                "assets/index-a.js",
                r#"{issuer:"https://pawl.example.com"};submit("dev-fallback")"#,
            )],
        );
        let error = production_build(&dir.0, ISSUER).unwrap_err();
        assert!(error.contains("development fallback"), "{error}");
        assert!(error.contains("VITE_TURNSTILE_SITE_KEY"), "{error}");
        assert!(!error.contains("was not built for"), "{error}");
    }

    #[test]
    fn names_both_faults_of_a_local_build_at_once() {
        let dir = dist(
            "dist-both",
            &[(
                "assets/index-a.js",
                r#"{issuer:"http://localhost:8787"};"dev-fallback""#,
            )],
        );
        let error = production_build(&dir.0, ISSUER).unwrap_err();
        assert!(error.contains("was not built for"), "{error}");
        assert!(error.contains("development fallback"), "{error}");
    }

    #[test]
    fn accepts_a_production_dist_whether_the_issuer_sits_in_a_script_or_a_page() {
        let in_script = dist(
            "dist-script",
            &[
                (
                    "assets/index-a.js",
                    r#"{issuer:"https://pawl.example.com"}"#,
                ),
                ("assets/font.woff2", "dev-fallback"),
            ],
        );
        assert_eq!(production_build(&in_script.0, ISSUER), Ok(()));
        let in_page = dist(
            "dist-page",
            &[
                ("assets/index-a.js", "console.log(1)"),
                ("index.html", "<code>https://pawl.example.com</code>"),
            ],
        );
        assert_eq!(production_build(&in_page.0, ISSUER), Ok(()));
    }
}
