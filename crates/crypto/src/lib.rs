#![deny(dead_code)]

use argon2::Argon2;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn derive_key(password: &str, salt: &[u8]) -> Result<Vec<u8>, JsValue> {
    let mut out = [0u8; 32];
    Argon2::default()
        .hash_password_into(password.as_bytes(), salt, &mut out)
        .map_err(|e| JsValue::from_str(&e.to_string()))?;
    Ok(out.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn derive_key_is_deterministic_and_salt_dependent() {
        let first = derive_key("correct horse", b"saltsaltsalt1234").unwrap();
        let again = derive_key("correct horse", b"saltsaltsalt1234").unwrap();
        let other = derive_key("correct horse", b"different-salt!!").unwrap();
        let wrong = derive_key("wrong horse", b"saltsaltsalt1234").unwrap();
        assert_eq!(first.len(), 32);
        assert_eq!(first, again);
        assert_ne!(first, other);
        assert_ne!(first, wrong);
    }

    use sha2::{Digest, Sha256};

    struct Vector {
        password: &'static str,
        salt: [u8; 16],
        key: &'static str,
        verifier: &'static str,
    }

    fn vectors() -> [Vector; 3] {
        [
            Vector {
                password: "correct horse battery staple",
                salt: core::array::from_fn(|i| i as u8),
                key: "818259b6310026a8e0dbac5d2e6927abcfdb07b32258fac4f61b18b80f929085",
                verifier: "0d652736cdde9ec5100a9776d6cd4ae39ed5455974d8ef74a31804570f5e40c9",
            },
            Vector {
                password: "p\u{e4}ssw\u{f6}rd-\u{5bc6}\u{7801}-\u{1f511}",
                salt: core::array::from_fn(|i| 0xa0 + i as u8),
                key: "582346cd2ff810d31104f8719f32f4da15f18cb79e0a7185b32af367e84607e9",
                verifier: "bbb21a67ec91c738915f4bba2c526ddac7ba77fcd9c72f07072fafcdf7746cd7",
            },
            Vector {
                password: "",
                salt: [0xff; 16],
                key: "3b623cc8b6ec04e90bc5df77aeba8769a703f3d36821bfb57a70f13111f15b96",
                verifier: "646d90af7a86bbd1b28b40c1b4d2de14befd17b7069a6222dc74754c8b06e8bb",
            },
        ]
    }

    fn hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    fn hmac_sha256(key: &[u8], message: &[u8]) -> Vec<u8> {
        let mut inner_pad = [0x36u8; 64];
        let mut outer_pad = [0x5cu8; 64];
        for (i, byte) in key.iter().enumerate() {
            inner_pad[i] ^= byte;
            outer_pad[i] ^= byte;
        }
        let mut inner = Sha256::new();
        inner.update(inner_pad);
        inner.update(message);
        let mut outer = Sha256::new();
        outer.update(outer_pad);
        outer.update(inner.finalize().as_slice());
        outer.finalize().as_slice().to_vec()
    }

    fn auth_verifier(stretched: &[u8]) -> Vec<u8> {
        let prk = hmac_sha256(&[0u8; 32], stretched);
        hmac_sha256(&prk, b"pawl/auth/v1\x01")
    }

    #[test]
    fn derive_key_matches_the_known_answers() {
        for vector in vectors() {
            let key = derive_key(vector.password, &vector.salt).unwrap();
            assert_eq!(hex(&key), vector.key, "{:?}", vector.password);
        }
    }

    #[test]
    fn auth_verifier_matches_the_known_answers() {
        for vector in vectors() {
            let key = derive_key(vector.password, &vector.salt).unwrap();
            assert_eq!(
                hex(&auth_verifier(&key)),
                vector.verifier,
                "{:?}",
                vector.password
            );
        }
    }
}
