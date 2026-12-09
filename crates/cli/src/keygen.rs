use base64::Engine;
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use p256::SecretKey;
use p256::elliptic_curve::Generate;
use p256::elliptic_curve::sec1::ToSec1Point;
use p256::pkcs8::EncodePrivateKey;
use rand_core::{OsRng, RngCore};
use sha2::{Digest, Sha256};

pub struct Generated {
    pub signing_key: String,
    pub sub_secret: String,
    pub kid: String,
}

pub const HINT: &str = "OIDC_KEY_A belongs in a fresh setup only: store it with `pnpm exec wrangler secret put OIDC_KEY_A --name pawl` when the Worker holds no signing key, and OIDC_SUB_SECRET likewise. To replace a key later use `pawl keys rotate`, or put a key by hand in the next slot only (the one after settings.signing_slot), never in a slot that signs or is still published, and run `pawl keys placed` right after it, which starts the 24 hour rest so `pawl keys rotate` cannot move the pointer to a key published only minutes ago. Keep no other copy.";

pub fn secret() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

fn thumbprint(x: &[u8], y: &[u8]) -> String {
    let canonical = format!(
        r#"{{"crv":"P-256","kty":"EC","x":"{}","y":"{}"}}"#,
        URL_SAFE_NO_PAD.encode(x),
        URL_SAFE_NO_PAD.encode(y)
    );
    URL_SAFE_NO_PAD.encode(Sha256::digest(canonical))
}

pub fn generate() -> Generated {
    let key = SecretKey::generate();
    let der = key
        .to_pkcs8_der()
        .expect("a fresh P-256 key encodes as PKCS#8");
    let point = key.public_key().to_sec1_point(false);
    Generated {
        signing_key: STANDARD.encode(der.as_bytes()),
        sub_secret: secret(),
        kid: thumbprint(
            point.x().expect("an uncompressed point has x"),
            point.y().expect("an uncompressed point has y"),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use p256::pkcs8::DecodePrivateKey;

    const RFC_7515_X: &str = "f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU";
    const RFC_7515_Y: &str = "x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0";
    const RFC_7515_KID: &str = "oKIywvGUpTVTyxMQ3bwIIeQUudfr_CkLMjCE19ECD-U";

    #[test]
    fn makes_a_key_the_provider_can_read_and_a_fresh_pairwise_secret() {
        let first = generate();
        let second = generate();
        let der = STANDARD.decode(&first.signing_key).expect("base64");
        assert!(SecretKey::from_pkcs8_der(&der).is_ok());
        assert_ne!(first.signing_key, second.signing_key);
        assert_ne!(first.kid, second.kid);
        assert_ne!(first.sub_secret, second.sub_secret);
        assert_eq!(first.sub_secret.len(), 43);
        assert_eq!(first.kid.len(), 43);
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
    fn names_a_key_by_the_rfc_7638_thumbprint_jose_computes() {
        let x = URL_SAFE_NO_PAD.decode(RFC_7515_X).expect("x");
        let y = URL_SAFE_NO_PAD.decode(RFC_7515_Y).expect("y");
        assert_eq!(thumbprint(&x, &y), RFC_7515_KID);
    }
}
