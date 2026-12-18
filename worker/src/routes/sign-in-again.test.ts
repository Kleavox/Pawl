import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import app from "../app";
import type { Env } from "../env";
import { SESSION_COOKIE } from "../lib/config";
import { hashAuthVerifier } from "../lib/crypto";
import { issueOtp } from "../lib/otp";
import { createSession, deleteSessionById } from "../lib/session";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";

const ORIGIN = "https://pawl.product.test";
const EMAIL = "ana@product.test";
const VERIFIER = "v".repeat(43);
const START = Date.parse("2026-12-07T00:00:00.000Z");
const MINUTE = 60 * 1000;

type SignIn = (cookie?: string) => Promise<Response>;

let db: TestDb;
let env: Env;

async function request(path: string, init: RequestInit = {}, cookie?: string) {
  return app.request(
    new Request(`${ORIGIN}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        "cf-connecting-ip": "203.0.113.9",
        ...(cookie ? { cookie } : {}),
      },
    }),
    undefined,
    env,
    {
      waitUntil: () => undefined,
      passThroughOnException: () => undefined,
    } as unknown as ExecutionContext,
  );
}

const password: SignIn = (cookie) =>
  request(
    "/api/login",
    {
      method: "POST",
      body: JSON.stringify({ email: EMAIL, authVerifier: VERIFIER }),
    },
    cookie,
  );

const code: SignIn = async (cookie) =>
  request(
    "/api/auth/otp/verify",
    {
      method: "POST",
      body: JSON.stringify({ email: EMAIL, code: await issueOtp(env, EMAIL) }),
    },
    cookie,
  );

function viaProvider(provider: "google" | "github"): SignIn {
  return async (cookie) => {
    const begun = await request(`/api/oauth/${provider}`);
    const state = new URL(begun.headers.get("location")!).searchParams.get(
      "state",
    )!;
    return request(
      `/api/oauth/callback/${provider}?state=${state}&code=granted`,
      {},
      [`__Secure-oauth=${state}`, cookie].filter(Boolean).join("; "),
    );
  };
}

async function holding(userId: string, how?: "code" | "password") {
  const row = db.sqlite
    .prepare("SELECT email, username, role FROM users WHERE id = ?")
    .get(userId) as { email: string; username: string; role: "USER" };
  const { token, session } = await createSession(
    env,
    { id: userId, ...row },
    1,
    undefined,
    how,
  );
  return {
    cookie: `${SESSION_COOKIE}=${token}`,
    sessionId: session.sessionId,
  };
}

function sessionLine(response: Response): string | undefined {
  return response.headers
    .getSetCookie()
    .find((line) => line.startsWith(`${SESSION_COOKIE}=`));
}

function rows() {
  return db.sqlite
    .prepare(
      `SELECT id, user_id, created_at, authenticated_at, confirmed_at, confirmed_by,
              revoked_at
       FROM sessions ORDER BY rowid`,
    )
    .all() as Array<{
    id: string;
    user_id: string;
    created_at: string;
    authenticated_at: string;
    confirmed_at: string | null;
    confirmed_by: string | null;
    revoked_at: string | null;
  }>;
}

beforeEach(async () => {
  vi.useFakeTimers({ now: START, toFake: ["Date"] });
  db = migratedDb();
  seedUser(db, { id: "u1", email: EMAIL, username: "ana" });
  seedUser(db, { id: "u2", email: "bo@product.test", username: "bo" });
  db.sqlite
    .prepare(
      "INSERT INTO passwords (user_id, kdf_salt, verifier_hash) VALUES ('u1', 'salt', ?)",
    )
    .run(await hashAuthVerifier(VERIFIER));
  db.sqlite
    .prepare(
      `INSERT INTO identities (id, user_id, provider, provider_subject)
       VALUES ('i1', 'u1', 'google', 'google-sub'),
              ('i2', 'u1', 'github', '7')`,
    )
    .run();
  env = {
    ENVIRONMENT: "development",
    PUBLIC_ORIGIN: ORIGIN,
    ROOT_DOMAIN: "product.test",
    FROM_EMAIL: "Pawl <no-reply@product.test>",
    RESEND_API_KEY: "test",
    GOOGLE_CLIENT_ID: "google-id",
    GOOGLE_CLIENT_SECRET: "google-secret",
    GITHUB_CLIENT_ID: "github-id",
    GITHUB_CLIENT_SECRET: "github-secret",
    DB: db.DB,
    SIGNIN_RATE_LIMIT: { limit: async () => ({ success: true }) },
    SIGNIN_TRY_LIMIT: { limit: async () => ({ success: true }) },
    SIGNIN_FAILURE_LIMIT: { limit: async () => ({ success: true }) },
    ASSETS: { fetch: async () => new Response("asset") },
  } as unknown as Env;
  const answers: Record<string, unknown> = {
    "https://oauth2.googleapis.com/token": { access_token: "token" },
    "https://openidconnect.googleapis.com/v1/userinfo": {
      sub: "google-sub",
      email: EMAIL,
      email_verified: true,
      name: "Ana",
    },
    "https://github.com/login/oauth/access_token": { access_token: "token" },
    "https://api.github.com/user": { id: 7, login: "ana", email: EMAIL },
    "https://api.github.com/user/emails": [
      { email: EMAIL, primary: true, verified: true },
    ],
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: unknown) =>
      url === "https://api.resend.com/emails"
        ? new Response("{}", { status: 200 })
        : Response.json(answers[String(url)] ?? {}, {
            status: String(url) in answers ? 200 : 404,
          }),
    ),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each<[string, "password" | "code" | "google" | "github", SignIn]>([
  ["password", "password", password],
  ["email code", "code", code],
  ["Google", "google", viaProvider("google")],
  ["GitHub", "github", viaProvider("github")],
])("signing in with %s while holding a session", (_name, method, signIn) => {
  it("keeps that session, moves when it last proved who it is and sets no cookie", async () => {
    const held = await holding("u1");
    vi.setSystemTime(START + 5 * MINUTE);

    const response = await signIn(held.cookie);

    expect(response.status).toBeLessThan(400);
    expect(sessionLine(response)).toBeUndefined();
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toMatchObject({
      id: held.sessionId,
      created_at: new Date(START).toISOString(),
      authenticated_at: new Date(START + 5 * MINUTE).toISOString(),
    });
  });

  it("confirms the session only when the way in is a passkey or an email code", async () => {
    const held = await holding("u1", "password");
    vi.setSystemTime(START + MINUTE);

    await signIn(held.cookie);

    expect(rows()[0]).toMatchObject(
      method === "code"
        ? {
            confirmed_at: new Date(START + MINUTE).toISOString(),
            confirmed_by: "code",
          }
        : {
            confirmed_at: new Date(START).toISOString(),
            confirmed_by: "password",
          },
    );
  });

  it("still writes the sign-in down, with the time of last login", async () => {
    const held = await holding("u1");

    await signIn(held.cookie);

    const events = db.sqlite
      .prepare(
        "SELECT event_type FROM auth_events WHERE user_id = 'u1' ORDER BY rowid",
      )
      .all() as Array<{ event_type: string }>;
    expect(events).toHaveLength(1);
    expect(
      db.sqlite
        .prepare("SELECT last_login_at FROM users WHERE id = 'u1'")
        .get(),
    ).not.toEqual({ last_login_at: null });
  });

  it("ends the session of the other person the browser held and makes one of its own", async () => {
    const theirs = await holding("u2");
    vi.setSystemTime(START + MINUTE);

    const response = await signIn(theirs.cookie);

    expect(response.status).toBeLessThan(400);
    expect(sessionLine(response)).toMatch(/^__Host-/u);
    const all = rows();
    expect(all).toHaveLength(2);
    expect(all[0]).toMatchObject({
      id: theirs.sessionId,
      user_id: "u2",
      authenticated_at: new Date(START).toISOString(),
      revoked_at: new Date(START + MINUTE).toISOString(),
    });
    expect(all[1]).toMatchObject({
      user_id: "u1",
      created_at: new Date(START + MINUTE).toISOString(),
      revoked_at: null,
    });
  });

  it("makes a session when the one the browser holds has ended", async () => {
    const ended = await holding("u1");
    await deleteSessionById(env, "u1", ended.sessionId);

    const response = await signIn(ended.cookie);

    expect(sessionLine(response)).toMatch(/^__Host-/u);
    expect(rows()).toHaveLength(2);
    expect(rows()[0]?.authenticated_at).toBe(new Date(START).toISOString());
  });

  it("makes a session for a browser with none", async () => {
    const response = await signIn();
    expect(sessionLine(response)).toMatch(/^__Host-/u);
    expect(rows()).toHaveLength(1);
  });
});
