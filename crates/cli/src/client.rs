use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use sha2::{Digest, Sha256};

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
}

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
        input
            .homepage
            .as_deref()
            .map_or_else(|| "NULL".to_owned(), quoted),
        if input.test_suite {
            "strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days')".to_owned()
        } else {
            "NULL".to_owned()
        },
    ];
    Ok(format!(
        "INSERT INTO oauth_clients (id, name, redirect_uris, post_logout_redirect_uris, backchannel_logout_uri, allowed_scopes, confidential, trust, secret_hash, sector, approved_at, created_at, homepage, pkce_exempt_until) VALUES ({})",
        values.join(", ")
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn access() -> Registration {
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
        }
    }

    #[test]
    fn stores_the_hash_of_a_confidential_clients_secret_never_the_secret() {
        let sql = prepare(&access(), Some("the-secret")).expect("valid");
        assert!(sql.contains(&hash("the-secret")));
        assert!(!sql.contains("the-secret"));
    }

    #[test]
    fn derives_the_pairwise_sector_from_the_redirect_host() {
        assert!(
            prepare(&access(), Some("s"))
                .expect("valid")
                .contains("'team.cloudflareaccess.com'")
        );
    }

    #[test]
    fn registers_the_client_approved_and_with_its_trust() {
        let sql = prepare(&access(), Some("s")).expect("valid");
        assert!(sql.starts_with("INSERT INTO oauth_clients"));
        assert!(sql.contains(", 1, 'outside', "));
        assert!(sql.contains("datetime('now'), strftime("));
        let mut own = access();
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
            let mut odd = access();
            odd.trust = trust.into();
            assert!(prepare(&odd, Some("s")).is_err(), "{trust}");
        }
    }

    #[test]
    fn keeps_the_post_logout_and_back_channel_addresses() {
        let mut full = access();
        full.post_logout_redirect_uris = vec!["https://team.cloudflareaccess.com/".into()];
        full.backchannel_logout_uri = Some("https://team.cloudflareaccess.com/bc".into());
        let sql = prepare(&full, Some("s")).expect("valid");
        assert!(sql.contains(r#"'["https://team.cloudflareaccess.com/"]'"#));
        assert!(sql.contains("'https://team.cloudflareaccess.com/bc'"));
        assert!(
            prepare(&access(), Some("s"))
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
            let mut bad = access();
            bad.backchannel_logout_uri = Some(uri.into());
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
        let mut local = access();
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
            let mut bad = access();
            bad.post_logout_redirect_uris = vec![uri.into()];
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
    }

    #[test]
    fn refuses_redirect_uris_on_two_hosts_and_ignores_the_port_for_the_sector() {
        let mut split = access();
        split.redirect_uris = vec!["https://a.test/cb".into(), "https://b.test/cb".into()];
        assert!(prepare(&split, Some("s")).is_err());
        let mut ported = access();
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
        let mut bad = access();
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
        let mut named = access();
        named.name = "Owner's app".into();
        assert!(
            prepare(&named, Some("s"))
                .expect("valid")
                .contains("'Owner''s app'")
        );
    }

    #[test]
    fn keeps_a_quote_in_a_redirect_uri_inside_its_literal() {
        let mut quoted = access();
        quoted.redirect_uris = vec!["https://app.test/cb?next=it's".into()];
        assert!(
            prepare(&quoted, Some("s"))
                .expect("valid")
                .contains("it''s")
        );
    }

    #[test]
    fn refuses_a_confidential_client_with_no_secret() {
        assert!(prepare(&access(), None).is_err());
    }

    #[test]
    fn refuses_a_public_client_that_was_handed_a_secret() {
        let mut public = access();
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
        let mut plain = access();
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
            let mut bad = access();
            bad.redirect_uris = vec![uri.into()];
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
        let mut upper = access();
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
            let mut bad = access();
            bad.redirect_uris = vec![uri.into()];
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
        let mut quad = access();
        quad.redirect_uris = vec!["https://10.0.0.7:8443/cb".into()];
        assert!(prepare(&quad, Some("s")).is_ok());
        let mut name = access();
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
                let mut bad = access();
                bad.redirect_uris = vec![uri.clone()];
                assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
            }
            let mut out = access();
            out.post_logout_redirect_uris = vec![format!("https://app.test:{port}/")];
            assert!(prepare(&out, Some("s")).is_err(), "post-logout {port}");
            let mut back = access();
            back.backchannel_logout_uri = Some(format!("https://app.test:{port}/bc"));
            assert!(prepare(&back, Some("s")).is_err(), "back-channel {port}");
        }
        for port in ["1", "80", "8443", "65535"] {
            let mut good = access();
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
            let mut bad = access();
            bad.redirect_uris = vec![uri.into()];
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
        let mut out = access();
        out.post_logout_redirect_uris = vec!["https://team.cloudflareaccess.com./".into()];
        assert!(prepare(&out, Some("s")).is_err());
        let mut back = access();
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
            let mut bad = access();
            bad.redirect_uris = vec![uri.into()];
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
    }

    #[test]
    fn refuses_a_scope_the_provider_does_not_offer_or_a_client_without_openid() {
        let mut extra = access();
        extra.scopes.push("admin".into());
        assert!(prepare(&extra, Some("s")).is_err());
        let mut bare = access();
        bare.scopes = vec!["email".into()];
        assert!(prepare(&bare, Some("s")).is_err());
    }

    #[test]
    fn refuses_an_id_that_is_not_a_plain_slug() {
        for id in ["x'; DROP", "-lead", "trail-", "UPPER", "ab"] {
            let mut odd = access();
            odd.id = id.into();
            assert!(prepare(&odd, Some("s")).is_err(), "{id}");
        }
    }

    #[test]
    fn marks_a_test_suite_client_for_seven_days() {
        let mut suite = access();
        suite.test_suite = true;
        let sql = prepare(&suite, Some("s")).expect("valid");
        assert!(sql.contains("pkce_exempt_until) VALUES ("));
        assert!(sql.ends_with(", strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+7 days'))"));
        let plain = prepare(&access(), Some("s")).expect("valid");
        assert!(plain.ends_with(", NULL, NULL)"));
        assert!(!plain.contains("+7 days"));
    }

    #[test]
    fn refuses_a_test_suite_mark_on_a_first_party_or_public_client() {
        let mut own = access();
        own.test_suite = true;
        own.trust = "first_party".into();
        assert!(prepare(&own, Some("s")).unwrap_err().contains("test-suite"));
        let mut public = access();
        public.test_suite = true;
        public.confidential = false;
        assert!(prepare(&public, None).unwrap_err().contains("test-suite"));
    }

    #[test]
    fn writes_the_homepage() {
        let mut home = access();
        home.homepage = Some("https://app.test/".into());
        let sql = prepare(&home, Some("s")).expect("valid");
        assert!(sql.contains(", homepage, pkce_exempt_until) VALUES ("));
        assert!(sql.ends_with(", 'https://app.test/', NULL)"));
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
            let mut bad = access();
            bad.homepage = Some(uri.into());
            assert!(prepare(&bad, Some("s")).is_err(), "{uri}");
        }
    }
}
