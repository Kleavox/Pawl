import type { Identity } from "@pawl/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import app from "../app";
import type { Env } from "../env";
import { SESSION_COOKIE } from "../lib/config";
import { hashAuthVerifier, hashToken } from "../lib/crypto";
import { finishOAuth } from "../lib/oauth";
import { issueOtp, verifyOtp } from "../lib/otp";
import { createSession } from "../lib/session";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";

vi.mock("../lib/oauth", async (actual) => ({
  ...(await actual<typeof import("../lib/oauth")>()),
  finishOAuth: vi.fn(),
}));

const ORIGIN = "https://pawl.product.test";
const VERIFIER = "v".repeat(43);
const CREDENTIAL = { salt: "s".repeat(16), authVerifier: VERIFIER };
const START = Date.parse("2026-12-06T00:00:00.000Z");
const MINUTE = 60 * 1000;

const OWNER = {
  id: "owner-1",
  email: "owner@product.test",
  username: "owner",
  role: "ADMIN" as const,
};
const OTHER = {
  id: "visitor-1",
  email: "visitor@product.test",
  username: "visitor",
  role: "USER" as const,
};

const CLIENT = {
  name: "Notes",
  redirectUris: ["https://notes.example.test/callback"],
};

let db: TestDb;
let env: Env;
let mail: Array<{ to: string; html: string }>;

const ctx = {
  waitUntil: () => undefined,
  passThroughOnException: () => undefined,
} as unknown as ExecutionContext;

function send(
  method: string,
  path: string,
  cookie: string | null,
  body: unknown = {},
) {
  return app.request(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
    undefined,
    env,
    ctx,
  );
}

async function signedIn(identity: Identity = OWNER) {
  const { token, session } = await createSession(env, identity, 1);
  return {
    cookie: `__Host-session=${token}`,
    sessionId: session.sessionId,
  };
}

function lastCode(): string {
  const html = mail.at(-1)?.html ?? "";
  const code = />(\d{6})</u.exec(html)?.[1];
  if (!code) throw new Error("no code was mailed");
  return code;
}

async function confirmWith(cookie: string): Promise<void> {
  expect((await send("POST", "/api/confirm/otp/start", cookie)).status).toBe(
    200,
  );
  const verified = await send("POST", "/api/confirm/otp/verify", cookie, {
    code: lastCode(),
  });
  expect(verified.status).toBe(200);
}

function confirmedAt(sessionId: string): string | null {
  return (
    db.sqlite
      .prepare("SELECT confirmed_at FROM sessions WHERE id = ?")
      .get(sessionId) as { confirmed_at: string | null }
  ).confirmed_at;
}

function confirmedBy(sessionId: string): string | null {
  return (
    db.sqlite
      .prepare("SELECT confirmed_by FROM sessions WHERE id = ?")
      .get(sessionId) as { confirmed_by: string | null }
  ).confirmed_by;
}

function at(ms: number): void {
  vi.setSystemTime(START + ms);
}

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ["Date"] });
  db = migratedDb();
  seedUser(db, {
    id: OWNER.id,
    email: OWNER.email,
    username: OWNER.username,
    role: "ADMIN",
  });
  seedUser(db, { id: OTHER.id, email: OTHER.email, username: OTHER.username });
  env = {
    ENVIRONMENT: "development",
    PUBLIC_ORIGIN: ORIGIN,
    ROOT_DOMAIN: "product.test",
    FROM_EMAIL: "Pawl <no-reply@product.test>",
    RESEND_API_KEY: "test",
    DB: db.DB,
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
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("the safety catch refuses a session that has not confirmed", () => {
  const guarded: Array<
    [label: string, method: string, path: string, body?: unknown]
  > = [
    [
      "delete the account",
      "DELETE",
      "/api/account",
      { confirmEmail: OWNER.email, confirmUsername: OWNER.username },
    ],
    [
      "set a password",
      "POST",
      "/api/account/password",
      { credential: CREDENTIAL },
    ],
    ["sign out everywhere", "POST", "/api/sessions/revoke-all"],
    [
      "sign out everywhere else",
      "POST",
      "/api/sessions/revoke-all",
      { keepCurrent: true },
    ],
    ["register an app", "POST", "/api/registry/clients", CLIENT],
    ["change an app", "PATCH", "/api/registry/clients/abc", { name: "New" }],
    ["remove an app", "DELETE", "/api/registry/clients/abc"],
  ];

  it.each(guarded)("will not %s", async (_label, method, path, body) => {
    const { cookie } = await signedIn();
    const response = await send(method, path, cookie, body ?? {});
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "confirmation_required",
    });
  });

  it.each(guarded)(
    "asks a signed-out caller to sign in, to %s",
    async (_label, method, path, body) => {
      const response = await send(method, path, null, body ?? {});
      expect(response.status).toBe(401);
    },
  );

  it("leaves a visitor's registry request to the owner check, not the catch", async () => {
    const { cookie } = await signedIn(OTHER);
    const response = await send(
      "POST",
      "/api/registry/clients",
      cookie,
      CLIENT,
    );
    expect(response.status).toBe(403);
  });
});

describe("confirming with an email code", () => {
  it("answers 401 without a session", async () => {
    expect((await send("POST", "/api/confirm/otp/start", null)).status).toBe(
      401,
    );
    expect(
      (await send("POST", "/api/confirm/otp/verify", null, { code: "123456" }))
        .status,
    ).toBe(401);
    expect(mail).toHaveLength(0);
  });

  it("mails the code only to the session's own address, whatever the body says", async () => {
    const { cookie } = await signedIn();
    const response = await send("POST", "/api/confirm/otp/start", cookie, {
      email: "someone-else@product.test",
    });
    expect(response.status).toBe(200);
    expect(mail).toHaveLength(1);
    expect(mail[0]!.to).toBe(OWNER.email);
  });

  it("lets a guarded request through once the code is right, and records it on the session", async () => {
    const { cookie, sessionId } = await signedIn();
    expect(confirmedAt(sessionId)).toBeNull();
    await confirmWith(cookie);
    expect(confirmedAt(sessionId)).toBe(new Date(START).toISOString());
    expect(confirmedBy(sessionId)).toBe("code");

    const response = await send(
      "POST",
      "/api/registry/clients",
      cookie,
      CLIENT,
    );
    expect(response.status).toBe(201);
  });

  it("holds for five minutes and asks again a millisecond later", async () => {
    const { cookie } = await signedIn();
    await confirmWith(cookie);

    at(5 * MINUTE);
    expect(
      (await send("POST", "/api/registry/clients", cookie, CLIENT)).status,
    ).toBe(201);

    at(5 * MINUTE + 1);
    const response = await send(
      "POST",
      "/api/registry/clients",
      cookie,
      CLIENT,
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "confirmation_required",
    });
  });

  it("does not unlock another session of the same person", async () => {
    const here = await signedIn();
    const elsewhere = await signedIn();
    await confirmWith(here.cookie);

    expect(
      (await send("POST", "/api/registry/clients", here.cookie, CLIENT)).status,
    ).toBe(201);
    const refused = await send(
      "POST",
      "/api/registry/clients",
      elsewhere.cookie,
      CLIENT,
    );
    expect(refused.status).toBe(409);
    expect(confirmedAt(elsewhere.sessionId)).toBeNull();
  });

  it("never takes a session id from the request", async () => {
    const here = await signedIn();
    const elsewhere = await signedIn();
    await send("POST", "/api/confirm/otp/start", here.cookie);
    const response = await send(
      "POST",
      "/api/confirm/otp/verify",
      here.cookie,
      {
        code: lastCode(),
        sessionId: elsewhere.sessionId,
      },
    );
    expect(response.status).toBe(400);
    expect(confirmedAt(elsewhere.sessionId)).toBeNull();
    expect(confirmedAt(here.sessionId)).toBeNull();
  });

  it("refuses a wrong code and says how many tries are left", async () => {
    const { cookie, sessionId } = await signedIn();
    await send("POST", "/api/confirm/otp/start", cookie);
    const wrong = lastCode() === "000000" ? "000001" : "000000";
    const response = await send("POST", "/api/confirm/otp/verify", cookie, {
      code: wrong,
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      code: "invalid_code",
      attemptsLeft: 2,
      attemptsAllowed: 3,
    });
    expect(confirmedAt(sessionId)).toBeNull();
  });

  it("answers an expired code when none was asked for", async () => {
    const { cookie } = await signedIn();
    const response = await send("POST", "/api/confirm/otp/verify", cookie, {
      code: "123456",
    });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "code_expired" });
  });

  it("rests the address after three wrong codes, as sign-in does, and refuses a new code meanwhile", async () => {
    const { cookie, sessionId } = await signedIn();
    await send("POST", "/api/confirm/otp/start", cookie);
    const right = lastCode();
    const wrong = right === "000000" ? "000001" : "000000";
    const answers: number[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await send("POST", "/api/confirm/otp/verify", cookie, {
        code: wrong,
      });
      answers.push(response.status);
      if (attempt === 2) {
        expect(await response.json()).toMatchObject({
          code: "code_rested",
          retryAfter: expect.any(Number),
        });
      }
    }
    expect(answers).toEqual([401, 401, 429]);
    const rested = await send("POST", "/api/confirm/otp/verify", cookie, {
      code: right,
    });
    expect(rested.status).toBe(429);
    expect(confirmedAt(sessionId)).toBeNull();

    const mailed = mail.length;
    const again = await send("POST", "/api/confirm/otp/start", cookie);
    expect(again.status).toBe(429);
    expect(await again.json()).toMatchObject({ code: "code_rested" });
    expect(mail).toHaveLength(mailed);
    expect(confirmedAt(sessionId)).toBeNull();
  });

  it("works again fifteen minutes after the first wrong code", async () => {
    const { cookie, sessionId } = await signedIn();
    await send("POST", "/api/confirm/otp/start", cookie);
    const wrong = lastCode() === "000000" ? "000001" : "000000";
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await send("POST", "/api/confirm/otp/verify", cookie, { code: wrong });
    }
    vi.setSystemTime(START + 15 * MINUTE);
    await send("POST", "/api/confirm/otp/start", cookie);
    const verified = await send("POST", "/api/confirm/otp/verify", cookie, {
      code: lastCode(),
    });
    expect(verified.status).toBe(200);
    expect(confirmedAt(sessionId)).not.toBeNull();
  });

  it("shares sign-in's budget for codes mailed to one address", async () => {
    const { cookie } = await signedIn();
    for (let sent = 0; sent < 5; sent += 1) {
      expect(
        (await send("POST", "/api/confirm/otp/start", cookie)).status,
      ).toBe(200);
    }
    expect((await send("POST", "/api/confirm/otp/start", cookie)).status).toBe(
      429,
    );
  });

  it("keeps a sign-in code and a confirmation code apart", async () => {
    const { cookie, sessionId } = await signedIn();
    const signInCode = await issueOtp(env, OWNER.email);
    const response = await send("POST", "/api/confirm/otp/verify", cookie, {
      code: signInCode,
    });
    expect(response.status).toBe(401);
    expect(confirmedAt(sessionId)).toBeNull();

    await send("POST", "/api/confirm/otp/start", cookie);
    const confirmCode = lastCode();
    expect((await verifyOtp(env, OWNER.email, confirmCode)).status).toBe(
      "wrong",
    );
    expect((await verifyOtp(env, OWNER.email, signInCode)).status).toBe("ok");
  });
});

function sessionCookieOf(response: Response): string {
  const line = response.headers
    .getSetCookie()
    .find((entry) => entry.startsWith(`${SESSION_COOKIE}=`));
  if (!line) throw new Error("no session cookie");
  return line.split(";")[0]!;
}

function passwordRows(userId: string): number {
  return (
    db.sqlite
      .prepare("SELECT COUNT(*) AS n FROM passwords WHERE user_id = ?")
      .get(userId) as { n: number }
  ).n;
}

describe("a sign-in that has just happened is already a confirmation", () => {
  async function codeSignIn(email: string): Promise<string> {
    const code = await issueOtp(env, email);
    const response = await send("POST", "/api/auth/otp/verify", null, {
      email,
      code,
    });
    expect(response.status).toBe(200);
    return sessionCookieOf(response);
  }

  it("lets a person who signed in with a code sign out everywhere without a second code", async () => {
    const cookie = await codeSignIn(OTHER.email);
    const response = await send("POST", "/api/sessions/revoke-all", cookie);
    expect(response.status).toBe(200);
    expect(mail).toHaveLength(0);
  });

  it("asks again five minutes and a millisecond after the sign-in", async () => {
    const cookie = await codeSignIn(OWNER.email);
    at(5 * MINUTE);
    expect(
      (await send("POST", "/api/registry/clients", cookie, CLIENT)).status,
    ).toBe(201);
    at(5 * MINUTE + 1);
    const response = await send(
      "POST",
      "/api/registry/clients",
      cookie,
      CLIENT,
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "confirmation_required",
    });
  });

  it("does not count a sign-in with a password, and takes it once a code confirms", async () => {
    db.sqlite
      .prepare(
        `INSERT INTO passwords (user_id, kdf_salt, verifier_hash)
         VALUES (?, 'salt', ?)`,
      )
      .run(OTHER.id, await hashAuthVerifier(VERIFIER));
    const response = await send("POST", "/api/login", null, {
      email: OTHER.email,
      authVerifier: VERIFIER,
    });
    expect(response.status).toBe(200);
    const cookie = sessionCookieOf(response);
    const refused = await send("POST", "/api/sessions/revoke-all", cookie);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      code: "confirmation_required",
      needs: ["passkey", "code"],
    });
    await confirmWith(cookie);
    expect(
      (await send("POST", "/api/sessions/revoke-all", cookie)).status,
    ).toBe(200);
  });

  it.each(["google", "github"] as const)(
    "does not count a sign-in with %s, and takes it once a code confirms",
    async (provider) => {
      db.sqlite
        .prepare(
          `INSERT INTO identities (id, user_id, provider, provider_subject)
           VALUES ('i1', ?, ?, 'g-1')`,
        )
        .run(OTHER.id, provider);
      vi.mocked(finishOAuth).mockResolvedValue({
        profile: {
          provider,
          subject: "g-1",
          email: OTHER.email,
          name: "Visitor",
        },
        returnTo: ORIGIN,
      });
      const response = await app.request(
        new Request(`${ORIGIN}/api/oauth/callback/${provider}`),
        undefined,
        env,
        ctx,
      );
      expect(response.status).toBe(302);
      const cookie = sessionCookieOf(response);
      const refused = await send("POST", "/api/sessions/revoke-all", cookie);
      expect(refused.status).toBe(409);
      expect(await refused.json()).toMatchObject({
        code: "confirmation_required",
        needs: ["passkey", "code"],
      });
      await confirmWith(cookie);
      expect(
        (await send("POST", "/api/sessions/revoke-all", cookie)).status,
      ).toBe(200);
    },
  );

  it("does not make a session that someone else created confirmed", async () => {
    const { cookie } = await signedIn(OTHER);
    expect(
      (await send("POST", "/api/sessions/revoke-all", cookie)).status,
    ).toBe(409);
  });
});

describe("a session remembers how it was confirmed", () => {
  async function sessionIdOf(response: Response): Promise<string> {
    return hashToken(sessionCookieOf(response).split("=")[1]!);
  }

  it("by a code sign-in", async () => {
    const code = await issueOtp(env, OTHER.email);
    const response = await send("POST", "/api/auth/otp/verify", null, {
      email: OTHER.email,
      code,
    });
    expect(confirmedBy(await sessionIdOf(response))).toBe("code");
  });

  it("by a password sign-in", async () => {
    db.sqlite
      .prepare(
        `INSERT INTO passwords (user_id, kdf_salt, verifier_hash)
         VALUES (?, 'salt', ?)`,
      )
      .run(OTHER.id, await hashAuthVerifier(VERIFIER));
    const response = await send("POST", "/api/login", null, {
      email: OTHER.email,
      authVerifier: VERIFIER,
    });
    expect(confirmedBy(await sessionIdOf(response))).toBe("password");
  });

  it.each(["google", "github"] as const)(
    "by a %s sign-in",
    async (provider) => {
      db.sqlite
        .prepare(
          `INSERT INTO identities (id, user_id, provider, provider_subject)
           VALUES ('i1', ?, ?, 'subject-1')`,
        )
        .run(OTHER.id, provider);
      vi.mocked(finishOAuth).mockResolvedValue({
        profile: {
          provider,
          subject: "subject-1",
          email: OTHER.email,
          name: "Visitor",
        },
        returnTo: ORIGIN,
      });
      const response = await app.request(
        new Request(`${ORIGIN}/api/oauth/callback/${provider}`),
        undefined,
        env,
        ctx,
      );
      expect(response.status).toBe(302);
      expect(confirmedBy(await sessionIdOf(response))).toBe(provider);
    },
  );

  it("by nothing when someone else made the session", async () => {
    const { sessionId } = await signedIn(OTHER);
    expect(confirmedBy(sessionId)).toBeNull();
  });

  it("by the latest confirmation, whatever the sign-in was", async () => {
    const code = await issueOtp(env, OTHER.email);
    const response = await send("POST", "/api/auth/otp/verify", null, {
      email: OTHER.email,
      code,
    });
    const sessionId = await sessionIdOf(response);
    db.sqlite
      .prepare("UPDATE sessions SET confirmed_by = 'password' WHERE id = ?")
      .run(sessionId);
    await confirmWith(sessionCookieOf(response));
    expect(confirmedBy(sessionId)).toBe("code");
  });
});

describe("the welcome step's password", () => {
  const FRESH = { id: "fresh-1", email: "fresh@product.test" };

  beforeEach(() => {
    seedUser(db, { id: FRESH.id, email: FRESH.email, username: null });
  });

  it("is refused to a session that has not confirmed, and nothing is stored", async () => {
    const { token, session } = await createSession(
      env,
      { ...FRESH, username: null, role: "USER" },
      1,
    );
    const cookie = `${SESSION_COOKIE}=${token}`;
    const response = await send("POST", "/api/account/setup", cookie, {
      username: "fresh",
      credential: CREDENTIAL,
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "confirmation_required",
    });
    expect(passwordRows(FRESH.id)).toBe(0);
    expect(
      db.sqlite
        .prepare("SELECT username FROM users WHERE id = ?")
        .get(FRESH.id),
    ).toEqual({ username: null });
    expect(session.confirmedAt).toBeNull();
  });

  it.each(["password", "google", "github"] as const)(
    "is refused to a session signed in with %s, and nothing is stored",
    async (method) => {
      const { token } = await createSession(
        env,
        { ...FRESH, username: null, role: "USER" },
        1,
        undefined,
        method,
      );
      const response = await send(
        "POST",
        "/api/account/setup",
        `${SESSION_COOKIE}=${token}`,
        { username: "fresh", credential: CREDENTIAL },
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "confirmation_required",
        needs: ["passkey", "code"],
      });
      expect(passwordRows(FRESH.id)).toBe(0);
    },
  );

  it("still lets an unconfirmed session pick a username without a password", async () => {
    const { token } = await createSession(
      env,
      { ...FRESH, username: null, role: "USER" },
      1,
    );
    const response = await send(
      "POST",
      "/api/account/setup",
      `${SESSION_COOKIE}=${token}`,
      { username: "fresh" },
    );
    expect(response.status).toBe(200);
    expect(passwordRows(FRESH.id)).toBe(0);
  });

  it("goes through right after signing up with a code", async () => {
    const email = "brand-new@product.test";
    const code = await issueOtp(env, email);
    const signedUp = await send("POST", "/api/auth/otp/verify", null, {
      email,
      code,
    });
    expect(await signedUp.clone().json()).toMatchObject({ needsSetup: true });
    const response = await send(
      "POST",
      "/api/account/setup",
      sessionCookieOf(signedUp),
      { username: "brandnew", credential: CREDENTIAL },
    );
    expect(response.status).toBe(200);
    const user = db.sqlite
      .prepare("SELECT id FROM users WHERE email = ?")
      .get(email) as { id: string };
    expect(passwordRows(user.id)).toBe(1);
  });

  it("goes through after a confirmation, and not five minutes later", async () => {
    const { token } = await createSession(
      env,
      { ...FRESH, username: null, role: "USER" },
      1,
    );
    const cookie = `${SESSION_COOKIE}=${token}`;
    await confirmWith(cookie);
    at(5 * MINUTE + 1);
    expect(
      (
        await send("POST", "/api/account/setup", cookie, {
          username: "fresh",
          credential: CREDENTIAL,
        })
      ).status,
    ).toBe(409);
    at(5 * MINUTE);
    const response = await send("POST", "/api/account/setup", cookie, {
      username: "fresh",
      credential: CREDENTIAL,
    });
    expect(response.status).toBe(200);
    expect(passwordRows(FRESH.id)).toBe(1);
  });
});
