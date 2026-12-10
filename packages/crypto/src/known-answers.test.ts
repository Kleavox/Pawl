import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";

import { deriveAuthVerifier, encodeBase64Url, initCrypto } from "./index";

interface Vector {
  password: string;
  salt: Uint8Array;
  key: string;
  verifier: string;
}

const vectors: Vector[] = [
  {
    password: "correct horse battery staple",
    salt: Uint8Array.from({ length: 16 }, (_, i) => i),
    key: "818259b6310026a8e0dbac5d2e6927abcfdb07b32258fac4f61b18b80f929085",
    verifier:
      "0d652736cdde9ec5100a9776d6cd4ae39ed5455974d8ef74a31804570f5e40c9",
  },
  {
    password: "pässwörd-密码-\u{1f511}",
    salt: Uint8Array.from({ length: 16 }, (_, i) => 0xa0 + i),
    key: "582346cd2ff810d31104f8719f32f4da15f18cb79e0a7185b32af367e84607e9",
    verifier:
      "bbb21a67ec91c738915f4bba2c526ddac7ba77fcd9c72f07072fafcdf7746cd7",
  },
  {
    password: "",
    salt: new Uint8Array(16).fill(0xff),
    key: "3b623cc8b6ec04e90bc5df77aeba8769a703f3d36821bfb57a70f13111f15b96",
    verifier:
      "646d90af7a86bbd1b28b40c1b4d2de14befd17b7069a6222dc74754c8b06e8bb",
  },
];

const hex = (bytes: Uint8Array): string => Buffer.from(bytes).toString("hex");

beforeAll(async () => {
  await initCrypto(
    readFileSync(new URL("../pkg/crypto_bg.wasm", import.meta.url)),
  );
});

describe("the wasm Argon2 known answers", () => {
  it("derives the pinned key for an ASCII, a Unicode and an empty password", async () => {
    const wasm = (await import("../pkg/crypto.js")) as unknown as {
      derive_key: (password: string, salt: Uint8Array) => Uint8Array;
    };
    for (const vector of vectors) {
      expect(
        hex(wasm.derive_key(vector.password, vector.salt)),
        JSON.stringify(vector.password),
      ).toBe(vector.key);
    }
  });

  it("derives the pinned verifier through HKDF with the one label", async () => {
    for (const vector of vectors) {
      const expected = encodeBase64Url(Buffer.from(vector.verifier, "hex"));
      expect(
        await deriveAuthVerifier(vector.password, encodeBase64Url(vector.salt)),
        JSON.stringify(vector.password),
      ).toBe(expected);
    }
  });
});
