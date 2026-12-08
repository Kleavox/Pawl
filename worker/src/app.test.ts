import { describe, expect, it, vi } from "vitest";
import app from "./app";
import type { Env } from "./env";
import { hashToken, keyedHash } from "./lib/crypto";
import { expectScriptsHashed } from "./lib/hashed-scripts.testkit";
import { fakeOtpDb } from "./lib/otp-db.testkit";
import { migratedDb, seedClient, seedUser } from "./oidc/db.testkit";
import { issueOtp } from "./lib/otp";
import { confirmSession, createSession } from "./lib/session";

const baseEnv = {
  ENVIRONMENT: "production",
  IP_HASH_SECRET: "test-hash-secret",
  PUBLIC_ORIGIN: "https://pass.product.test",
  ROOT_DOMAIN: "product.test",
  FROM_EMAIL: "Product <no-reply@product.test>",
  ASSETS: {
    fetch: () => Promise.resolve(new Response("asset")),
  },
} as unknown as Env;

const ctx = {
  waitUntil: () => undefined,
  passThroughOnException: () => undefined,
} as unknown as ExecutionContext;

const counted = {
  bind: () => ({
    first: async () => ({ hits: 1 }),
    run: async () => ({ meta: { changes: 0 } }),
  }),
};

function otpDb(fallback: (sql: string) => unknown) {
  const made = fakeOtpDb((sql) =>
    sql.includes("rate_hits") ? counted : fallback(sql),
  );
  return {
    prepare: vi.fn(made.DB.prepare),
    batch: async (statements: Array<{ run: () => Promise<unknown> }>) =>
      Promise.all(statements.map((each) => each.run())),
  };
}

function otpStartInit(email: string): RequestInit {
  return {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://pass.product.test",
    },
    body: JSON.stringify({ email }),
  };
}

function otpVerifyInit(email: string, code: string): RequestInit {
  return {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: "https://pass.product.test",
    },
    body: JSON.stringify({ email, code }),
  };
}

function dbStub(rows: Record<string, unknown>) {
  return otpDb(
    vi.fn((sql: string) => ({
      bind: (..._args: unknown[]) => ({
        first: async () => (/select/i.test(sql) ? rows : null),
        all: async () => ({ results: [] }),
        run: async () => ({
          meta: { changes: /update users/i.test(sql) ? 1 : 0 },
        }),
      }),
    })),
  );
}

describe("Pass HTTP boundary", () => {
  it("names the Worker in health and readiness, as tooling/health asserts", async () => {
    const health = await app.request(
      "https://pass.product.test/health",
      {},
      baseEnv,
    );
    expect(await health.json()).toEqual({ service: "pawl", status: "ok" });

    const unmigrated = migratedDb();
    unmigrated.sqlite.exec("PRAGMA foreign_keys = OFF; DROP TABLE users");
    const ready = await app.request("https://pass.product.test/ready", {}, {
      ...baseEnv,
      DB: unmigrated.DB,
    } as unknown as Env);
    expect(await ready.json()).toEqual({
      service: "pawl",
      status: "migration_required",
    });
  });

  it("is ready once every migration has been applied", async () => {
    const response = await app.request("https://pass.product.test/ready", {}, {
      ...baseEnv,
      DB: migratedDb().DB,
    } as unknown as Env);
    expect(response.status).toBe(200);
  });

  it("is not ready while any table a migration creates is missing", async () => {
    const tables = (
      migratedDb()
        .sqlite.prepare(
          `SELECT name FROM sqlite_master
           WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`,
        )
        .all() as { name: string }[]
    ).map((row) => row.name);
    expect(tables).toContain("oauth_clients");
    expect(tables).toContain("otp_codes");

    for (const table of tables) {
      const db = migratedDb();
      db.sqlite.exec("PRAGMA foreign_keys = OFF");
      db.sqlite.exec(`DROP TABLE ${table}`);
      const response = await app.request(
        "https://pass.product.test/ready",
        {},
        { ...baseEnv, DB: db.DB } as unknown as Env,
      );
      expect(response.status, `ready without ${table}`).toBe(503);
    }
  });

  it("answers the OIDC endpoints itself rather than handing them to the app shell", async () => {
    const response = await app.request(
      "https://pass.product.test/.well-known/openid-configuration",
      {},
      baseEnv,
    );
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.text()).not.toBe("asset");
  });

  it("rejects state-changing requests from another origin", async () => {
    const response = await app.request(
      "https://pass.product.test/api/login",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://attacker.example",
        },
        body: JSON.stringify({
          email: "person@example.com",
          password: "not-important",
        }),
      },
      baseEnv,
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      code: "invalid_origin",
    });
  });

  it("requires JSON for state-changing APIs", async () => {
    const response = await app.request(
      "https://pass.product.test/api/logout",
      {
        method: "POST",
        headers: { origin: "https://pass.product.test" },
      },
      baseEnv,
    );

    expect(response.status).toBe(415);
  });

  it("reports configured OAuth providers without exposing credentials", async () => {
    const response = await app.request(
      "https://pass.product.test/api/oauth/providers",
      {},
      {
        ...baseEnv,
        GOOGLE_CLIENT_ID: "google-id",
        GOOGLE_CLIENT_SECRET: "google-secret",
      },
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      google: true,
      github: false,
    });
  });
});

describe("POST /api/auth/otp/start", () => {
  it("answers a known email and an unknown email byte-identically", async () => {
    const prepare = vi.fn((_sql: string) => ({
      bind: (...args: unknown[]) => ({
        first: async () =>
          args[0] === "known@example.com" ? { id: "user-1" } : null,
      }),
    }));
    const env = {
      ...baseEnv,
      ENVIRONMENT: "development",
      DB: otpDb(prepare),
    } as unknown as Env;

    const knownResponse = await app.request(
      "https://pass.product.test/api/auth/otp/start",
      otpStartInit("known@example.com"),
      env,
    );
    const knownText = await knownResponse.text();

    const unknownResponse = await app.request(
      "https://pass.product.test/api/auth/otp/start",
      otpStartInit("unknown@example.com"),
      env,
    );
    const unknownText = await unknownResponse.text();

    expect(unknownResponse.status).toBe(knownResponse.status);
    expect(unknownText).toBe(knownText);
  });

  it("never looks the account up", async () => {
    const prepare = vi.fn();
    const env = {
      ...baseEnv,
      ENVIRONMENT: "development",
      DB: otpDb(prepare),
    } as unknown as Env;

    const response = await app.request(
      "https://pass.product.test/api/auth/otp/start",
      otpStartInit("someone@example.com"),
      env,
    );

    expect(response.status).toBe(200);
    expect(
      prepare.mock.calls.map(([sql]) => sql),
      "the code is stored under a hash of the email; nothing else may be read",
    ).toEqual([]);
  });

  it("says the code could not be sent instead of reporting success", async () => {
    const prepare = vi.fn();
    const env = {
      ...baseEnv,
      ENVIRONMENT: "development",
      RESEND_API_KEY: "test-key",
      DB: otpDb(prepare),
    } as unknown as Env;
    const posted = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValue(new Response("no", { status: 500 }));

    const response = await app.request(
      "https://pass.product.test/api/auth/otp/start",
      otpStartInit("undeliverable@example.com"),
      env,
    );

    expect(posted).toHaveBeenCalled();
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      code: "email_delivery_failed",
    });
    posted.mockRestore();
  });

  it("tells a rate-limited caller how long to wait instead of dropping the request", async () => {
    const db = migratedDb();
    const email = "rate-limited@example.com";
    const windowSeconds = 900;
    const bucket = Math.floor(Date.now() / (windowSeconds * 1000));
    db.sqlite
      .prepare("INSERT INTO rate_hits (key, hits, expires_at) VALUES (?, 5, ?)")
      .run(
        `rate:otp-email:${await keyedHash(baseEnv, email)}:${bucket}`,
        (bucket + 1) * windowSeconds * 1000,
      );
    const env = {
      ...baseEnv,
      ENVIRONMENT: "development",
      DB: db.DB,
    } as unknown as Env;

    const response = await app.request(
      "https://pass.product.test/api/auth/otp/start",
      otpStartInit(email),
      env,
    );

    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBeTruthy();
    await expect(response.json()).resolves.toMatchObject({
      code: "rate_limited",
    });
  });

  it("answers a failed send the same way for a known and an unknown email, and logs it", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const prepare = vi.fn((_sql: string) => ({
      bind: (...args: unknown[]) => ({
        first: async () =>
          args[0] === "known@example.com" ? { id: "user-1" } : null,
        run: async () => ({ meta: { changes: 1 } }),
      }),
    }));
    const env = {
      ...baseEnv,
      ENVIRONMENT: "production",
      RESEND_API_KEY: undefined,
      DB: otpDb(prepare),
    } as unknown as Env;

    const known = await app.request(
      "https://pass.product.test/api/auth/otp/start",
      otpStartInit("known@example.com"),
      env,
    );
    const knownText = await known.text();
    const unknown = await app.request(
      "https://pass.product.test/api/auth/otp/start",
      otpStartInit("unknown@example.com"),
      env,
    );

    expect(known.status).toBe(503);
    expect(unknown.status).toBe(known.status);
    expect(await unknown.text()).toBe(knownText);
    expect(errorSpy).toHaveBeenCalledWith(
      "[pass otp email]",
      expect.any(Error),
    );

    errorSpy.mockRestore();
  });

  it("rejects an untrusted origin", async () => {
    const response = await app.request(
      "https://pass.product.test/api/auth/otp/start",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://attacker.example",
        },
        body: JSON.stringify({ email: "someone@example.com" }),
      },
      baseEnv,
    );

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({
      code: "invalid_origin",
    });
  });

  it("rejects a non-JSON content type", async () => {
    const response = await app.request(
      "https://pass.product.test/api/auth/otp/start",
      {
        method: "POST",
        headers: { origin: "https://pass.product.test" },
        body: JSON.stringify({ email: "someone@example.com" }),
      },
      baseEnv,
    );

    expect(response.status).toBe(415);
  });
});

describe("POST /api/auth/otp/verify", () => {
  it("rejects a code when none was ever issued, and touches no table", async () => {
    const prepare = vi.fn();
    const response = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      otpVerifyInit("person@example.com", "000000"),
      { ...baseEnv, DB: otpDb(prepare) } as unknown as Env,
    );

    expect(response.status).toBe(401);
    expect(prepare).not.toHaveBeenCalled();
  });

  it("checks the code before it ever looks the account up", async () => {
    const prepare = vi.fn();
    await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      otpVerifyInit("disabled@example.com", "000000"),
      { ...baseEnv, DB: otpDb(prepare) } as unknown as Env,
    );

    expect(prepare).not.toHaveBeenCalled();
  });

  it("refuses a body that is not an email and a six digit code", async () => {
    const response = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      otpVerifyInit("not-an-email", "12"),
      baseEnv,
    );

    expect(response.status).toBe(400);
  });

  it("rejects an untrusted origin", async () => {
    const response = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://attacker.example",
        },
        body: JSON.stringify({ email: "person@example.com", code: "000000" }),
      },
      baseEnv,
    );

    expect(response.status).toBe(403);
  });

  it("rejects an issued but wrong code without looking the account up, and reports a different reason than an expired code", async () => {
    const email = "person@example.com";
    const env = {
      ...baseEnv,
      DB: otpDb(vi.fn()),
    } as unknown as Env;
    const issued = await issueOtp(env, email);
    const wrongCode = issued === "111111" ? "222222" : "111111";

    const response = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      otpVerifyInit(email, wrongCode),
      env,
    );
    const body = await response.json();

    const expiredResponse = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      otpVerifyInit("nobody-ever-issued@example.com", "000000"),
      env,
    );
    const expiredBody = await expiredResponse.json();

    expect(response.status).toBe(401);
    const statements = (
      env.DB as unknown as { prepare: ReturnType<typeof vi.fn> }
    ).prepare.mock.calls.map(([sql]) => String(sql));
    expect(
      statements.filter((sql) => !/otp_codes|otp_failures/u.test(sql)),
      "a wrong code must be refused without a single word about the account",
    ).toEqual([]);
    expect(body).not.toEqual(expiredBody);
    expect(body).toMatchObject({
      code: "invalid_code",
      attemptsLeft: 2,
      attemptsAllowed: 3,
      restSeconds: 900,
    });
    expect(expiredBody).not.toHaveProperty("attemptsLeft");
  });

  it("answers an email with an account and one without byte-identically on a wrong code", async () => {
    const prepare = vi.fn((_sql: string) => ({
      bind: (...args: unknown[]) => ({
        first: async () =>
          args[0] === "known@example.com" ? { id: "user-1" } : null,
      }),
    }));
    const env = {
      ...baseEnv,
      DB: otpDb(prepare),
    } as unknown as Env;

    const knownIssued = await issueOtp(env, "known@example.com");
    const knownWrong = knownIssued === "111111" ? "222222" : "111111";
    const unknownIssued = await issueOtp(env, "unknown@example.com");
    const unknownWrong = unknownIssued === "111111" ? "222222" : "111111";

    const knownResponse = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      otpVerifyInit("known@example.com", knownWrong),
      env,
    );
    const knownText = await knownResponse.text();

    const unknownResponse = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      otpVerifyInit("unknown@example.com", unknownWrong),
      env,
    );
    const unknownText = await unknownResponse.text();

    expect(unknownResponse.status).toBe(knownResponse.status);
    expect(unknownText).toBe(knownText);
  });

  it("counts down the attempts left in the body, then rests the address and says for how long", async () => {
    const email = "counting@example.com";
    const env = {
      ...baseEnv,
      DB: otpDb(vi.fn()),
    } as unknown as Env;
    const issued = await issueOtp(env, email);
    const wrongCode = issued === "111111" ? "222222" : "111111";

    const answers: Array<{ status: number; retry: string | null; body: any }> =
      [];
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await app.request(
        "https://pass.product.test/api/auth/otp/verify",
        otpVerifyInit(email, wrongCode),
        env,
      );
      answers.push({
        status: response.status,
        retry: response.headers.get("Retry-After"),
        body: await response.json(),
      });
    }

    expect(answers.map((answer) => answer.body.attemptsLeft)).toEqual([
      2,
      1,
      undefined,
      undefined,
    ]);
    expect(answers.map((answer) => answer.body.code)).toEqual([
      "invalid_code",
      "invalid_code",
      "code_rested",
      "code_rested",
    ]);
    expect(answers.map((answer) => answer.status)).toEqual([
      401, 401, 429, 429,
    ]);
    expect(answers[2]!.body.retryAfter).toBeGreaterThan(14 * 60);
    expect(answers[2]!.retry).toBe(String(answers[2]!.body.retryAfter));
    expect(answers[3]!.body.retryAfter).toBeLessThanOrEqual(
      answers[2]!.body.retryAfter,
    );
    expect(answers[2]!.body.message).toMatch(/work again in 15 minutes/u);
  });

  it("refuses a new code for an address that rests, with the same retry time, and sends no mail", async () => {
    const email = "resting@example.com";
    const env = {
      ...baseEnv,
      ENVIRONMENT: "development",
      DB: otpDb(vi.fn()),
    } as unknown as Env;
    const issued = await issueOtp(env, email);
    const wrongCode = issued === "111111" ? "222222" : "111111";
    let rested: Response | undefined;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      rested = await app.request(
        "https://pass.product.test/api/auth/otp/verify",
        otpVerifyInit(email, wrongCode),
        env,
      );
    }
    const verifyBody = (await rested!.json()) as { retryAfter: number };

    const started = await app.request(
      "https://pass.product.test/api/auth/otp/start",
      otpStartInit(email),
      env,
    );
    expect(started.status).toBe(429);
    const startBody = (await started.json()) as {
      code: string;
      retryAfter: number;
    };
    expect(startBody.code).toBe("code_rested");
    expect(startBody.retryAfter).toBeLessThanOrEqual(verifyBody.retryAfter);
    expect(startBody.retryAfter).toBeGreaterThan(verifyBody.retryAfter - 3);
    expect(started.headers.get("Retry-After")).toBe(
      String(startBody.retryAfter),
    );

    const other = await app.request(
      "https://pass.product.test/api/auth/otp/start",
      otpStartInit("other@example.com"),
      env,
    );
    expect(other.status).toBe(200);
  });

  it("signs in a known, verified user and reports no setup is needed", async () => {
    const email = "verified@example.com";
    const db = dbStub({
      id: "user-1",
      email,
      username: "someone",
      role: "USER",
      email_verified_at: "2020-01-01T00:00:00.000Z",
      auth_version: 1,
      disabled_at: null,
      identity_id: null,
      password_hash: null,
    });
    const env = { ...baseEnv, DB: db } as unknown as Env;
    const code = await issueOtp(env, email);

    const response = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      otpVerifyInit(email, code),
      env,
      ctx,
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      authenticated: true,
      user: {
        id: "user-1",
        email,
        username: "someone",
        role: "USER",
      },
      needsSetup: false,
    });
    expect(response.headers.get("Set-Cookie")).toContain("__Host-session=");
    expect(
      db.prepare.mock.calls.some((call) =>
        /auth_events/i.test(call[0] as string),
      ),
    ).toBe(true);
    expect(
      db.prepare.mock.calls.some((call) =>
        /email_verified_at\s*=/i.test(call[0] as string),
      ),
    ).toBe(false);
  });

  it("records the sign-in as a login, the way password and OAuth sign-ins both do", async () => {
    const email = "logged@example.com";
    const db = dbStub({
      id: "user-3",
      email,
      username: "someone",
      role: "USER",
      email_verified_at: "2020-01-01T00:00:00.000Z",
      auth_version: 1,
      disabled_at: null,
      identity_id: null,
      password_hash: null,
    });
    const env = { ...baseEnv, DB: db } as unknown as Env;
    const code = await issueOtp(env, email);

    const response = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      otpVerifyInit(email, code),
      env,
      ctx,
    );

    expect(response.status).toBe(200);
    expect(
      db.prepare.mock.calls.some((call) =>
        /last_login_at\s*=/i.test(call[0] as string),
      ),
    ).toBe(true);
  });

  it("keeps the session a code mints on Pawl's own host", async () => {
    const email = "proxied@example.com";
    const db = dbStub({
      id: "user-4",
      email,
      username: "someone",
      role: "USER",
      email_verified_at: "2020-01-01T00:00:00.000Z",
      auth_version: 1,
      disabled_at: null,
      identity_id: null,
      password_hash: null,
    });
    const env = { ...baseEnv, DB: db } as unknown as Env;
    const code = await issueOtp(env, email);

    const response = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      otpVerifyInit(email, code),
      env,
      ctx,
    );

    expect(response.status).toBe(200);
    const lines = response.headers.getSetCookie();
    const session = lines.find((line) => line.startsWith("__Host-session="));
    expect(session).toBeDefined();
    expect(session).not.toContain("Domain=");
    expect(lines.some((line) => line.startsWith("pawl-signed-in="))).toBe(
      false,
    );
  });

  it("drops the session cookie, and only it, when the session is gone", async () => {
    const response = await app.request(
      "https://pass.product.test/api/session",
      { headers: { cookie: "__Host-session=gone" } },
      { ...baseEnv, DB: migratedDb().DB } as unknown as Env,
    );
    expect(await response.json()).toEqual({ authenticated: false });
    const lines = response.headers.getSetCookie();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("__Host-session=");
    expect(lines[0]).toContain("Max-Age=0");
  });

  it("answers a live session without setting any cookie", async () => {
    const db = migratedDb();
    seedUser(db, { id: "user-1", email: "a@product.test", username: "a" });
    const env = {
      ...baseEnv,
      DB: db.DB,
    } as unknown as Env;
    const { token } = await createSession(
      env,
      { id: "user-1", email: "a@product.test", username: "a", role: "USER" },
      1,
    );
    const response = await app.request(
      "https://pass.product.test/api/session",
      { headers: { cookie: `__Host-session=${token}` } },
      env,
    );
    expect(await response.json()).toMatchObject({ authenticated: true });
    expect(response.headers.getSetCookie()).toEqual([]);
  });

  it("refuses a device on its very next request once it is signed out from another", async () => {
    const db = migratedDb();
    seedUser(db, { id: "user-1", email: "a@product.test", username: "a" });
    const env = { ...baseEnv, DB: db.DB } as unknown as Env;
    const identity = {
      id: "user-1",
      email: "a@product.test",
      username: "a",
      role: "USER" as const,
    };
    const laptop = await createSession(env, identity, 1, {
      device: "Chrome on Windows",
      place: "Jakarta, ID",
    });
    const phone = await createSession(env, identity, 1, {
      device: "Safari on iOS",
      place: null,
    });
    const asLaptop = `__Host-session=${laptop.token}`;
    const asPhone = `__Host-session=${phone.token}`;
    const get = (path: string, cookie: string) =>
      app.request(
        `https://pass.product.test${path}`,
        { headers: { cookie } },
        env,
      );

    const listed = (await (await get("/api/sessions", asLaptop)).json()) as {
      sessions: Array<Record<string, unknown>>;
    };
    expect(listed.sessions).toHaveLength(2);
    expect(listed.sessions.find((entry) => entry.current)).toMatchObject({
      id: laptop.session.sessionId,
      device: "Chrome on Windows",
      place: "Jakarta, ID",
    });
    for (const entry of listed.sessions) {
      expect(entry).not.toHaveProperty("ip");
      expect(entry).not.toHaveProperty("userAgent");
    }
    expect(await (await get("/api/session", asPhone)).json()).toMatchObject({
      authenticated: true,
    });

    const signedOut = await app.request(
      `https://pass.product.test/api/sessions/${phone.session.sessionId}`,
      {
        method: "DELETE",
        headers: {
          cookie: asLaptop,
          origin: "https://pass.product.test",
          "content-type": "application/json",
        },
        body: "{}",
      },
      env,
      ctx,
    );
    expect(signedOut.status).toBe(200);

    expect(await (await get("/api/session", asPhone)).json()).toEqual({
      authenticated: false,
    });
    expect(await (await get("/api/session", asLaptop)).json()).toMatchObject({
      authenticated: true,
    });
  });

  it("refuses every device on its very next request after sign out everywhere", async () => {
    const db = migratedDb();
    seedUser(db, { id: "user-1", email: "a@product.test", username: "a" });
    const env = { ...baseEnv, DB: db.DB } as unknown as Env;
    const identity = {
      id: "user-1",
      email: "a@product.test",
      username: "a",
      role: "USER" as const,
    };
    const first = await createSession(env, identity, 1);
    const second = await createSession(env, identity, 1);
    await confirmSession(env, first.session.sessionId, Date.now(), "code");

    const response = await app.request(
      "https://pass.product.test/api/sessions/revoke-all",
      {
        method: "POST",
        headers: {
          cookie: `__Host-session=${first.token}`,
          origin: "https://pass.product.test",
          "content-type": "application/json",
        },
        body: "{}",
      },
      env,
      ctx,
    );
    expect(response.status).toBe(200);

    for (const { token } of [first, second]) {
      const after = await app.request(
        "https://pass.product.test/api/session",
        { headers: { cookie: `__Host-session=${token}` } },
        env,
      );
      expect(await after.json()).toEqual({ authenticated: false });
    }
  });

  it("clears the session at sign-out and sets no other cookie", async () => {
    const response = await app.request(
      "https://pass.product.test/api/logout",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://pass.product.test",
        },
        body: "{}",
      },
      baseEnv,
    );
    const lines = response.headers.getSetCookie();
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^__Host-session=; .*Max-Age=0$/u);
    expect(lines[0]).not.toContain("Domain=");
  });

  it("cannot scope the session cookie at all when the host is not under the root domain", async () => {
    const email = "internal@example.com";
    const db = dbStub({
      id: "user-5",
      email,
      username: "someone",
      role: "USER",
      email_verified_at: "2020-01-01T00:00:00.000Z",
      auth_version: 1,
      disabled_at: null,
      identity_id: null,
      password_hash: null,
    });
    const env = { ...baseEnv, DB: db } as unknown as Env;
    const code = await issueOtp(env, email);

    const response = await app.request(
      "http://localhost:8787/api/auth/otp/verify",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "http://localhost:8787",
        },
        body: JSON.stringify({ email, code }),
      },
      env,
      ctx,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Set-Cookie")).not.toContain("Domain=");
  });

  it("rate limits verification per email, not only per IP", async () => {
    const email = "hammered@example.com";
    const hammered = `email:otp-verify:${await hashToken(email)}`;
    const env = {
      ...baseEnv,
      DB: otpDb(vi.fn()),
      SIGNIN_RATE_LIMIT: {
        limit: async ({ key }: { key: string }) => ({
          success: key !== hammered,
        }),
      },
    } as unknown as Env;

    const response = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      otpVerifyInit(email, "000000"),
      env,
    );

    expect(response.status).toBe(429);
    await expect(response.json()).resolves.toMatchObject({
      code: "rate_limited",
    });
  });

  it("fills email_verified_at for an existing but unverified user, and reports setup is needed", async () => {
    const email = "unverified@example.com";
    const db = dbStub({
      id: "user-2",
      email,
      username: null,
      role: "USER",
      email_verified_at: null,
      auth_version: 1,
      disabled_at: null,
      identity_id: null,
      password_hash: null,
    });
    const env = { ...baseEnv, DB: db } as unknown as Env;
    const code = await issueOtp(env, email);

    const response = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      otpVerifyInit(email, code),
      env,
      ctx,
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({ authenticated: true, needsSetup: true });
    expect(
      db.prepare.mock.calls.some((call) =>
        /update users.*email_verified_at/is.test(call[0] as string),
      ),
    ).toBe(true);
  });
});

describe("the code routes", () => {
  it("answer no origin but the provider's own, and send no CORS headers", async () => {
    const response = await app.request(
      "https://pass.product.test/api/auth/otp/verify",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: "https://product.test",
        },
        body: JSON.stringify({ email: "person@example.com", code: "000000" }),
      },
      { ...baseEnv, DB: otpDb(vi.fn()) } as unknown as Env,
    );
    expect(response.status).toBe(403);
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});

function files(served: Record<string, string>) {
  const asked: string[] = [];
  return {
    asked,
    fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
      const { pathname } = new URL(new Request(input, init).url);
      asked.push(pathname);
      const body = served[pathname];
      return body === undefined
        ? new Response("missing", { status: 404 })
        : new Response(body, { headers: { "content-type": "text/html" } });
    },
  };
}

describe("the app's files", () => {
  it("serves a file as it is", async () => {
    const assets = files({ "/assets/app.js": "script" });
    const response = await app.request(
      "https://pass.product.test/assets/app.js",
      {},
      { ...baseEnv, ASSETS: assets } as unknown as Env,
    );
    expect(await response.text()).toBe("script");
    expect(assets.asked).toEqual(["/assets/app.js"]);
  });

  it("serves a path that has a page of its own as that page", async () => {
    const response = await app.request(
      "https://pass.product.test/verify",
      { headers: { accept: "text/html" } },
      {
        ...baseEnv,
        ASSETS: files({
          "/": "<html>app</html>",
          "/verify": "<html>verify</html>",
        }),
      } as unknown as Env,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe("<html>verify</html>");
  });

  it("serves a section of the key as its own page", async () => {
    const page = '<html data-framing="B" data-section="2">devices</html>';
    const assets = files({ "/": "<html>app</html>", "/key/devices": page });
    const response = await app.request(
      "https://pass.product.test/key/devices",
      { headers: { accept: "text/html" } },
      { ...baseEnv, ASSETS: assets } as unknown as Env,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(page);
  });

  it("answers any other path under /key/ with the 404 page, not the app", async () => {
    const response = await app.request(
      "https://pass.product.test/key/nowhere",
      { headers: { accept: "text/html" } },
      {
        ...baseEnv,
        ASSETS: files({ "/": "<html>app</html>" }),
      } as unknown as Env,
    );
    expect(response.status).toBe(404);
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'none'",
    );
    expect(await response.text()).not.toContain("<html>app</html>");
  });

  it("answers a path with no page, however it is spelled, with the 404 sheet and never the app", async () => {
    const assets = files({ "/": "<html>app</html>" });
    for (const path of ["/settings", "/key", "/account", "/key/nowhere"]) {
      const response = await app.request(
        `https://pass.product.test${path}`,
        { headers: { accept: "text/html" } },
        { ...baseEnv, ASSETS: assets } as unknown as Env,
      );
      expect(response.status, path).toBe(404);
      const body = await response.text();
      expect(body, path).toContain('data-framing="OFF"');
      expect(body, path).toContain(`pass.product.test${path} — no such view`);
      expect(body, path).not.toContain("<html>app</html>");
      await expectScriptsHashed(response, body);
    }
  });

  it("shows the build the Worker was made from in the REV cell of its sheets, as the key does", async () => {
    const rev = (body: string): string | undefined =>
      /data-cell="rev"[\s\S]*?data-value=""[^>]*>([^<]*)</u.exec(body)?.[1];
    const sheet = async (build?: string) =>
      rev(
        await (
          await app.request(
            "https://pass.product.test/nowhere",
            { headers: { accept: "text/html" } },
            {
              ...baseEnv,
              ...(build === undefined ? {} : { BUILD: build }),
              ASSETS: files({ "/": "<html>app</html>" }),
            } as unknown as Env,
          )
        ).text(),
      );
    expect(await sheet("3ff810f")).toBe("A · 3ff810f");
    expect(await sheet()).toBe("A · dev");
    const notes = await app.request(
      "https://pass.product.test/notes/privacy",
      undefined,
      { ...baseEnv, BUILD: "3ff810f" } as unknown as Env,
    );
    expect(rev(await notes.text())).toBe("A · 3ff810f");
  });

  it("escapes the path on the 404 sheet and cuts it at eighty characters", async () => {
    const assets = files({});
    const attack = await app.request(
      "https://pass.product.test/%3Cscript%3Ealert(1)%3C/script%3E",
      { headers: { accept: "text/html" } },
      { ...baseEnv, ASSETS: assets } as unknown as Env,
    );
    const attackBody = await attack.text();
    expect(attackBody).not.toContain("<script>alert(1)");
    const long = await app.request(
      `https://pass.product.test/${"a".repeat(200)}`,
      { headers: { accept: "text/html" } },
      { ...baseEnv, ASSETS: assets } as unknown as Env,
    );
    const longBody = await long.text();
    expect(longBody).toContain(`/${"a".repeat(79)}…`);
    expect(longBody).not.toContain("a".repeat(81));
  });

  it("answers a missing file that is not a page with 404", async () => {
    const response = await app.request(
      "https://pass.product.test/assets/gone.js",
      {},
      {
        ...baseEnv,
        ASSETS: files({ "/": "<html>app</html>" }),
      } as unknown as Env,
    );
    expect(response.status).toBe(404);
  });

  it("carries HSTS and leaves compression to the edge on a page", async () => {
    const response = await app.request(
      "https://pass.product.test/",
      { headers: { accept: "text/html" } },
      {
        ...baseEnv,
        ASSETS: files({ "/": "<!doctype html>" }),
      } as unknown as Env,
    );
    expect(response.headers.get("strict-transport-security")).toBe(
      "max-age=31536000",
    );
    expect(response.headers.get("cache-control") ?? "").not.toContain(
      "no-transform",
    );
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });
});

describe("the headers of every answer", () => {
  const COMMON = {
    "strict-transport-security": "max-age=31536000",
    "x-content-type-options": "nosniff",
    "referrer-policy": "same-origin",
    "x-frame-options": "DENY",
    "x-clacks-overhead": "GNU Terry Pratchett",
    "cross-origin-opener-policy": "same-origin",
  };
  const APP_POLICY =
    "default-src 'self'; script-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com; frame-ancestors 'none'";

  async function signingKey(): Promise<string> {
    const pair = (await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
    return btoa(String.fromCharCode(...new Uint8Array(pkcs8 as ArrayBuffer)));
  }

  function served(extra: Record<string, unknown> = {}): Env {
    return {
      ...baseEnv,
      ASSETS: {
        fetch: async (input: RequestInfo | URL) => {
          const { pathname } = new URL(new Request(input).url);
          return pathname === "/" || pathname === "/key/profile"
            ? new Response("<!doctype html>", {
                headers: {
                  "content-type": "text/html",
                  "content-security-policy": APP_POLICY,
                },
              })
            : new Response("missing", { status: 404 });
        },
      },
      ...extra,
    } as unknown as Env;
  }

  function expectCommon(response: Response, label: string): void {
    for (const [name, value] of Object.entries(COMMON)) {
      expect(response.headers.get(name), `${label} ${name}`).toBe(value);
    }
    expect(
      response.headers.get("cross-origin-resource-policy"),
      `${label} corp`,
    ).toBe("same-origin");
  }

  it("wear the opener and resource policies on the page, a deep link, a 404 and a 500", async () => {
    const html = { headers: { accept: "text/html" } };
    const page = await app.request(
      "https://pass.product.test/",
      html,
      served(),
    );
    const deep = await app.request(
      "https://pass.product.test/key/profile",
      html,
      served(),
    );
    const missing = await app.request(
      "https://pass.product.test/assets/gone.js",
      {},
      served(),
    );
    const broken = await app.request(
      "https://pass.product.test/ready",
      {},
      served({ DB: undefined }),
    );
    expect(page.status).toBe(200);
    expect(deep.status).toBe(200);
    expect(missing.status).toBe(404);
    expect(broken.status).toBe(500);
    for (const [label, response] of Object.entries({
      page,
      deep,
      missing,
      broken,
    })) {
      expectCommon(response, label);
    }
  });

  it("keep the app's policy forbidding every framer and add the nonce to its scripts", async () => {
    const response = await app.request(
      "https://pass.product.test/",
      { headers: { accept: "text/html" } },
      served(),
    );
    const policy = response.headers.get("content-security-policy")!;
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toMatch(
      /script-src 'self' https:\/\/challenges\.cloudflare\.com 'nonce-/u,
    );
  });

  it("wear them on the consent page, whose policy forbids every framer", async () => {
    const key = await signingKey();
    const db = migratedDb();
    seedUser(db, { id: "user-1", email: "a@product.test", username: "a" });
    seedClient(db, {
      id: "docs",
      name: "Docs",
      redirectUris: ["https://docs.product.test/cb"],
      firstParty: false,
    });
    const env = served({
      DB: db.DB,
      OIDC_KEY_A: key,
      OIDC_SUB_SECRET: "pairwise-secret",
    });
    const { token } = await createSession(
      env,
      { id: "user-1", email: "a@product.test", username: "a", role: "USER" },
      1,
    );
    const query = new URLSearchParams({
      client_id: "docs",
      redirect_uri: "https://docs.product.test/cb",
      response_type: "code",
      scope: "openid email",
      state: "s",
      code_challenge: "A".repeat(43),
      code_challenge_method: "S256",
    });
    const response = await app.request(
      `https://pass.product.test/oauth/authorize?${query}`,
      { headers: { cookie: `__Host-session=${token}` } },
      env,
      ctx,
    );
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Docs");
    expectCommon(response, "consent");
    expect(response.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
  });

  it("let discovery, the key set and WebFinger be read from any origin, because they are public by design", async () => {
    const env = served({ OIDC_KEY_A: await signingKey(), DB: migratedDb().DB });
    for (const path of [
      "/.well-known/openid-configuration",
      "/oauth/jwks.json",
      "/.well-known/webfinger?resource=acct:carol@product.test",
    ]) {
      const response = await app.request(
        `https://pass.product.test${path}`,
        {},
        env,
      );
      expect(response.status, path).toBe(200);
      expect(response.headers.get("cross-origin-resource-policy"), path).toBe(
        "cross-origin",
      );
      expect(response.headers.get("access-control-allow-origin"), path).toBe(
        "*",
      );
      expect(response.headers.get("cross-origin-opener-policy"), path).toBe(
        "same-origin",
      );
    }
  });

  it("keep every other protocol answer same-origin, with no CORS header", async () => {
    const response = await app.request(
      "https://pass.product.test/oauth/token",
      { method: "POST" },
      served({ OIDC_KEY_A: await signingKey(), DB: migratedDb().DB }),
    );
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "same-origin",
    );
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});

describe("the clacks", () => {
  it("sends GNU Terry Pratchett up and down the line on every answer", async () => {
    const env = {
      ...baseEnv,
      ASSETS: files({ "/": "<!doctype html>", "/robots.txt": "ok" }),
    } as unknown as Env;
    for (const url of [
      "https://pass.product.test/health",
      "https://pass.product.test/",
      "https://pass.product.test/robots.txt",
      "https://pass.product.test/no/such/thing",
      "https://pass.product.test/.well-known/security.txt",
    ]) {
      const response = await app.request(url, {}, env);
      expect(response.headers.get("x-clacks-overhead"), url).toBe(
        "GNU Terry Pratchett",
      );
    }
  });

  it("is on a failure the app answers itself, too", async () => {
    const response = await app.request("https://pass.product.test/ready", {}, {
      ...baseEnv,
      DB: undefined,
    } as unknown as Env);
    expect(response.status).toBe(500);
    expect(response.headers.get("x-clacks-overhead")).toBe(
      "GNU Terry Pratchett",
    );
  });
});

describe("security.txt", () => {
  it("names the privacy contact and itself", async () => {
    const url = "https://pass.product.test/.well-known/security.txt";
    const response = await app.request(url, {}, baseEnv);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe(
      "text/plain; charset=utf-8",
    );
    const text = await response.text();
    expect(text).toContain("Contact: mailto:privacy@product.test");
    expect(text).toContain(`Canonical: ${url}`);
  });

  it("answers a HEAD as it answers a GET, here and for WebFinger", async () => {
    for (const path of [
      "/.well-known/security.txt",
      "/.well-known/webfinger?resource=acct:carol@product.test",
    ]) {
      const response = await app.request(
        `https://pass.product.test${path}`,
        { method: "HEAD" },
        baseEnv,
      );
      expect(response.status, path).toBe(200);
      expect(response.headers.get("content-type"), path).toMatch(
        /^(text\/plain|application\/jrd\+json)/,
      );
    }
  });
});

describe("WebFinger", () => {
  it("points an account on the root domain or the provider at the issuer", async () => {
    for (const resource of [
      "acct:carol@product.test",
      "acct:carol@pass.product.test",
    ]) {
      const response = await app.request(
        `https://pass.product.test/.well-known/webfinger?resource=${encodeURIComponent(resource)}`,
        {},
        baseEnv,
      );
      expect(response.status, resource).toBe(200);
      expect(response.headers.get("content-type")).toBe("application/jrd+json");
      expect(await response.json()).toEqual({
        subject: resource,
        links: [
          {
            rel: "http://openid.net/specs/connect/1.0/issuer",
            href: "https://pass.product.test",
          },
        ],
      });
    }
  });

  it("is unable to match an account elsewhere", async () => {
    const response = await app.request(
      "https://pass.product.test/.well-known/webfinger?resource=acct:carol@elsewhere.example",
      {},
      baseEnv,
    );
    expect(response.status).toBe(404);
  });
});

describe("the Worker's own pages", () => {
  const html = { headers: { accept: "text/html" } };

  it("answers a failure with the torn sheet, a reference to quote and a way to retry, whatever the request carried", async () => {
    const broken = {
      ...baseEnv,
      ASSETS: { fetch: async () => new Response("missing", { status: 404 }) },
      DB: undefined,
    } as unknown as Env;
    const response = await app.request(
      "https://pass.product.test/ready?x=1&y=2",
      html,
      broken,
    );
    expect(response.status).toBe(500);
    const body = await response.text();
    expect(body).toContain('data-framing="A"');
    expect(body).toMatch(/REFERENCE [0-9A-F]{4}-[0-9A-F]{2}</u);
    expect(body).toContain("The mechanism stuck.");
    expect(body).toContain(
      'href="https://pass.product.test/ready?x=1&amp;y=2"',
    );
    await expectScriptsHashed(response, body);

    const posted = await app.request(
      "https://pass.product.test/oauth/token",
      { method: "POST", headers: { accept: "text/html" } },
      { ...broken, ENVIRONMENT: "development" } as unknown as Env,
    );
    expect(posted.status).toBe(500);
    expect(await posted.text()).toContain('href="https://pass.product.test/"');
  });

  it.each([
    ["privacy", "NOTE 4 · PRIVACY", "a hash of a hash of your password"],
    ["terms", "NOTE 5 · TERMS", "Acceptable use"],
  ])(
    "lays the %s note down the notes column, in full, with no script but the hashed one",
    async (which, tag, line) => {
      const response = await app.request(
        `https://pass.product.test/notes/${which}`,
        html,
        baseEnv,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/html");
      const body = await response.text();
      expect(body).toContain('data-framing="N"');
      expect(body).toContain(tag);
      expect(body).toContain(line);
      expect(body).toContain("privacy@product.test");
      expect(body).toContain("pass.product.test");
      expect(body).not.toMatch(/<header|<footer/u);
      await expectScriptsHashed(response, body);
      for (let part = 1; part <= (which === "privacy" ? 12 : 13); part += 1) {
        expect(body, `section ${part}`).toContain(`id="note-${part}"`);
      }
    },
  );
});
