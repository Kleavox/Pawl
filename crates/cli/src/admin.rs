use crate::d1;

fn made_of(text: &str, extra: &[u8]) -> bool {
    text.bytes()
        .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || extra.contains(&byte))
}

pub fn safe_email(email: &str) -> bool {
    let Some((local, domain)) = email.split_once('@') else {
        return false;
    };
    let Some((host, top)) = domain.rsplit_once('.') else {
        return false;
    };
    !local.is_empty()
        && made_of(local, b"._%+-")
        && !host.is_empty()
        && made_of(host, b".-")
        && top.len() >= 2
        && top.bytes().all(|byte| byte.is_ascii_lowercase())
}

fn print_admins(local: bool) -> Result<(), String> {
    let admins = d1::query(
        "SELECT email, role FROM users WHERE role='ADMIN' ORDER BY email",
        local,
    )?;
    if admins.is_empty() {
        println!("\nNo ADMIN accounts exist yet.");
        return Ok(());
    }
    println!("\nCurrent admins:");
    for admin in admins {
        println!("  {}", admin["email"].as_str().unwrap_or_default());
    }
    Ok(())
}

pub fn address(email: Option<&str>, usage: &str) -> Result<String, String> {
    let raw = email.ok_or(usage)?;
    let email = raw.trim().to_lowercase();
    if !safe_email(&email) {
        return Err(format!(
            "Refusing to use an unsafe or malformed email: {raw}"
        ));
    }
    Ok(email)
}

pub fn disabling_sql(email: &str) -> String {
    format!(
        "UPDATE users SET disabled_at = datetime('now'), auth_version = auth_version + 1, updated_at = datetime('now') WHERE email = '{email}' AND disabled_at IS NULL"
    )
}

pub fn enabling_sql(email: &str) -> String {
    format!(
        "UPDATE users SET disabled_at = NULL, updated_at = datetime('now') WHERE email = '{email}' AND disabled_at IS NOT NULL"
    )
}

fn wanted(account: Option<&serde_json::Value>, email: &str, disable: bool) -> Result<bool, String> {
    let account = account.ok_or_else(|| format!("No account for {email}."))?;
    Ok(account["disabled_at"].is_null() == disable)
}

pub fn set_disabled(email: Option<&str>, disable: bool, local: bool) -> Result<(), String> {
    let verb = if disable { "disable" } else { "enable" };
    let email = address(
        email,
        &format!("Missing the address. Usage: pawl admin {verb} you@example.com [--local]"),
    )?;
    let accounts = d1::query(
        &format!("SELECT email, role, disabled_at FROM users WHERE email = '{email}'"),
        local,
    )?;
    if !wanted(accounts.first(), &email, disable)? {
        println!("{email} is already {verb}d. Nothing to do.");
        return Ok(());
    }
    let changed = d1::changes(
        &if disable {
            disabling_sql(&email)
        } else {
            enabling_sql(&email)
        },
        local,
    )?;
    println!("{}", report(&email, disable, changed));
    Ok(())
}

fn report(email: &str, disable: bool, changed: u64) -> String {
    let verb = if disable { "disabled" } else { "enabled" };
    if changed == 0 {
        return format!("No change: {email} was already {verb}, or no longer matches.");
    }
    if disable {
        format!(
            "
Disabled {email}. Every session it held has ended, no sign-in method accepts it and no token is refreshed for it."
        )
    } else {
        format!(
            "
Enabled {email}. It can sign in again; the sessions it held before stay ended, and so do the refresh tokens made in them. The grants stand, so an app needs no new consent: its next sign-in simply goes through."
        )
    }
}

pub fn promote(email: Option<&str>, list: bool, local: bool) -> Result<(), String> {
    if list {
        return print_admins(local);
    }
    let email = address(
        email,
        "Missing --email. Usage: pawl admin promote --email you@example.com [--local]",
    )?;
    let accounts = d1::query(
        &format!("SELECT email, role, email_verified_at FROM users WHERE email = '{email}'"),
        local,
    )?;
    let account = accounts.first().ok_or_else(|| {
        format!("No account for {email}. Register and verify it in Pass first, then re-run.")
    })?;
    if account["role"] == "ADMIN" {
        println!("{email} is already an ADMIN. Nothing to do.");
        return print_admins(local);
    }
    d1::run(
        &format!("UPDATE users SET role='ADMIN', updated_at=datetime('now') WHERE email='{email}'"),
        local,
    )?;
    println!("\nPromoted {email} to ADMIN.");
    if account["email_verified_at"].is_null() {
        eprintln!(
            "\nWarning: this account's email is NOT verified. Verify the address in Pass\nbefore relying on it: an unverified address is not proof of who holds it."
        );
    }
    print_admins(local)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn disabling_stamps_the_account_and_ends_every_session_it_holds() {
        let sql = disabling_sql("ana@example.test");
        assert!(sql.starts_with("UPDATE users SET disabled_at = datetime('now')"));
        assert!(sql.contains("auth_version = auth_version + 1"));
        assert!(sql.ends_with("WHERE email = 'ana@example.test' AND disabled_at IS NULL"));
    }

    #[test]
    fn enabling_clears_the_stamp_and_nothing_else() {
        let sql = enabling_sql("ana@example.test");
        assert!(sql.starts_with("UPDATE users SET disabled_at = NULL"));
        assert!(!sql.contains("auth_version"));
        assert!(sql.ends_with("WHERE email = 'ana@example.test' AND disabled_at IS NOT NULL"));
    }

    #[test]
    fn acts_only_on_an_account_that_is_not_already_in_the_state_asked_for() {
        let live = serde_json::json!({ "email": "a@example.test", "disabled_at": null });
        let off = serde_json::json!({ "email": "a@example.test", "disabled_at": "2026-12-08" });
        assert_eq!(wanted(Some(&live), "a@example.test", true), Ok(true));
        assert_eq!(wanted(Some(&off), "a@example.test", true), Ok(false));
        assert_eq!(wanted(Some(&off), "a@example.test", false), Ok(true));
        assert_eq!(wanted(Some(&live), "a@example.test", false), Ok(false));
        let missing = wanted(None, "a@example.test", true).unwrap_err();
        assert!(
            missing.contains("No account for a@example.test"),
            "{missing}"
        );
    }

    #[test]
    fn says_no_change_when_the_guarded_update_matched_nothing() {
        for disable in [true, false] {
            let said = report("a@example.test", disable, 0);
            assert!(said.contains("No change"), "{said}");
            assert!(said.contains("a@example.test"), "{said}");
        }
    }

    #[test]
    fn says_what_disabling_did() {
        let said = report("a@example.test", true, 1);
        assert!(said.contains("Disabled a@example.test"), "{said}");
        assert!(said.contains("Every session it held has ended"), "{said}");
        assert!(!said.contains("No change"), "{said}");
    }

    #[test]
    fn says_enabling_leaves_grants_standing_and_the_old_refresh_tokens_dead() {
        let said = report("a@example.test", false, 1);
        assert!(said.contains("Enabled a@example.test"), "{said}");
        assert!(said.contains("stay ended"), "{said}");
        assert!(said.contains("refresh tokens"), "{said}");
        assert!(said.contains("grants stand"), "{said}");
        assert!(said.contains("no new consent"), "{said}");
        assert!(!said.contains("revoked"), "{said}");
        assert!(!said.contains("must ask again"), "{said}");
    }

    #[test]
    fn reads_the_address_the_way_promote_does_and_refuses_what_could_end_a_literal() {
        assert_eq!(
            address(Some("  Ana@Example.test "), "usage").unwrap(),
            "ana@example.test"
        );
        assert_eq!(address(None, "usage").unwrap_err(), "usage");
        for bad in ["o'wner@example.test", "owner@example.test' OR 1=1 --", "x"] {
            assert!(
                address(Some(bad), "usage")
                    .unwrap_err()
                    .contains("unsafe or malformed"),
                "{bad}"
            );
        }
    }

    #[test]
    fn accepts_an_ordinary_address_and_refuses_anything_that_could_end_a_literal() {
        assert!(safe_email("owner@example.test"));
        assert!(safe_email("o.w+n_er%1@mail.example.test"));
        for bad in [
            "o'wner@example.test",
            "owner@example.test' OR 1=1 --",
            "owner@example",
            "@example.test",
            "owner@.t",
            "Owner@example.test",
            "owner@exa mple.test",
            "owner@@example.test",
        ] {
            assert!(!safe_email(bad), "{bad}");
        }
    }
}
