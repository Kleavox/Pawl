import { describe, expect, it } from "vitest";
import { encodeBase64Url } from "@pawl/crypto";
import {
  decoySalt,
  hashAuthVerifier,
  hashSecret,
  hashToken,
  hmac,
  keyedHash,
  randomToken,
  verifyAuthVerifier,
} from "./crypto";

describe("auth verifier", () => {
  it("accepts the matching verifier and rejects others", async () => {
    const verifier = randomToken();
    const stored = await hashAuthVerifier(verifier);

    await expect(verifyAuthVerifier(verifier, stored)).resolves.toBe(true);
    await expect(verifyAuthVerifier(randomToken(), stored)).resolves.toBe(
      false,
    );
  });
});

describe("tokens", () => {
  it("generates URL-safe random values and stable hashes", async () => {
    const token = randomToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(token.length).toBeGreaterThanOrEqual(40);
    await expect(hashToken(token)).resolves.toBe(await hashToken(token));
  });
});

describe("the secret that keys hashes of addresses", () => {
  it("refuses to hash in production without IP_HASH_SECRET, instead of using a name anyone can read", async () => {
    const bare = { ENVIRONMENT: "production" } as const;

    await expect(keyedHash(bare, "203.0.113.9")).rejects.toThrow(
      "IP_HASH_SECRET is required in production",
    );
    await expect(decoySalt(bare, "a@b.test")).rejects.toThrow(
      "IP_HASH_SECRET is required in production",
    );
  });

  it("keys a hash with the secret in production, and the secret changes it", async () => {
    const one = { ENVIRONMENT: "production", IP_HASH_SECRET: "one" } as const;
    const two = { ENVIRONMENT: "production", IP_HASH_SECRET: "two" } as const;

    await expect(keyedHash(one, "x")).resolves.toBe(await keyedHash(one, "x"));
    await expect(keyedHash(two, "x")).resolves.not.toBe(
      await keyedHash(one, "x"),
    );
    await expect(decoySalt(two, "a@b.test")).resolves.not.toBe(
      await decoySalt(one, "a@b.test"),
    );
  });

  it("keeps every purpose's tag apart, so no value hashed for one use is a tag of another", async () => {
    const env = { ENVIRONMENT: "production", IP_HASH_SECRET: "one" } as const;
    const raw = async (value: string) =>
      encodeBase64Url(await hmac(hashSecret(env), value));

    expect(await keyedHash(env, "x")).not.toBe(await raw("x"));
    expect(await keyedHash(env, "x")).toBe(await raw("keyed x"));
    expect(await keyedHash(env, "reauth 1 y")).not.toBe(
      await raw("reauth 1 y"),
    );
  });

  it("falls back to a fixed name outside production, so local runs need no secret", async () => {
    for (const ENVIRONMENT of ["development", "preview"] as const) {
      const bare = { ENVIRONMENT };
      await expect(keyedHash(bare, "x")).resolves.toMatch(
        /^[A-Za-z0-9_-]{43}$/,
      );
      await expect(decoySalt(bare, "a@b.test")).resolves.toMatch(
        /^[A-Za-z0-9_-]{22}$/,
      );
    }
  });
});
