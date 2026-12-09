use std::io::Write;
use std::process::Stdio;

use serde_json::Value;

use crate::d1::{self, capture, wrangler};
use crate::deploy::held_secrets;
use crate::keygen;
use crate::render::WORKER;

pub const SLOTS: [&str; 3] = ["A", "B", "C"];
const REST_HOURS: f64 = 24.0;

pub const SEED_SQL: &str =
    "INSERT OR IGNORE INTO settings (key, value) VALUES ('signing_slot', 'A')";

const STATE_SQL: &str = "SELECT \
    (SELECT value FROM settings WHERE key = 'signing_slot') AS slot, \
    (SELECT value FROM settings WHERE key = 'rotated_at') AS rotated_at, \
    (SELECT (julianday('now') - julianday(value)) * 24 FROM settings WHERE key = 'rotated_at') AS hours";

pub trait Remote {
    fn state(&mut self) -> Result<Vec<Value>, String>;
    fn held(&mut self) -> Result<Vec<String>, String>;
    fn put_secret(&mut self, name: &str, value: &str) -> Result<(), String>;
    fn run(&mut self, sql: &str) -> Result<(), String>;
}

pub fn secret_name(slot: &str) -> String {
    format!("OIDC_KEY_{slot}")
}

fn put_args(name: &str) -> Vec<String> {
    ["secret", "put", name, "--name", WORKER]
        .map(str::to_owned)
        .to_vec()
}

pub const ROTATED_SQL: &str = "INSERT INTO settings (key, value) VALUES ('rotated_at', strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))\n\
     ON CONFLICT(key) DO UPDATE SET value = excluded.value;";

fn move_sql(to: &str) -> String {
    format!("{ROTATED_SQL}\nUPDATE settings SET value = '{to}' WHERE key = 'signing_slot';")
}

fn resting(row: &Value) -> Result<(), String> {
    if row["rotated_at"].is_null() {
        return Ok(());
    }
    match row["hours"].as_f64() {
        Some(hours) if hours >= REST_HOURS => Ok(()),
        Some(hours) => Err(format!(
            "The signing key was rotated {:.1} hours ago. Rotations are at least {REST_HOURS} hours apart; try again in {:.1} hours. Nothing was changed.",
            hours.max(0.0),
            REST_HOURS - hours.max(0.0)
        )),
        None => Err(
            "settings.rotated_at is not a time SQLite can read; fix it before rotating. Nothing was changed."
                .into(),
        ),
    }
}

pub fn rotate(remote: &mut impl Remote) -> Result<String, String> {
    let rows = remote.state()?;
    let row = rows.first().ok_or("Could not read the signing settings.")?;
    let current = row["slot"]
        .as_str()
        .and_then(|slot| SLOTS.iter().position(|name| *name == slot))
        .ok_or("settings.signing_slot is missing or names no slot. Run pawl deploy first. Nothing was changed.")?;
    resting(row)?;

    let next = SLOTS[(current + 1) % 3];
    let previous = SLOTS[(current + 2) % 3];
    let held = remote.held()?;
    if !held.contains(&secret_name(next)) {
        return Err(format!(
            "{} is not set on the Worker, so the pointer cannot move to slot {next}. Run pawl deploy first. Nothing was changed.",
            secret_name(next)
        ));
    }

    let fresh = keygen::generate();
    remote.put_secret(&secret_name(previous), &fresh.signing_key)?;
    remote.run(&move_sql(next)).map_err(|error| {
        format!(
            "{} is written with a new key (kid {}), but the signing pointer could not move: {error}\nThe pointer did not move: slot {} still signs. The rotation clock may already be written, and then `pawl keys rotate` refuses for 24 hours as a key rotated moments ago. To finish now, run this against the remote D1 database `pawl` (it is safe to run twice):\n{}",
            secret_name(previous),
            fresh.kid,
            SLOTS[current],
            move_sql(next)
        )
    })?;
    Ok(format!(
        "Rotated. Slot {previous} now holds a new key (kid {}); signing moved from slot {} to slot {next}, and slot {} stays published until the next rotation.",
        fresh.kid, SLOTS[current], SLOTS[current]
    ))
}

pub fn placed(remote: &mut impl Remote) -> Result<String, String> {
    let rows = remote.state()?;
    let row = rows.first().ok_or("Could not read the signing settings.")?;
    let current = row["slot"]
        .as_str()
        .and_then(|slot| SLOTS.iter().position(|name| *name == slot))
        .ok_or("settings.signing_slot is missing or names no slot. Run pawl deploy first. Nothing was changed.")?;
    let next = secret_name(SLOTS[(current + 1) % 3]);
    remote.run(ROTATED_SQL).map_err(|error| {
        format!(
            "The 24 hour rest could not be started: {error}\nThe key in {next} is published already, so do not run `pawl keys rotate` until 24 hours have passed."
        )
    })?;
    Ok(format!(
        "The 24 hour rest has started. The key in {next} is published now; `pawl keys rotate` will not move the pointer to it before 24 hours have passed, so every client has seen it by then."
    ))
}

pub struct Live;

impl Remote for Live {
    fn state(&mut self) -> Result<Vec<Value>, String> {
        d1::query(STATE_SQL, false)
    }

    fn held(&mut self) -> Result<Vec<String>, String> {
        held_secrets(capture(&[
            "secret", "list", "--name", WORKER, "--format", "json",
        ]))
    }

    fn put_secret(&mut self, name: &str, value: &str) -> Result<(), String> {
        let mut child = wrangler()
            .args(put_args(name))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|error| format!("could not run wrangler: {error}"))?;
        {
            let mut stdin = child.stdin.take().ok_or("wrangler took no input")?;
            stdin
                .write_all(value.as_bytes())
                .map_err(|error| format!("could not hand the key to wrangler: {error}"))?;
        }
        let output = child
            .wait_with_output()
            .map_err(|error| format!("could not run wrangler: {error}"))?;
        if output.status.success() {
            Ok(())
        } else {
            Err(format!(
                "wrangler secret put {name} exited with {}:\n{}",
                output.status,
                String::from_utf8_lossy(&output.stderr)
            ))
        }
    }

    fn run(&mut self, sql: &str) -> Result<(), String> {
        d1::run(sql, false)
    }
}

pub fn run() -> Result<(), String> {
    println!("{}", rotate(&mut Live)?);
    Ok(())
}

pub fn run_placed() -> Result<(), String> {
    println!("{}", placed(&mut Live)?);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use base64::Engine;
    use base64::engine::general_purpose::STANDARD;
    use p256::SecretKey;
    use p256::pkcs8::DecodePrivateKey;
    use serde_json::json;

    #[derive(Default)]
    struct Fake {
        rows: Vec<Value>,
        held: Vec<String>,
        fail_put: bool,
        fail_run: bool,
        calls: Vec<String>,
        put: Vec<(String, String)>,
        sql: Vec<String>,
    }

    fn at(slot: &str, rotated: Option<f64>) -> Fake {
        let row = match rotated {
            Some(hours) => {
                json!({ "slot": slot, "rotated_at": "2026-12-05T00:00:00.000Z", "hours": hours })
            }
            None => json!({ "slot": slot, "rotated_at": null, "hours": null }),
        };
        Fake {
            rows: vec![row],
            held: SLOTS.iter().map(|slot| secret_name(slot)).collect(),
            ..Fake::default()
        }
    }

    impl Remote for Fake {
        fn state(&mut self) -> Result<Vec<Value>, String> {
            self.calls.push("state".into());
            Ok(self.rows.clone())
        }

        fn held(&mut self) -> Result<Vec<String>, String> {
            self.calls.push("held".into());
            Ok(self.held.clone())
        }

        fn put_secret(&mut self, name: &str, value: &str) -> Result<(), String> {
            self.calls.push(format!("put {name}"));
            if self.fail_put {
                return Err(format!("wrangler secret put {name} exited with 1"));
            }
            self.put.push((name.to_owned(), value.to_owned()));
            Ok(())
        }

        fn run(&mut self, sql: &str) -> Result<(), String> {
            self.calls.push("run".into());
            self.sql.push(sql.to_owned());
            if self.fail_run {
                return Err("wrangler exited with exit status: 1.".into());
            }
            Ok(())
        }
    }

    #[test]
    fn from_slot_a_writes_slot_c_then_moves_the_pointer_to_b() {
        let mut fake = at("A", None);
        let message = rotate(&mut fake).unwrap();
        assert_eq!(fake.calls, ["state", "held", "put OIDC_KEY_C", "run"]);
        assert_eq!(fake.put.len(), 1);
        let der = STANDARD.decode(&fake.put[0].1).expect("base64");
        assert!(SecretKey::from_pkcs8_der(&der).is_ok());
        assert!(fake.sql[0].contains("SET value = 'B' WHERE key = 'signing_slot'"));
        assert!(fake.sql[0].contains("'rotated_at'"));
        assert!(
            fake.sql[0].find("rotated_at").unwrap() < fake.sql[0].find("signing_slot").unwrap()
        );
        assert!(message.contains("Slot C now holds a new key"));
        assert!(message.contains("from slot A to slot B"));
    }

    #[test]
    fn walks_the_ring_one_slot_at_a_time() {
        for (from, written, moved) in [("A", "C", "B"), ("B", "A", "C"), ("C", "B", "A")] {
            let mut fake = at(from, None);
            rotate(&mut fake).unwrap();
            assert_eq!(fake.put[0].0, format!("OIDC_KEY_{written}"), "from {from}");
            assert!(
                fake.sql[0].contains(&format!("SET value = '{moved}'")),
                "from {from}"
            );
        }
    }

    #[test]
    fn writes_a_new_key_each_time_never_one_the_ring_already_holds() {
        let mut first = at("A", None);
        let mut second = at("A", None);
        rotate(&mut first).unwrap();
        rotate(&mut second).unwrap();
        assert_ne!(first.put[0].1, second.put[0].1);
    }

    #[test]
    fn refuses_a_second_rotation_within_24_hours_and_changes_nothing() {
        for hours in [0.0, 3.5, 23.9, -2.0] {
            let mut fake = at("B", Some(hours));
            let error = rotate(&mut fake).unwrap_err();
            assert!(error.contains("24"), "{hours}: {error}");
            assert_eq!(fake.calls, ["state"], "{hours}");
        }
    }

    #[test]
    fn allows_the_rotation_once_24_hours_have_passed() {
        for hours in [24.0, 30.0, 4000.0] {
            let mut fake = at("B", Some(hours));
            assert!(rotate(&mut fake).is_ok(), "{hours}");
            assert_eq!(fake.calls.last().unwrap(), "run");
        }
    }

    #[test]
    fn refuses_a_rotated_at_it_cannot_read_rather_than_skip_the_rest() {
        let mut fake = at("A", None);
        fake.rows = vec![json!({ "slot": "A", "rotated_at": "soon", "hours": null })];
        assert!(rotate(&mut fake).is_err());
        assert_eq!(fake.calls, ["state"]);
    }

    #[test]
    fn refuses_a_pointer_it_cannot_read() {
        for row in [
            json!({ "slot": null, "rotated_at": null, "hours": null }),
            json!({ "slot": "D", "rotated_at": null, "hours": null }),
        ] {
            let mut fake = at("A", None);
            fake.rows = vec![row];
            assert!(rotate(&mut fake).unwrap_err().contains("signing_slot"));
            assert_eq!(fake.calls, ["state"]);
        }
        let mut empty = at("A", None);
        empty.rows = Vec::new();
        assert!(rotate(&mut empty).is_err());
    }

    #[test]
    fn will_not_point_at_a_slot_the_worker_does_not_hold() {
        let mut fake = at("A", None);
        fake.held = vec!["OIDC_KEY_A".into(), "OIDC_KEY_C".into()];
        let error = rotate(&mut fake).unwrap_err();
        assert!(error.contains("OIDC_KEY_B"));
        assert_eq!(fake.calls, ["state", "held"]);
    }

    #[test]
    fn leaves_the_pointer_alone_when_the_secret_cannot_be_written() {
        let mut fake = at("A", None);
        fake.fail_put = true;
        assert!(rotate(&mut fake).is_err());
        assert_eq!(fake.calls, ["state", "held", "put OIDC_KEY_C"]);
        assert!(fake.sql.is_empty());
    }

    #[test]
    fn writes_the_clock_before_it_moves_the_pointer() {
        let sql = move_sql("B");
        let clock = sql.find("'rotated_at'").unwrap();
        let pointer = sql
            .find("SET value = 'B' WHERE key = 'signing_slot'")
            .unwrap();
        assert!(clock < pointer, "{sql}");
        assert!(sql.contains(ROTATED_SQL.trim_end_matches(';')));
    }

    #[test]
    fn says_what_is_left_when_the_pointer_cannot_move_after_the_key_was_written() {
        let mut fake = at("A", None);
        fake.fail_run = true;
        let error = rotate(&mut fake).unwrap_err();
        assert_eq!(fake.calls, ["state", "held", "put OIDC_KEY_C", "run"]);
        assert!(error.contains("OIDC_KEY_C is written"), "{error}");
        assert!(error.contains("pointer did not move"), "{error}");
        assert!(error.contains("slot A still signs"), "{error}");
        assert!(
            error.contains("wrangler exited with exit status: 1."),
            "{error}"
        );
        assert!(!error.contains(fake.put[0].1.as_str()));
    }

    #[test]
    fn does_not_promise_a_rerun_the_24_hour_rest_would_refuse() {
        let mut fake = at("A", None);
        fake.fail_run = true;
        let error = rotate(&mut fake).unwrap_err();
        assert!(!error.contains("safe to run it again"), "{error}");
        assert!(error.contains("24 hours"), "{error}");
        assert!(error.contains("rotated"), "{error}");
        assert!(
            error.contains("UPDATE settings SET value = 'B' WHERE key = 'signing_slot'"),
            "{error}"
        );

        let mut resting = at("A", Some(0.5));
        let refusal = rotate(&mut resting).unwrap_err();
        assert!(refusal.contains("24"), "{refusal}");
    }

    #[test]
    fn starts_the_rest_when_a_key_was_put_in_the_next_slot_by_hand() {
        let mut fake = at("A", None);
        let message = placed(&mut fake).unwrap();
        assert_eq!(fake.calls, ["state", "run"]);
        assert_eq!(fake.sql, [ROTATED_SQL]);
        assert!(message.contains("24 hours"), "{message}");
        assert!(message.contains("OIDC_KEY_B"), "{message}");
    }

    #[test]
    fn will_not_start_a_rest_it_cannot_tie_to_a_slot() {
        for row in [
            json!({ "slot": null, "rotated_at": null, "hours": null }),
            json!({ "slot": "D", "rotated_at": null, "hours": null }),
        ] {
            let mut fake = at("A", None);
            fake.rows = vec![row];
            assert!(placed(&mut fake).unwrap_err().contains("signing_slot"));
            assert_eq!(fake.calls, ["state"]);
        }
    }

    #[test]
    fn leaves_the_clock_alone_when_it_cannot_be_written() {
        let mut fake = at("A", Some(30.0));
        fake.fail_run = true;
        let error = placed(&mut fake).unwrap_err();
        assert!(error.contains("rest"), "{error}");
        assert!(
            error.contains("wrangler exited with exit status: 1."),
            "{error}"
        );
    }

    #[test]
    fn never_prints_a_secret_value() {
        let mut fake = at("A", None);
        let message = rotate(&mut fake).unwrap();
        let value = &fake.put[0].1;
        assert!(!message.contains(value.as_str()));
        assert!(!fake.sql[0].contains(value.as_str()));
    }

    #[test]
    fn hands_the_key_to_wrangler_on_stdin_never_in_its_arguments() {
        assert_eq!(
            put_args("OIDC_KEY_C"),
            ["secret", "put", "OIDC_KEY_C", "--name", "pawl"]
        );
        assert_eq!(secret_name("B"), "OIDC_KEY_B");
    }

    #[test]
    fn seeds_the_pointer_without_overwriting_one_that_exists() {
        assert!(SEED_SQL.starts_with("INSERT OR IGNORE INTO settings"));
        assert!(SEED_SQL.contains("'signing_slot', 'A'"));
    }
}
