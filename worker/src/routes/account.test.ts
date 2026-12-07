import { beforeEach, describe, expect, it, vi } from "vitest";

import app from "../app";
import type { Env } from "../env";
import { hashAuthVerifier, hashToken } from "../lib/crypto";
import { putEphemeral } from "../lib/ephemeral";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";

const ORIGIN = "https://pass.product.test";
const credential = { salt: "s".repeat(22), authVerifier: "v".repeat(43) };

let db: TestDb;
let env: Env;

async function post(path: string, body: unknown, cookie?: string) {
  return app.request(
    new Request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        "cf-connecting-ip": "203.0.113.9",
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
    undefined,
    env,
  );
}

async function freshCookie(): Promise<string> {
  const token = "passed-the-check";
  await putEphemeral(
    env,
    `verification:${await hashToken(token)}`,
    { scope: "fresh" },
    60,
  );
  return `__Host-verified=${token}`;
}

function passwordRow(userId: string) {
  return db.sqlite
    .prepare("SELECT kdf_salt, verifier_hash FROM passwords WHERE user_id = ?")
    .get(userId) as { kdf_salt: string; verifier_hash: string } | undefined;
}

beforeEach(() => {
  db = migratedDb();
  env = {
    ENVIRONMENT: "development",
    PUBLIC_ORIGIN: ORIGIN,
    ROOT_DOMAIN: "product.test",
    FROM_EMAIL: "Product <no-reply@product.test>",
    DB: db.DB,
    SIGNIN_RATE_LIMIT: { limit: async () => ({ success: true }) },
    SIGNIN_TRY_LIMIT: { limit: async () => ({ success: true }) },
    SIGNIN_FAILURE_LIMIT: { limit: async () => ({ success: true }) },
    ASSETS: { fetch: async () => new Response("asset") },
  } as unknown as Env;
});

describe("registering with a password", () => {
  it("keeps the salt and the verifier's hash, and prelogin hands the salt back", async () => {
    const response = await post(
      "/api/register",
      { email: "ana@product.test", username: "ana", credential },
      await freshCookie(),
    );
    expect(response.status).toBe(201);
    const user = db.sqlite
      .prepare("SELECT id FROM users WHERE email = 'ana@product.test'")
      .get() as { id: string };
    expect(passwordRow(user.id)).toEqual({
      kdf_salt: credential.salt,
      verifier_hash: await hashAuthVerifier(credential.authVerifier),
    });

    const prelogin = await post("/api/login/prelogin", {
      email: "ana@product.test",
    });
    expect(await prelogin.json()).toEqual({ salt: credential.salt });
  });

  it("refuses the old body with a key pair under keys", async () => {
    const response = await post(
      "/api/register",
      {
        email: "ana@product.test",
        username: "ana",
        keys: {
          ...credential,
          accountPublicKey: "p".repeat(40),
          wrappedPrivateKey: "w".repeat(40),
        },
      },
      await freshCookie(),
    );
    expect(response.status).toBe(400);
    expect(db.sqlite.prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({
      n: 0,
    });
  });
});

describe("asking for the salt before signing in", () => {
  const WRONG = "w".repeat(43);

  async function saltOf(email: string): Promise<string> {
    const response = await post("/api/login/prelogin", { email });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { salt: string };
    expect(Object.keys(body)).toEqual(["salt"]);
    return body.salt;
  }

  beforeEach(async () => {
    env.IP_HASH_SECRET = "hash-secret";
    seedUser(db, { id: "u1", email: "ana@product.test", username: "ana" });
    db.sqlite
      .prepare(
        "INSERT INTO passwords (user_id, kdf_salt, verifier_hash) VALUES ('u1', ?, ?)",
      )
      .run(credential.salt, await hashAuthVerifier(credential.authVerifier));
    seedUser(db, { id: "u2", email: "code@product.test", username: "code" });
    seedUser(db, { id: "u3", email: "google@product.test", username: "g" });
    db.sqlite
      .prepare(
        "INSERT INTO identities (id, user_id, provider, provider_subject) VALUES ('i3', 'u3', 'google', 'sub-3')",
      )
      .run();
  });

  it("hands a person with a password the salt that was stored", async () => {
    expect(await saltOf("ana@product.test")).toBe(credential.salt);
  });

  it("hands an unknown address a salt, the same one every time", async () => {
    const first = await saltOf("nobody@product.test");
    expect(first).toMatch(/^[A-Za-z0-9_-]{22}$/u);
    expect(await saltOf("nobody@product.test")).toBe(first);
    expect(await saltOf("someone@product.test")).not.toBe(first);
  });

  it("hands a person who has no password a salt of the same kind", async () => {
    for (const email of ["code@product.test", "google@product.test"]) {
      const salt = await saltOf(email);
      expect(salt, email).toMatch(/^[A-Za-z0-9_-]{22}$/u);
      expect(Buffer.from(salt, "base64url").toString("base64url")).toBe(salt);
      expect(Buffer.from(salt, "base64url")).toHaveLength(16);
      expect(salt).not.toBe(await saltOf("nobody@product.test"));
    }
  });

  it("reads every address as the sign-in does, whatever its case", async () => {
    expect(await saltOf("Nobody@Product.Test")).toBe(
      await saltOf("nobody@product.test"),
    );
  });

  it("changes its decoys with the secret, so they cannot be told from real salts by anyone without it", async () => {
    const before = await saltOf("nobody@product.test");
    env.IP_HASH_SECRET = "another-secret";
    expect(await saltOf("nobody@product.test")).not.toBe(before);
  });

  it("looks the same up for a person with a password, one without and a stranger", async () => {
    const prepare = vi.spyOn(db.DB, "prepare");
    const counts: number[] = [];
    for (const email of [
      "ana@product.test",
      "code@product.test",
      "nobody@product.test",
    ]) {
      prepare.mockClear();
      await saltOf(email);
      counts.push(prepare.mock.calls.length);
    }
    expect(counts).toEqual([1, 1, 1]);
  });

  it("fails closed in production when the secret is missing, and does not hand out a decoy anyone could compute", async () => {
    env.ENVIRONMENT = "production";
    delete env.IP_HASH_SECRET;
    vi.spyOn(console, "error").mockImplementation(() => undefined);

    const response = await post("/api/login/prelogin", {
      email: "nobody@product.test",
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ code: "internal_error" });
  });

  it("refuses the decoy salt's verifier as it refuses a wrong password", async () => {
    const answers = [];
    for (const [email, verifier] of [
      ["ana@product.test", WRONG],
      ["code@product.test", credential.authVerifier],
      ["nobody@product.test", credential.authVerifier],
    ] as const) {
      const response = await post("/api/login", {
        email,
        authVerifier: verifier,
      });
      answers.push([response.status, await response.json()]);
    }
    expect(answers[0]).toEqual([
      401,
      {
        code: "invalid_credentials",
        message: "Email or password is incorrect.",
      },
    ]);
    expect(answers[1]).toEqual(answers[0]);
    expect(answers[2]).toEqual(answers[0]);
  });
});

describe("resetting a password", () => {
  it("replaces the salt and the hash with the new credential", async () => {
    seedUser(db, { id: "u1", email: "ana@product.test", username: "ana" });
    db.sqlite
      .prepare(
        "INSERT INTO passwords (user_id, kdf_salt, verifier_hash) VALUES ('u1', 'old-salt', 'old-hash')",
      )
      .run();
    const raw = "r".repeat(43);
    db.sqlite
      .prepare(
        `INSERT INTO verification_tokens (id, user_id, purpose, token_hash, expires_at)
         VALUES ('t1', 'u1', 'PASSWORD_RESET', ?, ?)`,
      )
      .run(await hashToken(raw), new Date(Date.now() + 60_000).toISOString());

    const response = await post("/api/password/reset", {
      token: raw,
      credential,
    });
    expect(response.status).toBe(200);
    expect(passwordRow("u1")).toEqual({
      kdf_salt: credential.salt,
      verifier_hash: await hashAuthVerifier(credential.authVerifier),
    });
  });
});
