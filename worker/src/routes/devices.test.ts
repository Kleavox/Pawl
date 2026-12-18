import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import app from "../app";
import type { Env } from "../env";
import { hashAuthVerifier } from "../lib/crypto";
import { issueOtp } from "../lib/otp";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";

const ORIGIN = "https://pawl.product.test";
const EMAIL = "ana@product.test";
const VERIFIER = "v".repeat(43);
const COOKIE =
  /^__Host-device=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000$/u;

interface Mail {
  to: string;
  subject: string;
  text?: string;
  html?: string;
}

type SignIn = (cookie?: string) => Promise<Response>;

let db: TestDb;
let env: Env;
let mail: Mail[];
let pending: Promise<unknown>[];
let ctx: ExecutionContext;

async function request(path: string, init: RequestInit = {}, cookie?: string) {
  return app.request(
    new Request(`${ORIGIN}${path}`, {
      ...init,
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        "cf-connecting-ip": "203.0.113.9",
        ...(cookie ? { cookie } : {}),
        ...(init.headers as Record<string, string> | undefined),
      },
    }),
    undefined,
    env,
    ctx,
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

function deviceLine(response: Response): string | undefined {
  return response.headers
    .getSetCookie()
    .find((line) => line.startsWith("__Host-device="));
}

async function arrived(): Promise<void> {
  await Promise.all(pending);
}

beforeEach(async () => {
  db = migratedDb();
  seedUser(db, { id: "u1", email: EMAIL, username: "ana" });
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
  mail = [];
  pending = [];
  ctx = {
    waitUntil: (promise: Promise<unknown>) => {
      pending.push(promise);
    },
    passThroughOnException: () => undefined,
  } as unknown as ExecutionContext;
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
    vi.fn(async (url: unknown, init?: RequestInit) => {
      if (url === "https://api.resend.com/emails") {
        mail.push(JSON.parse(String(init?.body)));
        return new Response("{}", { status: 200 });
      }
      return Response.json(answers[String(url)] ?? {}, {
        status: String(url) in answers ? 200 : 404,
      });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each<[string, string, SignIn]>([
  ["password", "Password", password],
  ["email code", "Email code", code],
  ["Google", "Google", viaProvider("google")],
  ["GitHub", "GitHub", viaProvider("github")],
])("signing in with %s", (_name, how, signIn) => {
  it("hands a browser without the cookie one, and says nothing of the first sign-in", async () => {
    const response = await signIn();
    await arrived();

    expect(response.status).toBeLessThan(400);
    expect(deviceLine(response)).toMatch(COOKIE);
    expect(mail).toEqual([]);
  });

  it("writes to the owner when a browser with no cookie signs in again", async () => {
    await signIn();
    await signIn();
    await arrived();

    expect(mail).toHaveLength(1);
    expect(mail[0]).toMatchObject({
      to: EMAIL,
      subject: "New sign-in to your Pawl key",
    });
    expect(mail[0]!.text).toContain(`How: ${how}`);
    expect(mail[0]).not.toHaveProperty("html");
  });

  it("stays quiet and sets nothing when the browser brings its cookie", async () => {
    const first = deviceLine(await signIn())!.split(";")[0]!;
    await signIn();
    mail.length = 0;

    const again = await signIn(first);
    await arrived();

    expect(deviceLine(again)).toBeUndefined();
    expect(mail).toEqual([]);
  });
});

describe("a sign-in that fails", () => {
  it("notes no device", async () => {
    const response = await request("/api/login", {
      method: "POST",
      body: JSON.stringify({ email: EMAIL, authVerifier: "w".repeat(43) }),
    });

    expect(response.status).toBe(401);
    expect(deviceLine(response)).toBeUndefined();
    expect(
      db.sqlite.prepare("SELECT count(*) AS n FROM known_devices").get(),
    ).toEqual({ n: 0 });
  });
});

describe("a provider identity on an account whose email was never verified", () => {
  it.each<["google" | "github"]>([["google"], ["github"]])(
    "does not sign in with %s, and says to use an email code",
    async (provider) => {
      db.sqlite
        .prepare("UPDATE users SET email_verified_at = NULL WHERE id = 'u1'")
        .run();

      const response = await viaProvider(provider)();

      expect(response.status).toBe(302);
      expect(new URL(response.headers.get("location")!).search).toBe(
        "?oauthError=email_unverified",
      );
      expect(
        response.headers
          .getSetCookie()
          .some((line) => line.startsWith("__Host-session=")),
      ).toBe(false);
      expect(
        db.sqlite.prepare("SELECT count(*) AS n FROM sessions").get(),
      ).toEqual({ n: 0 });
      expect(
        db.sqlite.prepare("SELECT count(*) AS n FROM known_devices").get(),
      ).toEqual({ n: 0 });
    },
  );
});
