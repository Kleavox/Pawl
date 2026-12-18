mod admin;
mod client;
mod d1;
mod deploy;
mod keygen;
mod render;
mod rotate;

use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::{env, fs};

const USAGE: &str = "usage:
  pawl deploy
  pawl render --local [--out <dir>]
  pawl keygen
  pawl keys rotate
  pawl keys placed
  pawl client register --name <name> --redirect-uri <uri> [--redirect-uri <uri> ...]
                       [--id <slug>] [--trust first_party|outside] [--post-logout <uri> ...]
                       [--backchannel <uri>] [--scope <scope> ...] [--homepage <uri>]
                       [--public] [--test-suite] [--local]
                       [--allow everyone|owner] [--allow-email <address or @domain> ...]
                       [--require-passkey]
  pawl admin promote --email <address> [--local]
  pawl admin promote --list [--local]
  pawl admin disable <email> [--local]
  pawl admin enable <email> [--local]";

fn value<'a>(args: &'a [String], flag: &str) -> Option<&'a str> {
    args.iter()
        .position(|arg| arg == flag)
        .and_then(|index| args.get(index + 1))
        .map(String::as_str)
}

fn values(args: &[String], flag: &str) -> Vec<String> {
    args.windows(2)
        .filter(|pair| pair[0] == flag)
        .map(|pair| pair[1].clone())
        .collect()
}

fn has(args: &[String], flag: &str) -> bool {
    args.iter().any(|arg| arg == flag)
}

pub fn root() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .ancestors()
        .nth(2)
        .map(Path::to_path_buf)
        .unwrap_or_default()
}

fn render_local(args: &[String]) -> Result<(), String> {
    let root = root();
    let out = root.join(value(args, "--out").unwrap_or(".wrangler/local"));
    let config = render::local(
        &root,
        &keygen::generate().signing_key,
        &keygen::generate().signing_key,
    )?;
    fs::create_dir_all(&out).map_err(|error| format!("{}: {error}", out.display()))?;
    let file = out.join("pawl.json");
    fs::write(&file, format!("{config:#}\n"))
        .map_err(|error| format!("{}: {error}", file.display()))?;
    println!("Rendered {}.", file.display());
    Ok(())
}

fn access_rule(args: &[String]) -> Result<(client::Access, Vec<String>), String> {
    if let Some(arg) = args.iter().find(|arg| {
        arg.to_ascii_lowercase().starts_with("--al")
            && !matches!(arg.as_str(), "--allow" | "--allow-email")
    }) {
        return Err(format!("Unknown flag {arg}."));
    }
    let emails = values(args, "--allow-email");
    if emails.len() != args.iter().filter(|arg| *arg == "--allow-email").count() {
        return Err("--allow-email needs an address or @domain.".into());
    }
    let access = if has(args, "--allow") {
        client::Access::parse(value(args, "--allow").unwrap_or_default())?
    } else if emails.is_empty() {
        client::Access::Everyone
    } else {
        client::Access::Listed
    };
    Ok((access, emails))
}

fn passkey_rule(args: &[String]) -> Result<bool, String> {
    if let Some(arg) = args.iter().find(|arg| {
        arg.to_ascii_lowercase().starts_with("--req") && arg.as_str() != "--require-passkey"
    }) {
        return Err(format!("Unknown flag {arg}."));
    }
    Ok(has(args, "--require-passkey"))
}

fn registration(args: &[String]) -> Result<client::Registration, String> {
    let scopes = values(args, "--scope");
    let (access, allowed_emails) = access_rule(args)?;
    let require_passkey = passkey_rule(args)?;
    Ok(client::Registration {
        id: value(args, "--id").map_or_else(client::new_id, str::to_owned),
        name: value(args, "--name").ok_or(USAGE)?.to_owned(),
        redirect_uris: values(args, "--redirect-uri"),
        post_logout_redirect_uris: values(args, "--post-logout"),
        backchannel_logout_uri: value(args, "--backchannel").map(str::to_owned),
        trust: value(args, "--trust").unwrap_or("outside").to_owned(),
        confidential: !has(args, "--public"),
        scopes: if scopes.is_empty() {
            vec!["openid".into(), "email".into(), "profile".into()]
        } else {
            scopes
        },
        homepage: value(args, "--homepage").map(str::to_owned),
        test_suite: has(args, "--test-suite"),
        access,
        allowed_emails,
        require_passkey,
    })
}

fn register(args: &[String], local: bool) -> Result<(), String> {
    let registration = registration(args)?;
    let secret = registration.confidential.then(keygen::secret);
    d1::run(&client::prepare(&registration, secret.as_deref())?, local)?;
    println!("\nRegistered {}.", registration.id);
    if let Some(secret) = secret {
        println!(
            "\nIts client secret is below. It is shown once and Pawl keeps only its hash:\n\n  {secret}\n\nPut it where the client reads it, then clear this terminal."
        );
    }
    Ok(())
}

fn run(args: &[String]) -> Result<(), String> {
    let local = has(args, "--local");
    let words: Vec<&str> = args
        .iter()
        .map(String::as_str)
        .filter(|arg| *arg != "--")
        .collect();
    match words.as_slice() {
        ["render", ..] if local => render_local(args),
        ["deploy", ..] => deploy::run(),
        ["keygen", ..] => {
            let generated = keygen::generate();
            println!(
                "OIDC_KEY_A={}\nOIDC_SUB_SECRET={}\nkid={}\n\n{}",
                generated.signing_key,
                generated.sub_secret,
                generated.kid,
                keygen::HINT
            );
            Ok(())
        }
        ["keys", "rotate", ..] => rotate::run(),
        ["keys", "placed", ..] => rotate::run_placed(),
        ["client", "register", ..] => register(args, local),
        ["admin", "promote", ..] => {
            admin::promote(value(args, "--email"), has(args, "--list"), local)
        }
        ["admin", verb @ ("disable" | "enable"), rest @ ..] => admin::set_disabled(
            value(args, "--email")
                .or_else(|| rest.iter().copied().find(|word| !word.starts_with("--"))),
            *verb == "disable",
            local,
        ),
        _ => Err(USAGE.to_owned()),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("\n{message}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use client::Access;

    fn args(words: &[&str]) -> Vec<String> {
        words.iter().map(|word| (*word).to_owned()).collect()
    }

    fn sql(words: &[&str]) -> Result<String, String> {
        let mut all = args(&[
            "--name",
            "Docs",
            "--redirect-uri",
            "https://docs.example.test/cb",
        ]);
        all.extend(args(words));
        client::prepare(&registration(&all)?, Some("s"))
    }

    #[test]
    fn a_list_beside_a_rule_that_is_not_listed_is_refused_from_the_flags_to_the_statement() {
        for rule in ["owner", "everyone"] {
            assert_eq!(
                sql(&["--allow", rule, "--allow-email", "x@y.z"]),
                Err("Only a listed rule has an access list.".to_owned()),
                "{rule}"
            );
        }
    }

    #[test]
    fn the_flags_reach_the_statement_as_the_rule_and_its_list() {
        assert!(sql(&[]).unwrap().ends_with(", 'everyone', '[]')"));
        assert!(
            sql(&["--allow", "owner"])
                .unwrap()
                .ends_with(", 'owner', '[]')")
        );
        for words in [
            &["--allow-email", "X@Y.z", "--allow-email", "@w.test"][..],
            &[
                "--allow",
                "listed",
                "--allow-email",
                "X@Y.z",
                "--allow-email",
                "@w.test",
            ][..],
        ] {
            assert!(
                sql(words)
                    .unwrap()
                    .ends_with(r#", 'listed', '["x@y.z","@w.test"]')"#),
                "{words:?}"
            );
        }
        assert_eq!(
            sql(&["--allow", "listed"]),
            Err("An access list needs at least one address or @domain.".to_owned())
        );
    }

    #[test]
    fn require_passkey_reaches_the_statement_and_a_near_miss_is_refused() {
        assert!(sql(&[]).unwrap().contains("'now'), 0, NULL,"));
        assert!(
            sql(&["--require-passkey"])
                .unwrap()
                .contains("'now'), 1, NULL,")
        );
        for flag in [
            "--require-passkeys",
            "--require-passkey=yes",
            "--Require-Passkey",
            "--requirepasskey",
        ] {
            assert_eq!(sql(&[flag]), Err(format!("Unknown flag {flag}.")), "{flag}");
        }
    }

    #[test]
    fn no_flag_is_everyone() {
        assert_eq!(
            access_rule(&args(&["--name", "x"])),
            Ok((Access::Everyone, Vec::new()))
        );
    }

    #[test]
    fn allow_names_the_rule() {
        for (word, rule) in [
            ("everyone", Access::Everyone),
            ("owner", Access::Owner),
            ("listed", Access::Listed),
        ] {
            assert_eq!(
                access_rule(&args(&["--allow", word])),
                Ok((rule, Vec::new())),
                "{word}"
            );
        }
    }

    #[test]
    fn allow_email_alone_means_listed_and_keeps_every_value_in_order() {
        assert_eq!(
            access_rule(&args(&[
                "--allow-email",
                "b@x.com",
                "--allow-email",
                "@y.com"
            ])),
            Ok((
                Access::Listed,
                vec!["b@x.com".to_owned(), "@y.com".to_owned()]
            ))
        );
    }

    #[test]
    fn allow_email_beside_allow_keeps_the_stated_rule_for_prepare_to_judge() {
        assert_eq!(
            access_rule(&args(&["--allow", "owner", "--allow-email", "a@x.com"])),
            Ok((Access::Owner, vec!["a@x.com".to_owned()]))
        );
        assert_eq!(
            access_rule(&args(&["--allow", "listed", "--allow-email", "a@x.com"])),
            Ok((Access::Listed, vec!["a@x.com".to_owned()]))
        );
    }

    #[test]
    fn refuses_a_near_miss_of_an_access_flag_instead_of_ignoring_it() {
        for (words, flag) in [
            (&["--allow=owner"][..], "--allow=owner"),
            (&["--alow", "owner"][..], "--alow"),
            (&["--allow-emails", "x@y.z"][..], "--allow-emails"),
            (&["--allow-email=a@x.com"][..], "--allow-email=a@x.com"),
            (&["--name", "x", "--alow", "owner"][..], "--alow"),
            (&["--Allow", "owner"][..], "--Allow"),
            (&["--ALLOW-EMAIL", "a@x.com"][..], "--ALLOW-EMAIL"),
        ] {
            assert_eq!(
                access_rule(&args(words)),
                Err(format!("Unknown flag {flag}.")),
                "{words:?}"
            );
        }
    }

    #[test]
    fn refuses_a_rule_word_that_is_not_one_and_a_flag_with_no_value() {
        for words in [
            &["--allow", "nobody"][..],
            &["--allow", ""][..],
            &["--name", "x", "--allow"][..],
            &["--allow", "--allow-email", "a@x.com"][..],
        ] {
            assert_eq!(
                access_rule(&args(words)),
                Err("Access is everyone, owner or listed.".to_owned()),
                "{words:?}"
            );
        }
        for words in [
            &["--allow-email"][..],
            &["--allow-email", "a@x.com", "--allow-email"][..],
        ] {
            assert_eq!(
                access_rule(&args(words)),
                Err("--allow-email needs an address or @domain.".to_owned()),
                "{words:?}"
            );
        }
    }
}
