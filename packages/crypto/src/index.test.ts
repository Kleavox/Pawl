import { hkdfSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

import * as crypto from "./index";
import {
  createPasswordCredential,
  decodeBase64Url,
  deriveAuthVerifier,
  encodeBase64Url,
  initCrypto,
} from "./index";

beforeAll(async () => {
  await initCrypto(
    readFileSync(new URL("../pkg/crypto_bg.wasm", import.meta.url)),
  );
});

describe("password credential", () => {
  it("is a 16-byte salt and a 256-bit verifier, both base64url", async () => {
    const credential = await createPasswordCredential("correct horse");
    expect(credential.salt).toMatch(/^[A-Za-z0-9_-]{22}$/u);
    expect(credential.authVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(Object.keys(credential).sort()).toEqual(["authVerifier", "salt"]);
  });

  it("derives the same verifier from the same password and salt", async () => {
    const credential = await createPasswordCredential("correct horse");
    expect(await deriveAuthVerifier("correct horse", credential.salt)).toBe(
      credential.authVerifier,
    );
  });

  it("derives another verifier for another password or another salt", async () => {
    const credential = await createPasswordCredential("correct horse");
    expect(await deriveAuthVerifier("wrong horse", credential.salt)).not.toBe(
      credential.authVerifier,
    );
    const other = await createPasswordCredential("correct horse");
    expect(other.salt).not.toBe(credential.salt);
    expect(other.authVerifier).not.toBe(credential.authVerifier);
  });

  it("is Argon2 then HKDF-SHA-256 with an empty salt and the one label", async () => {
    const salt = encodeBase64Url(new Uint8Array(16).fill(7));
    const wasm = (await import("../pkg/crypto.js")) as unknown as {
      derive_key: (password: string, salt: Uint8Array) => Uint8Array;
    };
    const stretched = wasm.derive_key("correct horse", decodeBase64Url(salt));
    const expected = encodeBase64Url(
      new Uint8Array(
        hkdfSync("sha256", stretched, new Uint8Array(0), "pawl/auth/v1", 32),
      ),
    );
    expect(await deriveAuthVerifier("correct horse", salt)).toBe(expected);
  });
});

describe("module surface", () => {
  it("keeps the token helpers", () => {
    for (const name of [
      "decodeBase64Url",
      "encodeBase64Url",
      "initCrypto",
      "randomToken",
      "sha256Base64Url",
      "sha256Hex",
      "timingSafeEqual",
      "withInitCrypto",
    ]) {
      expect(Object.keys(crypto), name).toContain(name);
    }
  });

  it("exports none of the key-pair, stream or seal code", () => {
    for (const name of [
      "STREAM_CHUNK_OVERHEAD",
      "createAccountCredential",
      "createStreamDecryptor",
      "createStreamEncryptor",
      "deriveLoginKeys",
      "hashPassword",
      "unlockAccount",
      "unsealWithPrivateKey",
      "unwrapPrivateKey",
      "verifyPassword",
      "sealToPublicKey",
      "wrapPrivateKey",
      "HKDF_MK_INFO",
      "HKDF_SEAL_INFO",
    ]) {
      expect(Object.keys(crypto), name).not.toContain(name);
    }
  });
});
