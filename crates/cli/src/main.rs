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

fn register(args: &[String], local: bool) -> Result<(), String> {
    let confidential = !has(args, "--public");
    let secret = confidential.then(keygen::secret);
    let scopes = values(args, "--scope");
    let registration = client::Registration {
        id: value(args, "--id").map_or_else(client::new_id, str::to_owned),
        name: value(args, "--name").ok_or(USAGE)?.to_owned(),
        redirect_uris: values(args, "--redirect-uri"),
        post_logout_redirect_uris: values(args, "--post-logout"),
        backchannel_logout_uri: value(args, "--backchannel").map(str::to_owned),
        trust: value(args, "--trust").unwrap_or("outside").to_owned(),
        confidential,
        scopes: if scopes.is_empty() {
            vec!["openid".into(), "email".into(), "profile".into()]
        } else {
            scopes
        },
        homepage: value(args, "--homepage").map(str::to_owned),
        test_suite: has(args, "--test-suite"),
    };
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
