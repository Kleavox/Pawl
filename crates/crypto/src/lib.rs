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
}
