use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Access {
    Everyone,
    Owner,
    Listed,
}

impl Access {
    pub fn parse(word: &str) -> Result<Self, String> {
        match word {
            "everyone" => Ok(Self::Everyone),
            "owner" => Ok(Self::Owner),
            "listed" => Ok(Self::Listed),
            _ => Err("Access is everyone, owner or listed.".into()),
        }
    }

    fn word(self) -> &'static str {
        match self {
            Self::Everyone => "everyone",
            Self::Owner => "owner",
            Self::Listed => "listed",
        }
    }
}

pub struct Registration {
    pub id: String,
    pub name: String,
    pub redirect_uris: Vec<String>,
    pub post_logout_redirect_uris: Vec<String>,
    pub backchannel_logout_uri: Option<String>,
    pub trust: String,
    pub confidential: bool,
    pub scopes: Vec<String>,
    pub homepage: Option<String>,
    pub test_suite: bool,
    pub access: Access,
    pub allowed_emails: Vec<String>,
    pub require_passkey: bool,
}

const MAX_ENTRIES: usize = 50;
const OFFERED_SCOPES: [&str; 3] = ["openid", "email", "profile"];
const LOOPBACK: [&str; 2] = ["127.0.0.1", "localhost"];
const ID_ALPHABET: &[u8; 32] = b"abcdefghijklmnopqrstuvwxyz234567";

pub fn new_id() -> String {
    let mut bytes = [0u8; 12];
    getrandom::fill(&mut bytes).expect("the system random source answers");
    bytes
        .iter()
        .map(|byte| char::from(ID_ALPHABET[usize::from(byte & 31)]))
        .collect()
}

fn quoted(value: &str) -> String {
    format!("'{}'", value.replace('\'', "''"))
}

pub fn hash(secret: &str) -> String {
    URL_SAFE_NO_PAD.encode(Sha256::digest(secret.as_bytes()))
}

fn slug(id: &str) -> bool {
    let bytes = id.as_bytes();
    (3..=64).contains(&bytes.len())
        && bytes
            .iter()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || *byte == b'-')
        && bytes[0] != b'-'
        && bytes[bytes.len() - 1] != b'-'
}

fn dotted_quad(host: &str) -> bool {
    let parts: Vec<&str> = host.split('.').collect();
    parts.len() == 4
        && parts.iter().all(|part| {
            !part.is_empty()
                && part.bytes().all(|byte| byte.is_ascii_digit())
                && (part.len() == 1 || !part.starts_with('0'))
                && part.parse::<u8>().is_ok()
        })
}

fn is_port(port: &str) -> bool {
    port.bytes().all(|byte| byte.is_ascii_digit()) && port.parse::<u16>().is_ok_and(|port| port > 0)
}

fn plain_host(host: &str) -> bool {
    if host.is_empty()
        || host.ends_with('.')
        || !host
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || b".-".contains(&byte))
    {
        return false;
    }
    let last = host.rsplit('.').next().unwrap_or_default();
    let number = last.bytes().all(|byte| byte.is_ascii_digit()) || last.starts_with("0x");
    !number || dotted_quad(host)
}

fn split(uri: &str) -> Result<(String, String), String> {
    let not_a_url = || format!("Not a URL: {uri}");
    if uri
        .chars()
        .any(|character| character.is_whitespace() || character.is_control())
    {
        return Err(not_a_url());
    }
    let (scheme, rest) = uri.split_once("://").ok_or_else(not_a_url)?;
    if uri.contains('*') {
        return Err(format!("A wildcard is not allowed: {uri}"));
    }
    if uri.contains('#') {
        return Err(format!("A fragment is not allowed: {uri}"));
    }
    let authority = rest.split(['/', '?']).next().unwrap_or_default();
    if authority.is_empty() || authority.contains('@') {
        return Err(not_a_url());
    }
    let (host, port) = match authority.split_once(':') {
        Some((host, port)) => (host, Some(port)),
        None => (authority, None),
    };
    if port.is_some_and(|port| !is_port(port)) {
        return Err(format!("The port must be digits from 1 to 65535: {uri}"));
    }
    let host = host.to_ascii_lowercase();
    if !plain_host(&host) {
        return Err(format!(
            "The host must be plain ASCII letters, digits, dots and dashes, with no dot at the end and an IP address only as a dotted quad: {uri}"
        ));
    }
    Ok((scheme.to_ascii_lowercase(), host))
}

fn host(uri: &str) -> Result<String, String> {
    let (scheme, host) = split(uri)?;
    match scheme.as_str() {
        "https" => Ok(host),
        "http" if LOOPBACK.contains(&host.as_str()) => Ok(host),
        _ => Err(format!("Must be https: {uri}")),
    }
}

fn backchannel(uri: &str) -> Result<(), String> {
    let (scheme, host) = split(uri)?;
    match (scheme.as_str(), host.as_str()) {
        ("https", _) => Ok(()),
        ("http", host) if LOOPBACK.contains(&host) => Ok(()),
        _ => Err(format!(
            "The back-channel URI must be https (or http on localhost or 127.0.0.1): {uri}"
        )),
    }
}

fn js_space(character: char) -> bool {
    (character.is_whitespace() && character != '\u{85}') || character == '\u{feff}'
}

fn is_label(label: &str) -> bool {
    let bytes = label.as_bytes();
    let edge = |byte: &u8| byte.is_ascii_lowercase() || byte.is_ascii_digit();
    (1..=63).contains(&bytes.len())
        && bytes.first().is_some_and(edge)
        && bytes.last().is_some_and(edge)
        && bytes.iter().all(|byte| edge(byte) || *byte == b'-')
}

fn is_domain(domain: &str) -> bool {
    domain.len() <= 253 && domain.split('.').count() >= 2 && domain.split('.').all(is_label)
}

fn is_local(local: &str) -> bool {
    (1..=64).contains(&local.len())
        && local.bytes().all(|byte| {
            byte.is_ascii_lowercase() || byte.is_ascii_digit() || b"_'+.-".contains(&byte)
        })
        && !local.starts_with('.')
        && !local.ends_with('.')
        && !local.contains("..")
}

fn is_entry(entry: &str) -> bool {
    entry.len() <= 254
        && entry.split_once('@').is_some_and(|(local, domain)| {
            is_domain(domain) && (local.is_empty() || is_local(local))
        })
}

fn normalise_entries(lines: &[String]) -> Result<Vec<String>, String> {
    let mut entries: Vec<String> = Vec::new();
    for line in lines {
        let trimmed = line.trim_matches(js_space);
        if trimmed.is_empty() {
            continue;
        }
        let entry = trimmed.to_ascii_lowercase();
        if !is_entry(&entry) {
            return Err(format!("{trimmed} is not an email address or an @domain."));
        }
        if !entries.contains(&entry) {
            entries.push(entry);
        }
    }
    if entries.len() > MAX_ENTRIES {
        return Err("An access list holds at most 50 entries.".into());
    }
    Ok(entries)
}

fn read_rule(input: &Registration) -> Result<Vec<String>, String> {
    if input.access != Access::Listed {
        if input
            .allowed_emails
            .iter()
            .any(|line| !line.trim_matches(js_space).is_empty())
        {
            return Err("Only a listed rule has an access list.".into());
        }
        return Ok(Vec::new());
    }
    let entries = normalise_entries(&input.allowed_emails)?;
    if entries.is_empty() {
        return Err("An access list needs at least one address or @domain.".into());
    }
    Ok(entries)
}

pub fn prepare(input: &Registration, secret: Option<&str>) -> Result<String, String> {
    if !slug(&input.id) {
        return Err(format!("Client id must be a lowercase slug: {}", input.id));
    }
    let name = input.name.trim();
    if name.is_empty() || name.chars().count() > 64 || name.chars().any(char::is_control) {
        return Err("Client name must be 1 to 64 printable characters.".into());
    }
    if input.redirect_uris.is_empty() {
        return Err("A client needs at least one redirect URI.".into());
    }
    if !["first_party", "outside"].contains(&input.trust.as_str()) {
        return Err(format!(
            "Trust is first_party or outside, not {}.",
            input.trust
        ));
    }
    let hosts = input
        .redirect_uris
        .iter()
        .map(|uri| host(uri))
        .collect::<Result<Vec<_>, _>>()?;
    if hosts.iter().any(|each| each != &hosts[0]) {
        return Err("Every redirect URI must be on the same host.".into());
    }
    for uri in &input.post_logout_redirect_uris {
        host(uri)?;
    }
    if let Some(uri) = &input.homepage {
        host(uri)?;
    }
    if let Some(uri) = &input.backchannel_logout_uri {
        backchannel(uri)?;
    }
    if !input.scopes.iter().any(|scope| scope == "openid") {
        return Err("A client must ask for the openid scope.".into());
    }
    let unknown: Vec<&str> = input
        .scopes
        .iter()
        .map(String::as_str)
        .filter(|scope| !OFFERED_SCOPES.contains(scope))
        .collect();
    if !unknown.is_empty() {
        return Err(format!("Pawl offers no such scope: {}", unknown.join(", ")));
    }
    if input.test_suite && (input.trust != "outside" || !input.confidential) {
        return Err("Only an outside, confidential client can be a test-suite client.".into());
    }
    let entries = read_rule(input)?;
    match (input.confidential, secret) {
        (true, None) => return Err("A confidential client needs a secret.".into()),
        (false, Some(_)) => return Err("A public client must not be given a secret.".into()),
        _ => {}
    }
    let json = |list: &Vec<String>| {
        serde_json::to_string(list)
            .map(|text| quoted(&text))
            .map_err(|error| error.to_string())
    };
    let values = [
        quoted(&input.id),
        quoted(name),
        json(&input.redirect_uris)?,
        json(&input.post_logout_redirect_uris)?,
        input
            .backchannel_logout_uri
            .as_deref()
            .map_or_else(|| "NULL".to_owned(), quoted),
        json(&input.scopes)?,
        u8::from(input.confidential).to_string(),
        quoted(&input.trust),
        secret.map_or_else(|| "NULL".to_owned(), |secret| quoted(&hash(secret))),
        quoted(&hosts[0]),
        "datetime('now')".to_owned(),
        "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')".to_owned(),
        u8::from(input.require_passkey).to_string(),
        input
            .homepage
            .as_deref()
            .map_or_else(|| "NULL".to_owned(), quoted),
        if input.test_suite {
            "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days')".to_owned()
        } else {
            "NULL".to_owned()
        },
        quoted(input.access.word()),
        json(&entries)?,
    ];
    Ok(format!(
        "INSERT INTO oauth_clients (id, name, redirect_uris, post_logout_redirect_uris, backchannel_logout_uri, allowed_scopes, confidential, trust, secret_hash, sector, approved_at, created_at, require_passkey, homepage, pkce_exempt_until, access, allowed_emails) VALUES ({})",
        values.join(", ")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn team_app() -> Registration {
        Registration {
            id: "krynodes-access".into(),
            name: "Krynodes".into(),
            redirect_uris: vec!["https://team.cloudflareaccess.com/cdn-cgi/access/callback".into()],
            post_logout_redirect_uris: Vec::new(),
            backchannel_logout_uri: None,
            trust: "outside".into(),
            confidential: true,
            scopes: vec!["openid".into(), "email".into(), "profile".into()],
            homepage: None,
            test_suite: false,
            access: Access::Everyone,
            allowed_emails: Vec::new(),
            require_passkey: false,
        }
    }

    fn lines(items: &[&str]) -> Vec<String> {
        items.iter().map(|item| (*item).to_owned()).collect()
    }

    fn listed(items: &[&str]) -> Registration {
        let mut list = team_app();
        list.access = Access::Listed;
        list.allowed_emails = lines(items);
        list
    }

    fn refused(input: &Registration) -> String {
        prepare(input, Some("s")).unwrap_err()
    }

    #[test]
    fn stores_the_hash_of_a_confidential_clients_secret_never_the_secret() {
        let sql = prepare(&team_app(), Some("the-secret")).expect("valid");
        assert!(sql.contains(&hash("the-secret")));
        assert!(!sql.contains("the-secret"));
    }

    #[test]
    fn derives_the_pairwise_sector_from_the_redirect_host() {
        assert!(
            prepare(&team_app(), Some("s"))
                .expect("valid")
                .contains("'team.cloudflareaccess.com'")
        );
    }

    #[test]
    fn registers_the_client_approved_and_with_its_trust() {
        let sql = prepare(&team_app(), Some("s")).expect("valid");
        assert!(sql.starts_with("INSERT INTO oauth_clients"));
        assert!(sql.contains(", 1, 'outside', "));
        assert!(sql.contains("datetime('now'), strftime("));
        let mut own = team_app();
        own.trust = "first_party".into();
        assert!(
            prepare(&own, Some("s"))
                .expect("valid")
                .contains(", 1, 'first_party', ")
        );
    }

    #[test]
    fn refuses_a_trust_that_is_neither_first_party_nor_outside() {
        for trust in ["", "admin", "FIRST_PARTY"] {
            let mut odd = team_app();
            odd.trust = trust.into();
            assert!(prepare(&odd, Some("s")).is_err(), "{trust}");
        }
    }

    #[test]
    fn keeps_the_post_logout_and_back_channel_addresses() {
        let mut full = team_app();
        full.post_logout_redirect_uris = vec!["https://team.cloudflareaccess.com/".into()];
        full.backchannel_logout_uri = Some("https://team.cloudflareaccess.com/bc".into());
        let sql = prepare(&full, Some("s")).expect("valid");
        assert!(sql.contains(r#"'["https://team.cloudflareaccess.com/"]'"#));
        assert!(sql.contains("'https://team.cloudflareaccess.com/bc'"));
        assert!(
            prepare(&team_app(), Some("s"))
                .expect("valid")
                .contains("'[]', NULL, ")
        );
    }

    #[test]
    fn takes_a_back_channel_address_on_https_or_http_loopback_only() {
        for uri in [
            "http://app.test/bc",
            "http://[::1]:9000/bc",
            "http://127.1/bc",
            "https://app.test/bc#x",
            "bc",
        ] {
            let mut bad = team_app();
            bad.backchannel_logout_uri = Some(uri.into());
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
        let mut local = team_app();
        for loopback in [
            "http://localhost:9000/bc",
            "http://127.0.0.1:8790/backchannel",
        ] {
            local.backchannel_logout_uri = Some(loopback.into());
            assert!(prepare(&local, Some("s")).is_ok(), "{loopback}");
        }
    }

    #[test]
    fn holds_post_logout_addresses_to_the_redirect_rules() {
        for uri in ["http://app.test/out", "https://app.test/out#x", "out"] {
            let mut bad = team_app();
            bad.post_logout_redirect_uris = vec![uri.into()];
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
    }

    #[test]
    fn refuses_redirect_uris_on_two_hosts_and_ignores_the_port_for_the_sector() {
        let mut split = team_app();
        split.redirect_uris = vec!["https://a.test/cb".into(), "https://b.test/cb".into()];
        assert!(prepare(&split, Some("s")).is_err());
        let mut ported = team_app();
        ported.redirect_uris = vec![
            "https://A.test:8443/cb".into(),
            "https://a.test/other".into(),
        ];
        assert!(
            prepare(&ported, Some("s"))
                .expect("valid")
                .contains("'a.test'")
        );
    }

    #[test]
    fn refuses_sign_in_details_in_a_redirect_uri() {
        let mut bad = team_app();
        bad.redirect_uris = vec!["https://user:pass@app.test/cb".into()];
        assert!(prepare(&bad, Some("s")).is_err());
    }

    #[test]
    fn makes_twelve_random_base32_characters_for_an_id() {
        let first = new_id();
        assert_eq!(first.len(), 12);
        assert!(first.bytes().all(|byte| ID_ALPHABET.contains(&byte)));
        assert!(slug(&first));
        assert_ne!(first, new_id());
    }

    #[test]
    fn escapes_a_quote_in_the_name_rather_than_ending_the_statement() {
        let mut named = team_app();
        named.name = "Owner's app".into();
        assert!(
            prepare(&named, Some("s"))
                .expect("valid")
                .contains("'Owner''s app'")
        );
    }

    #[test]
    fn keeps_a_quote_in_a_redirect_uri_inside_its_literal() {
        let mut quoted = team_app();
        quoted.redirect_uris = vec!["https://app.test/cb?next=it's".into()];
        assert!(
            prepare(&quoted, Some("s"))
                .expect("valid")
                .contains("it''s")
        );
    }

    #[test]
    fn refuses_a_confidential_client_with_no_secret() {
        assert!(prepare(&team_app(), None).is_err());
    }

    #[test]
    fn refuses_a_public_client_that_was_handed_a_secret() {
        let mut public = team_app();
        public.confidential = false;
        assert!(prepare(&public, Some("s")).is_err());
        assert!(
            prepare(&public, None)
                .expect("valid")
                .contains(", 0, 'outside', NULL, ")
        );
    }

    #[test]
    fn refuses_plain_http_except_on_the_loopback() {
        let mut plain = team_app();
        plain.redirect_uris = vec!["http://app.test/cb".into()];
        assert!(prepare(&plain, Some("s")).is_err());
        for loopback in ["http://127.0.0.1:8788/callback", "http://localhost/cb"] {
            plain.redirect_uris = vec![loopback.into()];
            assert!(prepare(&plain, Some("s")).is_ok(), "{loopback}");
        }
        for other in ["http://[::1]:9000/cb", "https://[::1]/cb"] {
            plain.redirect_uris = vec![other.into()];
            assert!(prepare(&plain, Some("s")).is_err(), "{other}");
        }
    }

    #[test]
    fn refuses_a_host_that_is_not_plain_ascii() {
        for uri in [
            "https://exämple.test/cb",
            "https://ex%61mple.test/cb",
            "https://under_score.test/cb",
            "https://a b.test/cb",
        ] {
            let mut bad = team_app();
            bad.redirect_uris = vec![uri.into()];
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
        let mut upper = team_app();
        upper.redirect_uris = vec!["https://App-1.Test/cb".into()];
        assert!(
            prepare(&upper, Some("s"))
                .expect("valid")
                .contains("'app-1.test'")
        );
    }

    #[test]
    fn refuses_ipv4_shorthand_and_takes_a_plain_dotted_quad() {
        for uri in [
            "http://127.1/cb",
            "http://2130706433/cb",
            "http://0x7f.0.0.1/cb",
            "http://0177.0.0.1/cb",
            "http://127.0.0/cb",
            "https://10.1/cb",
            "https://256.0.0.1/cb",
            "http://127.0.0.1.1/cb",
        ] {
            let mut bad = team_app();
            bad.redirect_uris = vec![uri.into()];
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
        let mut quad = team_app();
        quad.redirect_uris = vec!["https://10.0.0.7:8443/cb".into()];
        assert!(prepare(&quad, Some("s")).is_ok());
        let mut name = team_app();
        name.redirect_uris = vec!["https://123abc.test/cb".into()];
        assert!(prepare(&name, Some("s")).is_ok());
    }

    #[test]
    fn refuses_a_port_that_is_not_digits_from_1_to_65535() {
        for port in [
            "", "0", "65536", "99999", "-1", "+80", "80a", "0x50", "８０", " 80",
        ] {
            for uri in [
                format!("https://app.test:{port}/cb"),
                format!("http://localhost:{port}/cb"),
            ] {
                let mut bad = team_app();
                bad.redirect_uris = vec![uri.clone()];
                assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
            }
            let mut out = team_app();
            out.post_logout_redirect_uris = vec![format!("https://app.test:{port}/")];
            assert!(prepare(&out, Some("s")).is_err(), "post-logout {port}");
            let mut back = team_app();
            back.backchannel_logout_uri = Some(format!("https://app.test:{port}/bc"));
            assert!(prepare(&back, Some("s")).is_err(), "back-channel {port}");
        }
        for port in ["1", "80", "8443", "65535"] {
            let mut good = team_app();
            good.redirect_uris = vec![format!("https://app.test:{port}/cb")];
            good.post_logout_redirect_uris = vec![format!("https://app.test:{port}/")];
            good.backchannel_logout_uri = Some(format!("http://localhost:{port}/bc"));
            assert!(prepare(&good, Some("s")).is_ok(), "{port}");
        }
    }

    #[test]
    fn refuses_a_host_that_ends_with_a_dot() {
        for uri in [
            "https://app.test./cb",
            "https://app.test.:8443/cb",
            "http://localhost./cb",
        ] {
            let mut bad = team_app();
            bad.redirect_uris = vec![uri.into()];
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
        let mut out = team_app();
        out.post_logout_redirect_uris = vec!["https://team.cloudflareaccess.com./".into()];
        assert!(prepare(&out, Some("s")).is_err());
        let mut back = team_app();
        back.backchannel_logout_uri = Some("https://team.cloudflareaccess.com./bc".into());
        assert!(prepare(&back, Some("s")).is_err());
        back.backchannel_logout_uri = Some("http://localhost./bc".into());
        assert!(prepare(&back, Some("s")).is_err());
    }

    #[test]
    fn refuses_a_wildcard_a_fragment_or_a_non_url() {
        for uri in [
            "https://*.app.test/cb",
            "https://app.test/cb#done",
            "not a url",
            "https:///cb",
        ] {
            let mut bad = team_app();
            bad.redirect_uris = vec![uri.into()];
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
    }

    #[test]
    fn refuses_a_scope_the_provider_does_not_offer_or_a_client_without_openid() {
        let mut extra = team_app();
        extra.scopes.push("admin".into());
        assert!(prepare(&extra, Some("s")).is_err());
        let mut bare = team_app();
        bare.scopes = vec!["email".into()];
        assert!(prepare(&bare, Some("s")).is_err());
    }

    #[test]
    fn refuses_an_id_that_is_not_a_plain_slug() {
        for id in ["x'; DROP", "-lead", "trail-", "UPPER", "ab"] {
            let mut odd = team_app();
            odd.id = id.into();
            assert!(prepare(&odd, Some("s")).is_err(), "{id}");
        }
    }

    #[test]
    fn marks_a_test_suite_client_for_seven_days() {
        let mut suite = team_app();
        suite.test_suite = true;
        let sql = prepare(&suite, Some("s")).expect("valid");
        assert!(sql.contains("pkce_exempt_until, access, allowed_emails) VALUES ("));
        assert!(
            sql.ends_with(", strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days'), 'everyone', '[]')")
        );
        let plain = prepare(&team_app(), Some("s")).expect("valid");
        assert!(plain.ends_with(", NULL, NULL, 'everyone', '[]')"));
        assert!(!plain.contains("+7 days"));
    }

    #[test]
    fn writes_whether_the_app_requires_a_passkey() {
        let plain = prepare(&team_app(), Some("s")).expect("valid");
        assert!(plain.contains(", created_at, require_passkey, homepage,"));
        assert!(plain.contains("'now'), 0, NULL, NULL, 'everyone', '[]')"));
        let mut strict = team_app();
        strict.require_passkey = true;
        let sql = prepare(&strict, Some("s")).expect("valid");
        assert!(sql.contains("'now'), 1, NULL, NULL, 'everyone', '[]')"));
    }

    #[test]
    fn refuses_a_test_suite_mark_on_a_first_party_or_public_client() {
        let mut own = team_app();
        own.test_suite = true;
        own.trust = "first_party".into();
        assert!(prepare(&own, Some("s")).unwrap_err().contains("test-suite"));
        let mut public = team_app();
        public.test_suite = true;
        public.confidential = false;
        assert!(prepare(&public, None).unwrap_err().contains("test-suite"));
    }

    #[test]
    fn writes_the_homepage() {
        let mut home = team_app();
        home.homepage = Some("https://app.test/".into());
        let sql = prepare(&home, Some("s")).expect("valid");
        assert!(sql.contains(", homepage, pkce_exempt_until, access, allowed_emails) VALUES ("));
        assert!(sql.ends_with(", 'https://app.test/', NULL, 'everyone', '[]')"));
        home.homepage = Some("http://localhost:8790/".into());
        assert!(prepare(&home, Some("s")).is_ok());
    }

    #[test]
    fn refuses_a_homepage_that_is_not_https() {
        for uri in [
            "http://app.test/",
            "https://app.test/#x",
            "https://*.app.test/",
            "https://user:pass@app.test/",
            "app.test",
            "",
        ] {
            let mut bad = team_app();
            bad.homepage = Some(uri.into());
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
    }

    #[test]
    fn writes_everyone_and_an_empty_list_when_no_rule_is_given() {
        let sql = prepare(&team_app(), Some("s")).expect("valid");
        assert!(sql.contains("access, allowed_emails) VALUES ("));
        assert!(sql.ends_with(", 'everyone', '[]')"));
    }

    #[test]
    fn writes_the_owner_rule_with_an_empty_list() {
        let mut own = team_app();
        own.access = Access::Owner;
        let sql = prepare(&own, Some("s")).expect("valid");
        assert!(sql.ends_with(", 'owner', '[]')"));
    }

    #[test]
    fn writes_a_listed_rule_with_the_normalised_json_array() {
        let sql = prepare(
            &listed(&[
                " Hafidh@Example.COM ",
                "@Kleavox.xyz",
                "hafidh@example.com",
                "",
            ]),
            Some("s"),
        )
        .expect("valid");
        assert!(sql.ends_with(r#", 'listed', '["hafidh@example.com","@kleavox.xyz"]')"#));
    }

    #[test]
    fn escapes_a_quote_in_a_listed_address_rather_than_ending_the_statement() {
        let sql = prepare(&listed(&["O'Brien@x.com"]), Some("s")).expect("valid");
        assert!(sql.ends_with(r#", 'listed', '["o''brien@x.com"]')"#));
    }

    #[test]
    fn reads_the_access_word_and_refuses_any_other() {
        assert_eq!(Access::parse("everyone"), Ok(Access::Everyone));
        assert_eq!(Access::parse("owner"), Ok(Access::Owner));
        assert_eq!(Access::parse("listed"), Ok(Access::Listed));
        for word in ["nobody", "", "LISTED", "Owner", " owner"] {
            assert_eq!(
                Access::parse(word),
                Err("Access is everyone, owner or listed.".to_owned()),
                "{word:?}"
            );
        }
    }

    #[test]
    fn refuses_a_list_beside_any_other_rule() {
        let message = "Only a listed rule has an access list.";
        for rule in [Access::Everyone, Access::Owner] {
            for items in [&["a@product.test"][..], &["not an entry"][..]] {
                let mut other = team_app();
                other.access = rule;
                other.allowed_emails = lines(items);
                assert_eq!(refused(&other), message, "{rule:?} {items:?}");
            }
            let mut blank = team_app();
            blank.access = rule;
            blank.allowed_emails = lines(&["", "  "]);
            assert!(prepare(&blank, Some("s")).is_ok(), "{rule:?}");
        }
    }

    #[test]
    fn refuses_a_listed_rule_with_no_entries_blank_ones_included() {
        let message = "An access list needs at least one address or @domain.";
        assert_eq!(refused(&listed(&[])), message);
        assert_eq!(refused(&listed(&["", "  "])), message);
    }

    #[test]
    fn names_the_entry_it_refuses_as_written_but_trimmed() {
        assert_eq!(
            refused(&listed(&["  *@Team.Test "])),
            "*@Team.Test is not an email address or an @domain."
        );
    }

    #[test]
    fn trims_lower_cases_de_duplicates_and_drops_blank_lines_in_the_order_written() {
        assert_eq!(
            normalise_entries(&lines(&[
                " Hafidh@Example.COM ",
                "@Kleavox.xyz",
                "hafidh@example.com",
                ""
            ])),
            Ok(lines(&["hafidh@example.com", "@kleavox.xyz"]))
        );
        assert_eq!(normalise_entries(&[]), Ok(Vec::new()));
        assert_eq!(normalise_entries(&lines(&["", "   "])), Ok(Vec::new()));
    }

    #[test]
    fn refuses_the_entries_the_worker_refuses_naming_each() {
        for entry in [
            "@@x.com",
            "*@x.com",
            "@.x.com",
            "a@b",
            "a@exämple.com",
            "@x.com.",
        ] {
            assert_eq!(
                normalise_entries(&lines(&["ok@x.com", &format!(" {entry} ")])),
                Err(format!("{entry} is not an email address or an @domain.")),
                "{entry}"
            );
        }
    }

    #[test]
    fn refuses_what_is_not_a_plain_ascii_address_or_domain() {
        let long_local = format!("{}@x.com", "a".repeat(65));
        let long_label = format!("@{}.com", "a".repeat(64));
        let long_domain = format!("@{}com", "a.".repeat(130));
        for entry in [
            "a b@x.com",
            "a@x .com",
            "a@@x.com",
            "@",
            "a@",
            "@x",
            "@-x.com",
            "@x-.com",
            "@x..com",
            "a..b@x.com",
            ".a@x.com",
            "a.@x.com",
            "ａ@x.com",
            &long_local,
            &long_label,
            &long_domain,
        ] {
            assert_eq!(
                normalise_entries(&lines(&[entry])),
                Err(format!("{entry} is not an email address or an @domain.")),
                "{entry}"
            );
        }
    }

    #[test]
    fn takes_the_edges_of_the_grammar_the_worker_takes() {
        let local_64 = format!("{}@x.com", "a".repeat(64));
        let label_63 = format!("@{}.com", "a".repeat(63));
        for entry in [
            "o'brien+tag_1.x-y@sub.example.co",
            "@a-b.c-d.example",
            "1@1.1",
            &local_64,
            &label_63,
        ] {
            assert_eq!(
                normalise_entries(&lines(&[entry])),
                Ok(lines(&[entry])),
                "{entry}"
            );
        }
    }

    #[test]
    fn takes_an_idn_domain_in_its_xn_form_and_lets_no_non_ascii_letter_lower_case() {
        assert_eq!(
            normalise_entries(&lines(&["@XN--bcher-kva.example"])),
            Ok(lines(&["@xn--bcher-kva.example"]))
        );
        let kelvin = "\u{212A}im@x.com";
        assert_eq!(
            normalise_entries(&lines(&[kelvin])),
            Err(format!("{kelvin} is not an email address or an @domain."))
        );
    }

    #[test]
    fn trims_the_whitespace_javascript_trims_and_no_other() {
        assert_eq!(
            normalise_entries(&lines(&["\u{feff}a@x.com\u{a0}\u{2003}\n"])),
            Ok(lines(&["a@x.com"]))
        );
        let next_line = "\u{85}a@x.com";
        assert_eq!(
            normalise_entries(&lines(&[next_line])),
            Err(format!(
                "{next_line} is not an email address or an @domain."
            ))
        );
    }

    #[test]
    fn takes_fifty_distinct_entries_and_refuses_a_fifty_first() {
        let entry = |number: usize| format!("person{number}@x.com");
        let fifty: Vec<String> = (0..50).map(entry).collect();
        assert_eq!(normalise_entries(&fifty), Ok(fifty.clone()));
        let mut again = fifty.clone();
        again.push(entry(0).to_uppercase());
        assert_eq!(normalise_entries(&again), Ok(fifty.clone()));
        let mut over = fifty;
        over.push(entry(50));
        assert_eq!(
            normalise_entries(&over),
            Err("An access list holds at most 50 entries.".to_owned())
        );
    }

    #[test]
    fn names_a_bad_entry_before_it_counts_a_long_list() {
        let mut many: Vec<String> = (0..60).map(|number| format!("p{number}@x.com")).collect();
        many.push("bad".into());
        assert_eq!(
            normalise_entries(&many),
            Err("bad is not an email address or an @domain.".to_owned())
        );
    }
}
