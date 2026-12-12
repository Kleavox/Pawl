import { afterEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { migratedDb, type TestDb } from "./db.testkit";
import { importSigningKey, signJwt } from "./jose";
import { loadSigningKey, publicJwks, signingSlot } from "./keys";
import { mintAccessToken, verifyAccessToken } from "./tokens";

const ISSUER = "https://pawl.product.test";

async function generated(kind: "EC" | "RSA" = "EC"): Promise<string> {
  const pair = (await crypto.subtle.generateKey(
    kind === "RSA"
      ? {
          name: "RSASSA-PKCS1-v1_5",
          modulusLength: 2048,
          publicExponent: new Uint8Array([1, 0, 1]),
          hash: "SHA-256",
        }
      : { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  return btoa(String.fromCharCode(...new Uint8Array(pkcs8 as ArrayBuffer)));
}

async function ring(
  slot: string,
  held: ("A" | "B" | "C")[] = ["A", "B", "C"],
  rsa: ("A" | "B" | "C")[] = [],
): Promise<{ env: Env; db: TestDb; secrets: Record<string, string> }> {
  const db = migratedDb();
  db.sqlite
    .prepare("UPDATE settings SET value = ? WHERE key = 'signing_slot'")
    .run(slot);
  const secrets: Record<string, string> = {};
  for (const name of held) {
    secrets[name] = await generated(rsa.includes(name) ? "RSA" : "EC");
  }
  const env = {
    DB: db.DB,
    PUBLIC_ORIGIN: ISSUER,
    ...Object.fromEntries(
      held.map((name) => [`OIDC_KEY_${name}`, secrets[name]]),
    ),
  } as unknown as Env;
  return { env, db, secrets };
}

async function kidOf(secret: string | undefined): Promise<string> {
  return (await importSigningKey(secret ?? "")).jwk.kid;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("signingSlot", () => {
  it("reads the pointer the schema seeds", async () => {
    const { env } = await ring("A");
    expect(await signingSlot(env)).toBe("A");
  });

  it("holds the pointer for sixty seconds, then reads it again", async () => {
    vi.useFakeTimers();
    const { env, db } = await ring("A");
    expect(await signingSlot(env)).toBe("A");
    db.sqlite.prepare("UPDATE settings SET value = 'B'").run();
    vi.advanceTimersByTime(59_000);
    expect(await signingSlot(env)).toBe("A");
    vi.advanceTimersByTime(2_000);
    expect(await signingSlot(env)).toBe("B");
  });

  it("fails closed when the row is missing", async () => {
    const { env, db } = await ring("A");
    db.sqlite.prepare("DELETE FROM settings").run();
    await expect(signingSlot(env)).rejects.toThrow(/signing_slot/);
    await expect(loadSigningKey(env)).rejects.toThrow(/signing_slot/);
    await expect(publicJwks(env)).rejects.toThrow(/signing_slot/);
  });

  it("fails closed on a value that names no slot", async () => {
    for (const value of ["D", "a", "", "A "]) {
      const { env } = await ring(value);
      await expect(signingSlot(env)).rejects.toThrow(/signing_slot/);
    }
  });
});

describe("publicJwks", () => {
  it("publishes the current key with a kid and no private material", async () => {
    const { env, secrets } = await ring("A", ["A"]);
    const jwks = await publicJwks(env);
    expect(jwks.keys).toHaveLength(1);
    expect(jwks.keys[0]).toMatchObject({
      kty: "EC",
      crv: "P-256",
      alg: "ES256",
      use: "sig",
    });
    expect(jwks.keys[0]?.kid).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(jwks.keys[0]?.kid).toBe(await kidOf(secrets.A));
    expect(jwks.keys[0]).not.toHaveProperty("d");
  });

  it("lists the current slot, then the next, then the previous", async () => {
    const { env, secrets } = await ring("B");
    const kids = (await publicJwks(env)).keys.map(({ kid }) => kid);
    expect(kids).toEqual([
      await kidOf(secrets.B),
      await kidOf(secrets.C),
      await kidOf(secrets.A),
    ]);
  });

  it("wraps the ring from C to A and back to B", async () => {
    const { env, secrets } = await ring("C");
    const kids = (await publicJwks(env)).keys.map(({ kid }) => kid);
    expect(kids).toEqual([
      await kidOf(secrets.C),
      await kidOf(secrets.A),
      await kidOf(secrets.B),
    ]);
  });

  it("skips a slot that holds no secret", async () => {
    const { env, secrets } = await ring("B", ["B", "A"]);
    const kids = (await publicJwks(env)).keys.map(({ kid }) => kid);
    expect(kids).toEqual([await kidOf(secrets.B), await kidOf(secrets.A)]);
  });

  it("publishes an EC and an RSA key side by side in a mixed ring", async () => {
    const { env, secrets } = await ring("A", ["A", "B", "C"], ["B"]);
    const { keys } = await publicJwks(env);
    expect(keys.map(({ kty, alg }) => [kty, alg])).toEqual([
      ["EC", "ES256"],
      ["RSA", "RS256"],
      ["EC", "ES256"],
    ]);
    expect(keys.map(({ kid }) => kid)).toEqual([
      await kidOf(secrets.A),
      await kidOf(secrets.B),
      await kidOf(secrets.C),
    ]);
    const published = keys[1];
    expect(published).toMatchObject({ kty: "RSA", use: "sig", e: "AQAB" });
    expect(published).toHaveProperty("n");
    for (const key of keys) {
      for (const secret of ["d", "p", "q", "dp", "dq", "qi"]) {
        expect(key).not.toHaveProperty(secret);
      }
    }
  });

  it("publishes RSA keys alone and in the reverse mix", async () => {
    const alone = await ring("A", ["A"], ["A"]);
    expect((await publicJwks(alone.env)).keys.map(({ alg }) => alg)).toEqual([
      "RS256",
    ]);
    const reverse = await ring("B", ["A", "B", "C"], ["A", "C"]);
    expect((await publicJwks(reverse.env)).keys.map(({ alg }) => alg)).toEqual([
      "ES256",
      "RS256",
      "RS256",
    ]);
  });

  it("publishes a key held in two slots once", async () => {
    const { env, secrets } = await ring("A");
    const twin = { ...env, OIDC_KEY_C: secrets.A } as Env;
    expect((await publicJwks(twin)).keys).toHaveLength(2);
  });

  it("fails loudly when no slot holds a key", async () => {
    const { env } = await ring("A", []);
    await expect(publicJwks(env)).rejects.toThrow(/no signing key/);
  });

  it("publishes the key a slot holds now, not the one it held before", async () => {
    const { env } = await ring("A", ["A"]);
    const before = (await publicJwks(env)).keys[0]?.kid;
    const fresh = await generated();
    const after = (await publicJwks({ ...env, OIDC_KEY_A: fresh } as Env))
      .keys[0]?.kid;
    expect(after).toBe(await kidOf(fresh));
    expect(after).not.toBe(before);
  });
});

describe("loadSigningKey", () => {
  it("names the signing key by the same kid it publishes", async () => {
    const { env } = await ring("A");
    const [published] = (await publicJwks(env)).keys;
    expect((await loadSigningKey(env)).jwk.kid).toBe(published?.kid);
  });

  it("signs with the slot the pointer names", async () => {
    const { env, secrets } = await ring("B");
    expect((await loadSigningKey(env)).jwk.kid).toBe(await kidOf(secrets.B));
  });

  it("does not fall back to another slot when the current one is unset", async () => {
    const { env } = await ring("B", ["A", "C"]);
    await expect(loadSigningKey(env)).rejects.toThrow(/OIDC_KEY_B/);
    await expect(
      mintAccessToken(env, { audience: ISSUER, sub: "u", scopes: [] }),
    ).rejects.toThrow(/OIDC_KEY_B/);
  });

  it("signs with the slot's own algorithm", async () => {
    for (const [slot, alg] of [
      ["A", "ES256"],
      ["B", "RS256"],
    ] as const) {
      const { env, secrets } = await ring(slot, ["A", "B"], ["B"]);
      const signer = await loadSigningKey(env);
      expect(signer.jwk.alg).toBe(alg);
      const token = await mintAccessToken(env, {
        audience: ISSUER,
        sub: "user-1",
        scopes: ["openid"],
      });
      const header = JSON.parse(atob(token.split(".")[0] ?? "")) as {
        alg: string;
        kid: string;
      };
      expect(header.alg).toBe(alg);
      expect(header.kid).toBe(await kidOf(secrets[slot]));
      expect(await verifyAccessToken(env, token, ISSUER)).toMatchObject({
        sub: "user-1",
      });
    }
  });

  it("imports a slot once and again when its secret changes", async () => {
    const { env } = await ring("A", ["A"]);
    const first = await loadSigningKey(env);
    expect(await loadSigningKey(env)).toBe(first);
    const fresh = await generated();
    const next = await loadSigningKey({ ...env, OIDC_KEY_A: fresh } as Env);
    expect(next).not.toBe(first);
    expect(next.jwk.kid).toBe(await kidOf(fresh));
  });
});

describe("tokens across the ring", () => {
  const input = { audience: ISSUER, sub: "user-1", scopes: ["openid"] };

  it("signs with the current slot and verifies against the ring", async () => {
    const { env, secrets } = await ring("B");
    const token = await mintAccessToken(env, input);
    const header = JSON.parse(atob(token.split(".")[0] ?? "")) as {
      kid: string;
    };
    expect(header.kid).toBe(await kidOf(secrets.B));
    expect(await verifyAccessToken(env, token, ISSUER)).toMatchObject({
      sub: "user-1",
    });
  });

  it("verifies a token signed with the previous or the next slot", async () => {
    const { env, secrets } = await ring("B");
    for (const slot of ["A", "C"]) {
      const now = Math.floor(Date.now() / 1000);
      const token = await signJwt(
        await importSigningKey(secrets[slot] ?? ""),
        {
          iss: ISSUER,
          aud: ISSUER,
          sub: "user-1",
          scope: "openid",
          iat: now,
          exp: now + 600,
        },
        "at+jwt",
      );
      expect(await verifyAccessToken(env, token, ISSUER), slot).not.toBeNull();
    }
  });

  it("verifies a token signed by the other kind of key in a mixed ring", async () => {
    for (const [current, older] of [
      ["A", "B"],
      ["B", "A"],
    ] as const) {
      const { env, secrets } = await ring(current, ["A", "B"], ["B"]);
      const now = Math.floor(Date.now() / 1000);
      const token = await signJwt(
        await importSigningKey(secrets[older] ?? ""),
        {
          iss: ISSUER,
          aud: ISSUER,
          sub: "user-1",
          scope: "openid",
          iat: now,
          exp: now + 600,
        },
        "at+jwt",
      );
      expect(
        await verifyAccessToken(env, token, ISSUER),
        current,
      ).not.toBeNull();
      const rotated = { ...env, [`OIDC_KEY_${older}`]: await generated() };
      expect(
        await verifyAccessToken(rotated as Env, token, ISSUER),
        current,
      ).toBeNull();
    }
  });

  it("refuses a token signed with a key outside the ring", async () => {
    const { env } = await ring("B");
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      await importSigningKey(await generated()),
      {
        iss: ISSUER,
        aud: ISSUER,
        sub: "user-1",
        scope: "openid",
        iat: now,
        exp: now + 600,
      },
      "at+jwt",
    );
    expect(await verifyAccessToken(env, token, ISSUER)).toBeNull();
  });

  it("stops accepting a slot whose key was replaced by a rotation", async () => {
    const { env, secrets } = await ring("B");
    const now = Math.floor(Date.now() / 1000);
    const token = await signJwt(
      await importSigningKey(secrets.A ?? ""),
      {
        iss: ISSUER,
        aud: ISSUER,
        sub: "user-1",
        scope: "openid",
        iat: now,
        exp: now + 600,
      },
      "at+jwt",
    );
    expect(await verifyAccessToken(env, token, ISSUER)).not.toBeNull();
    const rotated = { ...env, OIDC_KEY_A: await generated() } as Env;
    expect(await verifyAccessToken(rotated, token, ISSUER)).toBeNull();
  });
});
