import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import app from "../app";
import type { Env } from "../env";
import { SESSION_COOKIE } from "../lib/config";
import { hashAuthVerifier, hashToken } from "../lib/crypto";
import { putEphemeral } from "../lib/ephemeral";
import { issueOtp } from "../lib/otp";
import { createSession } from "../lib/session";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";

const ORIGIN = "https://pawl.product.test";
const VICTIM = "victim@product.test";
const attacker = { salt: "a".repeat(22), authVerifier: "a".repeat(43) };
const owner = { salt: "o".repeat(22), authVerifier: "o".repeat(43) };

let db: TestDb;
let env: Env;
let mail: Array<{ to: string; html?: string }>;

const ctx = {
  waitUntil: () => undefined,
  passThroughOnException: () => undefined,
} as unknown as ExecutionContext;

function post(path: string, body: unknown, cookie?: string) {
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
    ctx,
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

async function register(
  username: string,
  credential: { salt: string; authVerifier: string },
  email = VICTIM,
) {
  const response = await post(
    "/api/register",
    { email, username, credential },
    await freshCookie(),
  );
  expect(response.status).toBe(201);
  const line = registerLine(response);
  expect(line).toBeDefined();
  return { line: line!, cookie: line!.split(";")[0]!, token: lastLinkToken() };
}

function registerLine(response: Response): string | undefined {
  return response.headers
    .getSetCookie()
    .find((entry) => entry.startsWith("__Host-register="));
}

function lastLinkToken(): string {
  const links = mail
    .map((each) => each.html?.match(/\/verify\?token=([A-Za-z0-9_-]+)/u))
    .filter((match) => match);
  return links.at(-1)![1]!;
}

function userRow(email = VICTIM) {
  return db.sqlite
    .prepare(
      `SELECT id, username, email_verified_at, auth_version
       FROM users WHERE email = ?`,
    )
    .get(email) as {
    id: string;
    username: string | null;
    email_verified_at: string | null;
    auth_version: number;
  };
}

function count(table: string, userId: string): number {
  return (
    db.sqlite
      .prepare(`SELECT count(*) AS n FROM ${table} WHERE user_id = ?`)
      .get(userId) as { n: number }
  ).n;
}

function passwordIdentities(userId: string): number {
  return (
    db.sqlite
      .prepare(
        "SELECT count(*) AS n FROM identities WHERE user_id = ? AND provider = 'password'",
      )
      .get(userId) as { n: number }
  ).n;
}

function login(authVerifier: string) {
  return post("/api/login", { email: VICTIM, authVerifier });
}

async function plant(userId: string) {
  const session = await createSession(
    env,
    { id: userId, email: VICTIM, username: "mallory", role: "USER" },
    1,
  );
  db.sqlite
    .prepare(
      `INSERT INTO passkeys (id, user_id, public_key) VALUES ('pk1', ?, 'key')`,
    )
    .run(userId);
  db.sqlite
    .prepare(
      `INSERT INTO webauthn_challenges (challenge_hash, purpose, user_id, expires_at)
       VALUES ('ch1', 'register', ?, '2099-01-01T00:00:00.000Z')`,
    )
    .run(userId);
  db.sqlite
    .prepare(
      `INSERT INTO verification_tokens (id, user_id, purpose, token_hash, expires_at)
       VALUES ('reset1', ?, 'PASSWORD_RESET', 'reset-hash', '2099-01-01T00:00:00.000Z')`,
    )
    .run(userId);
  return session;
}

async function handedOver(userId: string): Promise<void> {
  expect(userRow().email_verified_at).not.toBeNull();
  expect(count("passwords", userId)).toBe(0);
  expect(passwordIdentities(userId)).toBe(0);
  expect(count("passkeys", userId)).toBe(0);
  expect(count("webauthn_challenges", userId)).toBe(0);
  expect(count("verification_tokens", userId)).toBe(0);
  expect(userRow().username).toBeNull();
  expect(userRow().auth_version).toBe(2);
  const attempt = await login(attacker.authVerifier);
  expect(attempt.status).toBe(401);
  expect(await attempt.json()).toMatchObject({ code: "invalid_credentials" });
}

beforeEach(() => {
  db = migratedDb();
  env = {
    ENVIRONMENT: "development",
    PUBLIC_ORIGIN: ORIGIN,
    ROOT_DOMAIN: "product.test",
    FROM_EMAIL: "Pawl <no-reply@product.test>",
    RESEND_API_KEY: "test",
    DB: db.DB,
    SIGNIN_RATE_LIMIT: { limit: async () => ({ success: true }) },
    SIGNIN_TRY_LIMIT: { limit: async () => ({ success: true }) },
    SIGNIN_FAILURE_LIMIT: { limit: async () => ({ success: true }) },
    ASSETS: { fetch: async () => new Response("asset") },
  } as unknown as Env;
  mail = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: unknown, init?: RequestInit) => {
      mail.push(JSON.parse(String(init?.body)));
      return new Response("{}", { status: 200 });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("an address that someone registered before its owner proved it", () => {
  beforeEach(async () => {
    await register("mallory", attacker);
  });

  it("loses the registered password, passkeys, tokens and name when its owner signs in by code", async () => {
    const { id } = userRow();
    const planted = await plant(id);
    expect(count("passwords", id)).toBe(1);

    const code = await issueOtp(env, VICTIM);
    const response = await post("/api/auth/otp/verify", {
      email: VICTIM,
      code,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      authenticated: true,
      needsSetup: true,
    });
    await handedOver(id);
    expect(
      db.sqlite
        .prepare("SELECT revoked_at FROM sessions WHERE id = ?")
        .get(planted.session.sessionId),
    ).not.toEqual({ revoked_at: null });
  });

  it("gives its owner a session that works after the purge", async () => {
    const code = await issueOtp(env, VICTIM);
    const response = await post("/api/auth/otp/verify", {
      email: VICTIM,
      code,
    });
    const line = response.headers
      .getSetCookie()
      .find((entry) => entry.startsWith(`${SESSION_COOKIE}=`))!;

    const session = await app.request(
      new Request(`${ORIGIN}/api/session`, {
        headers: { cookie: line.split(";")[0]! },
      }),
      undefined,
      env,
      ctx,
    );
    expect(await session.json()).toMatchObject({
      authenticated: true,
      user: { email: VICTIM },
    });
  });

  it("loses them the same way when its owner links Google", async () => {
    const { id } = userRow();
    const planted = await plant(id);
    const token = "g".repeat(43);
    await putEphemeral(
      env,
      `oauthlink:${await hashToken(token)}`,
      { provider: "google", subject: "google-sub", userId: id },
      900,
    );

    const response = await post("/api/oauth/link", { token });

    expect(response.status).toBe(200);
    await handedOver(id);
    expect(
      db.sqlite
        .prepare(
          "SELECT provider FROM identities WHERE user_id = ? AND provider = 'google'",
        )
        .get(id),
    ).toEqual({ provider: "google" });
    expect(
      db.sqlite
        .prepare("SELECT revoked_at FROM sessions WHERE id = ?")
        .get(planted.session.sessionId),
    ).not.toEqual({ revoked_at: null });
  });

  it("keeps the registered name and replaces only the password when the same address registers again", async () => {
    const { id } = userRow();
    await register("someone_else", owner);

    expect(userRow().username).toBe("mallory");
    expect(count("passwords", id)).toBe(1);
    expect(
      db.sqlite
        .prepare(
          "SELECT kdf_salt, verifier_hash FROM passwords WHERE user_id = ?",
        )
        .get(id),
    ).toEqual({
      kdf_salt: owner.salt,
      verifier_hash: await hashAuthVerifier(owner.authVerifier),
    });
  });

  it("asks its owner for a name again when the owner registered over the attacker's and followed the link in that browser", async () => {
    const { id } = userRow();
    const owned = await register("ana", owner);
    expect(userRow().username).toBe("mallory");

    const verified = await post(
      "/api/verify-email",
      { token: owned.token },
      owned.cookie,
    );

    expect(await verified.json()).toEqual({ ok: true, keptPassword: true });
    expect(userRow().username).toBeNull();
    expect(userRow().auth_version).toBe(1);
    expect(count("passwords", id)).toBe(1);
    const signedIn = await login(owner.authVerifier);
    expect(signedIn.status).toBe(200);
    expect(await signedIn.json()).toMatchObject({
      authenticated: true,
      user: { email: VICTIM, username: null },
    });
  });
});

describe("an address registered by its owner", () => {
  it("keeps its password when the owner follows the link in the browser that registered", async () => {
    const { cookie, token } = await register("ana", owner);

    const verified = await post("/api/verify-email", { token }, cookie);

    expect(verified.status).toBe(200);
    expect(await verified.json()).toEqual({ ok: true, keptPassword: true });
    expect(userRow().username).toBe("ana");
    expect(userRow().auth_version).toBe(1);
    const signedIn = await login(owner.authVerifier);
    expect(signedIn.status).toBe(200);
  });

  it("clears the registration cookie once the link is followed", async () => {
    const { cookie, token } = await register("ana", owner);

    const verified = await post("/api/verify-email", { token }, cookie);

    expect(registerLine(verified)).toMatch(
      /^__Host-register=; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=0$/u,
    );
  });

  it("drops the registered password when the link is followed without that cookie", async () => {
    const { token } = await register("ana", owner);
    const { id } = userRow();
    const planted = await plant(id);

    const verified = await post("/api/verify-email", { token });

    expect(verified.status).toBe(200);
    expect(await verified.json()).toEqual({ ok: true, keptPassword: false });
    expect(registerLine(verified)).toMatch(/Max-Age=0$/u);
    expect(userRow().auth_version).toBe(2);
    expect(userRow().username).toBeNull();
    expect(count("passwords", id)).toBe(0);
    expect(passwordIdentities(id)).toBe(0);
    expect(count("passkeys", id)).toBe(0);
    expect(count("verification_tokens", id)).toBe(0);
    expect(
      db.sqlite
        .prepare("SELECT revoked_at FROM sessions WHERE id = ?")
        .get(planted.session.sessionId),
    ).not.toEqual({ revoked_at: null });
    const attempt = await login(owner.authVerifier);
    expect(attempt.status).toBe(401);
    expect(await attempt.json()).toMatchObject({ code: "invalid_credentials" });
    expect((await post("/api/verify-email", { token })).status).toBe(400);
  });

  it("treats the cookie of another registration as no cookie", async () => {
    const first = await register("ana", owner);
    const second = await register("mallory", attacker);

    const verified = await post(
      "/api/verify-email",
      { token: second.token },
      first.cookie,
    );

    expect(await verified.json()).toEqual({ ok: true, keptPassword: false });
    expect((await login(attacker.authVerifier)).status).toBe(401);
    expect((await login(owner.authVerifier)).status).toBe(401);
  });

  it("takes a registration over from the earlier browser when another browser registers the address again", async () => {
    const earlier = await register("ana", owner);
    const later = await register("mallory", attacker);

    const verified = await post(
      "/api/verify-email",
      { token: later.token },
      later.cookie,
    );

    expect(await verified.json()).toEqual({ ok: true, keptPassword: true });
    expect(earlier.cookie).not.toBe(later.cookie);
  });

  it("gives the cookie exactly the agreed attributes, a lifetime of the link's, and keeps only its hash", async () => {
    const { line, cookie } = await register("ana", owner);
    const value = cookie.split("=")[1]!;

    expect(line).toMatch(
      /^__Host-register=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=1800$/u,
    );
    expect(Buffer.from(value, "base64url")).toHaveLength(32);
    const stored = db.sqlite
      .prepare("SELECT key, value FROM ephemeral WHERE key LIKE 'register:%'")
      .all();
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).toContain(await hashToken(value));
    expect(JSON.stringify(stored)).not.toContain(value);
  });

  it("greets a repeated registration with the name it kept, and does not refuse a name it will not store", async () => {
    seedUser(db, {
      id: "u9",
      email: "other@product.test",
      username: "taken_one",
    });
    await register("mallory", attacker);
    mail.length = 0;

    const again = await register("taken_one", owner);

    expect(mail[0]!.html).toContain("Hi mallory");
    expect(mail[0]!.html).not.toContain("taken_one");
    expect(again.token).toBeTruthy();
    expect(userRow().username).toBe("mallory");
  });

  it("keeps the password of an account that was verified before, through a code or a link", async () => {
    seedUser(db, { id: "u1", email: VICTIM, username: "ana" });
    db.sqlite
      .prepare(
        "INSERT INTO passwords (user_id, kdf_salt, verifier_hash) VALUES ('u1', ?, ?)",
      )
      .run(owner.salt, await hashAuthVerifier(owner.authVerifier));
    const token = "h".repeat(43);
    await putEphemeral(
      env,
      `oauthlink:${await hashToken(token)}`,
      { provider: "github", subject: "gh-sub", userId: "u1" },
      900,
    );

    const code = await issueOtp(env, VICTIM);
    expect(
      (await post("/api/auth/otp/verify", { email: VICTIM, code })).status,
    ).toBe(200);
    expect((await post("/api/oauth/link", { token })).status).toBe(200);

    expect(count("passwords", "u1")).toBe(1);
    expect(userRow().username).toBe("ana");
    expect(userRow().auth_version).toBe(1);
  });
});
