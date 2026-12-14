use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use getrandom::SysRng;
use rsa::pkcs8::EncodePrivateKey;
use rsa::traits::PublicKeyParts;
use sha2::{Digest, Sha256};

pub struct Generated {
    pub signing_key: String,
    pub sub_secret: String,
    pub kid: String,
}

pub const HINT: &str = "OIDC_KEY_A belongs in a fresh setup only: store it with `pnpm exec wrangler secret put OIDC_KEY_A --name pawl` when the Worker holds no signing key, and OIDC_SUB_SECRET likewise. To replace a key later use `pawl keys rotate`, or put a key by hand in the next slot only (the one after settings.signing_slot), never in a slot that signs or is still published, and run `pawl keys placed` right after it, which starts the 24 hour rest so `pawl keys rotate` cannot move the pointer to a key published only minutes ago. Keep no other copy.";

pub fn secret() -> String {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).expect("the system random source answers");
    URL_SAFE_NO_PAD.encode(bytes)
}

fn thumbprint(n: &[u8], e: &[u8]) -> String {
    let canonical = format!(
        r#"{{"e":"{}","kty":"RSA","n":"{}"}}"#,
        URL_SAFE_NO_PAD.encode(e),
        URL_SAFE_NO_PAD.encode(n)
    );
    URL_SAFE_NO_PAD.encode(Sha256::digest(canonical))
}

pub fn generate() -> Generated {
    let key = rsa::PrivateKey::new(&mut SysRng, 2048).expect("a 2048-bit RSA key is made");
    let der = key
        .to_pkcs8_der()
        .expect("a fresh RSA key encodes as PKCS#8");
    Generated {
        signing_key: STANDARD.encode(der.as_bytes()),
        sub_secret: secret(),
        kid: thumbprint(&key.n_bytes(), &key.e_bytes()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rsa::pkcs8::DecodePrivateKey;
    use rsa::traits::PublicKeyParts;

    const RFC_7638_N: &str = "0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw";
    const RFC_7638_E: &str = "AQAB";
    const RFC_7638_KID: &str = "NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs";

    #[test]
    fn makes_an_rsa_2048_key_the_provider_can_read() {
        let first = generate();
        let second = generate();
        let der = STANDARD.decode(&first.signing_key).expect("base64");
        let key = rsa::PrivateKey::from_pkcs8_der(&der).expect("PKCS#8 RSA");
        assert_eq!(key.n_bytes().len(), 256);
        assert_eq!(key.n().bit_width(), 2048);
        assert_eq!(&*key.e_bytes(), [1, 0, 1]);
        assert_eq!(der[4..7], [0x02, 0x01, 0x00]);
        assert_ne!(first.signing_key, second.signing_key);
        assert_ne!(first.kid, second.kid);
        assert_ne!(first.sub_secret, second.sub_secret);
        assert_eq!(first.sub_secret.len(), 43);
        assert_eq!(first.kid.len(), 43);
    }

    #[test]
    fn names_the_key_by_the_thumbprint_of_its_own_public_half() {
        let made = generate();
        let der = STANDARD.decode(&made.signing_key).expect("base64");
        let key = rsa::PrivateKey::from_pkcs8_der(&der).expect("PKCS#8 RSA");
        assert_eq!(made.kid, thumbprint(&key.n_bytes(), &key.e_bytes()));
    }

    #[test]
    fn tells_the_owner_to_store_a_key_only_in_a_fresh_setup_or_the_next_slot() {
        assert!(HINT.contains("fresh setup"));
        assert!(HINT.contains("OIDC_KEY_A"));
        assert!(HINT.contains("next slot"));
        assert!(HINT.contains("pawl keys rotate"));
        assert!(!HINT.contains("any slot"));
    }

    #[test]
    fn tells_the_owner_to_start_the_rest_right_after_a_key_is_put_by_hand() {
        assert!(HINT.contains("pawl keys placed"));
        assert!(HINT.contains("24 hour rest"));
    }

    #[test]
    fn names_an_rsa_key_by_the_rfc_7638_thumbprint() {
        let n = URL_SAFE_NO_PAD.decode(RFC_7638_N).expect("n");
        let e = URL_SAFE_NO_PAD.decode(RFC_7638_E).expect("e");
        assert_eq!(thumbprint(&n, &e), RFC_7638_KID);
    }
}
