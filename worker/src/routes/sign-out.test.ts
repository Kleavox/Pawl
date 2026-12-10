import { createLocalJWKSet, jwtVerify } from "jose";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import app from "../app";
import type { Env } from "../env";
import { hashAuthVerifier, hashToken } from "../lib/crypto";
import { putEphemeral } from "../lib/ephemeral";
import { confirmSession, createSession } from "../lib/session";
import { sessionSid } from "../oidc/claims";
import {
  migratedDb,
  seedClient,
  seedUser,
  type TestDb,
} from "../oidc/db.testkit";
import {
  issueRefreshToken,
  recordGrant,
  recordSessionClient,
  rotateRefreshToken,
} from "../oidc/grants";
import { publicJwks } from "../oidc/keys";

const ORIGIN = "https://pawl.product.test";
const NOTES_HOOK = "https://notes.product.test/logout/back";
const DOCS_HOOK = "https://docs.product.test/logout/back";
const IDENTITY = {
  id: "user-1",
  email: "owner@product.test",
  username: "owner",
  role: "USER" as const,
};

interface Call {
  url: string;
  init: RequestInit;
}

let signingKey: string;
let db: TestDb;
let env: Env;
let calls: Call[];
let pending: Promise<unknown>[];
let waiters: Array<{ count: number; resolve: () => void }>;
let answer: (call: Call) => Promise<Response>;
let ctx: ExecutionContext;

function hang(call: Call): Promise<Response> {
  return new Promise((_resolve, reject) => {
    (call.init.signal as AbortSignal).addEventListener("abort", () => {
      reject(new DOMException("The operation was aborted.", "AbortError"));
    });
  });
}

function reached(count: number): Promise<void> {
  if (calls.length >= count) return Promise.resolve();
  return new Promise((resolve) => waiters.push({ count, resolve }));
}

async function settled(): Promise<void> {
  await Promise.allSettled(pending);
}

async function delivered(): Promise<
  Array<{ aud: string; sid: string; sub: string }>
> {
  await settled();
  const jwks = createLocalJWKSet(await publicJwks(env));
  const out = [];
  for (const call of calls) {
    const token =
      new URLSearchParams(String(call.init.body)).get("logout_token") ?? "";
    const { payload } = await jwtVerify(token, jwks, {
      issuer: ORIGIN,
      typ: "logout+jwt",
    });
    out.push({
      aud: String(payload.aud),
      sid: String(payload.sid),
      sub: String(payload.sub),
    });
  }
  return out.sort((a, b) =>
    `${a.aud}${a.sid}`.localeCompare(`${b.aud}${b.sid}`),
  );
}

const SUBJECTS: Record<string, string> = {
  notes: "user-1",
  docs: "pairwise-docs",
};

async function expectedFor(
  ...told: Array<[sessionId: string, clients: string[]]>
): Promise<Array<{ aud: string; sid: string; sub: string }>> {
  const out = [];
  for (const [sessionId, clients] of told) {
    for (const client of clients) {
      out.push({
        aud: client,
        sid: await sessionSid(sessionId, client),
        sub: SUBJECTS[client] ?? "",
      });
    }
  }
  return out.sort((a, b) =>
    `${a.aud}${a.sid}`.localeCompare(`${b.aud}${b.sid}`),
  );
}

function expected(...sessions: string[]) {
  return expectedFor(
    ...sessions.map((id): [string, string[]] => [id, ["notes", "docs"]]),
  );
}

async function signedIn(...clients: string[]) {
  const created = await createSession(env, IDENTITY, 1);
  await confirmSession(env, created.session.sessionId, Date.now(), "code");
  for (const client of clients.length > 0 ? clients : ["notes", "docs"]) {
    await recordSessionClient(env, created.session.sessionId, client);
  }
  return {
    cookie: `__Host-session=${created.token}`,
    sessionId: created.session.sessionId,
  };
}

function idle(sessionId: string): void {
  db.sqlite
    .prepare(
      "UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?",
    )
    .run(sessionId);
}

function ended(sessionId: string): void {
  db.sqlite
    .prepare(
      "UPDATE sessions SET ends_at = '2000-01-01T00:00:00.000Z' WHERE id = ?",
    )
    .run(sessionId);
}

function revokedAt(sessionId: string): unknown {
  return (
    db.sqlite
      .prepare("SELECT revoked_at FROM sessions WHERE id = ?")
      .get(sessionId) as { revoked_at: string | null }
  ).revoked_at;
}

function listed(cookie: string) {
  return app.request(
    new Request(`${ORIGIN}/api/sessions`, { headers: { cookie } }),
    undefined,
    env,
    ctx,
  );
}

function send(
  method: string,
  path: string,
  cookie: string,
  body: unknown = {},
) {
  return app.request(
    new Request(`${ORIGIN}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        cookie,
      },
      body: JSON.stringify(body),
    }),
    undefined,
    env,
    ctx,
  );
}

async function freshCheck(): Promise<string> {
  await putEphemeral(
    env,
    `verification:${await hashToken("passed")}`,
    { scope: "fresh" },
    60,
  );
  return "__Host-verified=passed";
}

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  signingKey = btoa(
    String.fromCharCode(...new Uint8Array(pkcs8 as ArrayBuffer)),
  );
});

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  db = migratedDb();
  seedUser(db, {
    id: "user-1",
    email: IDENTITY.email,
    username: IDENTITY.username,
  });
  seedClient(db, {
    id: "notes",
    redirectUris: ["https://notes.product.test/cb"],
    firstParty: true,
    backchannelLogoutUri: NOTES_HOOK,
  });
  seedClient(db, {
    id: "docs",
    redirectUris: ["https://docs.product.test/cb"],
    firstParty: false,
    backchannelLogoutUri: DOCS_HOOK,
  });
  env = {
    ENVIRONMENT: "development",
    PUBLIC_ORIGIN: ORIGIN,
    ROOT_DOMAIN: "product.test",
    FROM_EMAIL: "Pawl <no-reply@product.test>",
    DB: db.DB,
    OIDC_KEY_A: signingKey,
    SIGNIN_RATE_LIMIT: { limit: async () => ({ success: true }) },
    SIGNIN_TRY_LIMIT: { limit: async () => ({ success: true }) },
    SIGNIN_FAILURE_LIMIT: { limit: async () => ({ success: true }) },
    ASSETS: { fetch: async () => new Response("asset") },
  } as unknown as Env;
  await recordGrant(env, "user-1", "notes", "user-1", ["openid"]);
  await recordGrant(env, "user-1", "docs", "pairwise-docs", ["openid"]);

  calls = [];
  pending = [];
  waiters = [];
  answer = async () => new Response(null, { status: 200 });
  vi.stubGlobal(
    "fetch",
    vi.fn((input: unknown, init?: RequestInit) => {
      const call = { url: String(input), init: init ?? {} };
      calls.push(call);
      for (const waiter of waiters.filter((w) => calls.length >= w.count)) {
        waiter.resolve();
      }
      waiters = waiters.filter((w) => calls.length < w.count);
      return answer(call);
    }),
  );
  ctx = {
    waitUntil: (promise: Promise<unknown>) => {
      pending.push(promise);
    },
    passThroughOnException: () => undefined,
  } as unknown as ExecutionContext;
});

afterEach(async () => {
  await vi.runAllTimersAsync();
  await settled();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("a sign-out tells the clients", () => {
  it("tells them when a person signs out of this browser", async () => {
    const here = await signedIn();
    const elsewhere = await signedIn();
    expect((await send("POST", "/api/logout", here.cookie)).status).toBe(200);
    expect(await delivered()).toEqual(await expected(here.sessionId));
    expect(elsewhere.sessionId).not.toBe(here.sessionId);
  });

  it("tells them nothing when nobody was signed in", async () => {
    expect(
      (await send("POST", "/api/logout", "__Host-session=stale")).status,
    ).toBe(200);
    await settled();
    expect(calls).toHaveLength(0);
  });

  it("tells them about the one device that was signed out, and no other", async () => {
    const laptop = await signedIn();
    const phone = await signedIn();
    const response = await send(
      "DELETE",
      `/api/sessions/${phone.sessionId}`,
      laptop.cookie,
    );
    expect(response.status).toBe(200);
    expect(await delivered()).toEqual(await expected(phone.sessionId));
  });

  it("tells a client only about the sessions it was used in", async () => {
    const laptop = await signedIn("notes", "docs");
    const phone = await signedIn("docs");
    const response = await send(
      "DELETE",
      `/api/sessions/${phone.sessionId}`,
      laptop.cookie,
    );
    expect(response.status).toBe(200);
    expect(await delivered()).toEqual(
      await expectedFor([phone.sessionId, ["docs"]]),
    );
  });

  it("tells each session's own clients when the person signs out everywhere", async () => {
    const first = await signedIn("notes");
    const second = await signedIn("docs");
    const third = await signedIn("notes", "docs");
    const fourth = await signedIn();
    const response = await send(
      "POST",
      "/api/sessions/revoke-all",
      first.cookie,
    );
    expect(response.status).toBe(200);
    expect(await delivered()).toEqual(
      await expectedFor(
        [first.sessionId, ["notes"]],
        [second.sessionId, ["docs"]],
        [third.sessionId, ["notes", "docs"]],
        [fourth.sessionId, ["notes", "docs"]],
      ),
    );
  });

  it("ends a session whose cookie only ran out of idle time: its apps are told and its refresh tokens stop", async () => {
    const lapsed = await signedIn();
    const grant = await recordGrant(env, "user-1", "docs", "pairwise-docs", [
      "openid",
    ]);
    const first = await issueRefreshToken(env, grant.id, lapsed.sessionId);
    idle(lapsed.sessionId);
    const rotated = await rotateRefreshToken(env, first, "docs", ["openid"]);
    expect(rotated.kind).toBe("rotated");
    if (rotated.kind !== "rotated") return;

    expect((await send("POST", "/api/logout", lapsed.cookie)).status).toBe(200);

    expect(revokedAt(lapsed.sessionId)).not.toBeNull();
    expect(await delivered()).toEqual(await expected(lapsed.sessionId));
    expect(
      (await rotateRefreshToken(env, rotated.raw, "docs", ["openid"])).kind,
    ).toBe("rejected");
  });

  it("ends every other session and keeps this one when asked to, telling only the ended ones' clients", async () => {
    const here = await signedIn("notes");
    const second = await signedIn("docs");
    const third = await signedIn("notes", "docs");
    const response = await send(
      "POST",
      "/api/sessions/revoke-all",
      here.cookie,
      { keepCurrent: true },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect(revokedAt(here.sessionId)).toBeNull();
    expect(revokedAt(second.sessionId)).not.toBeNull();
    expect(revokedAt(third.sessionId)).not.toBeNull();
    expect(await delivered()).toEqual(
      await expectedFor(
        [second.sessionId, ["docs"]],
        [third.sessionId, ["notes", "docs"]],
      ),
    );
    const still = await app.request(
      new Request(`${ORIGIN}/api/session`, {
        headers: { cookie: here.cookie },
      }),
      undefined,
      env,
      ctx,
    );
    expect(await still.json()).toMatchObject({
      authenticated: true,
      user: { id: "user-1" },
    });
    const gone = await app.request(
      new Request(`${ORIGIN}/api/session`, {
        headers: { cookie: second.cookie },
      }),
      undefined,
      env,
      ctx,
    );
    expect(await gone.json()).toEqual({ authenticated: false });
  });

  it("stops the refresh tokens of the sessions it ends and leaves this session's", async () => {
    const here = await signedIn("docs");
    const other = await signedIn("docs");
    const grant = await recordGrant(env, "user-1", "docs", "pairwise-docs", [
      "openid",
    ]);
    const mine = await issueRefreshToken(env, grant.id, here.sessionId);
    const theirs = await issueRefreshToken(env, grant.id, other.sessionId);
    expect(
      (
        await send("POST", "/api/sessions/revoke-all", here.cookie, {
          keepCurrent: true,
        })
      ).status,
    ).toBe(200);
    expect(
      (await rotateRefreshToken(env, theirs, "docs", ["openid"])).kind,
    ).toBe("rejected");
    expect((await rotateRefreshToken(env, mine, "docs", ["openid"])).kind).toBe(
      "rotated",
    );
  });

  it("tells nobody and ends nothing when this is the only session", async () => {
    const here = await signedIn();
    const response = await send(
      "POST",
      "/api/sessions/revoke-all",
      here.cookie,
      { keepCurrent: true },
    );
    expect(response.status).toBe(200);
    await settled();
    expect(calls).toHaveLength(0);
    expect(revokedAt(here.sessionId)).toBeNull();
  });

  it("still ends this one too when keepCurrent is false or left out", async () => {
    const here = await signedIn("notes");
    const other = await signedIn("docs");
    const response = await send(
      "POST",
      "/api/sessions/revoke-all",
      here.cookie,
      { keepCurrent: false },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(revokedAt(here.sessionId)).not.toBeNull();
    expect(revokedAt(other.sessionId)).not.toBeNull();
  });

  it("refuses a body that is not what it takes, and ends nothing", async () => {
    const here = await signedIn();
    const other = await signedIn();
    for (const body of [
      { keepCurrent: "yes" },
      { keepCurrent: true, all: 1 },
    ]) {
      const response = await send(
        "POST",
        "/api/sessions/revoke-all",
        here.cookie,
        body,
      );
      expect(response.status).toBe(400);
    }
    expect(revokedAt(here.sessionId)).toBeNull();
    expect(revokedAt(other.sessionId)).toBeNull();
  });

  it("writes that it kept this session in the audit trail", async () => {
    const here = await signedIn();
    await send("POST", "/api/sessions/revoke-all", here.cookie, {
      keepCurrent: true,
    });
    const row = db.sqlite
      .prepare(
        "SELECT metadata_json FROM auth_events WHERE event_type = 'sessions_revoked'",
      )
      .get() as { metadata_json: string | null };
    expect(JSON.parse(row.metadata_json ?? "{}")).toEqual({
      keepCurrent: true,
    });
  });

  it("tells the clients of an idle-expired session when the person signs out everywhere", async () => {
    const here = await signedIn("notes");
    const lapsed = await signedIn("docs");
    idle(lapsed.sessionId);
    const response = await send(
      "POST",
      "/api/sessions/revoke-all",
      here.cookie,
    );
    expect(response.status).toBe(200);
    expect(await delivered()).toEqual(
      await expectedFor(
        [here.sessionId, ["notes"]],
        [lapsed.sessionId, ["docs"]],
      ),
    );
  });

  it("lists a session that only ran out of idle time, with when it was last seen, and signs it out on its own", async () => {
    const here = await signedIn("notes");
    const lapsed = await signedIn("docs");
    idle(lapsed.sessionId);
    const body = (await (await listed(here.cookie)).json()) as {
      sessions: Array<{ id: string; lastSeenAt: string }>;
    };
    expect(body.sessions.map((entry) => entry.id).sort()).toEqual(
      [here.sessionId, lapsed.sessionId].sort(),
    );
    expect(
      body.sessions.find((entry) => entry.id === lapsed.sessionId)?.lastSeenAt,
    ).toEqual(expect.any(String));

    const response = await send(
      "DELETE",
      `/api/sessions/${lapsed.sessionId}`,
      here.cookie,
    );
    expect(response.status).toBe(200);
    expect(revokedAt(lapsed.sessionId)).not.toBeNull();
    expect(await delivered()).toEqual(
      await expectedFor([lapsed.sessionId, ["docs"]]),
    );
  });

  it("neither lists nor revokes a session past its absolute end, which has ended already", async () => {
    const here = await signedIn("notes");
    const over = await signedIn("docs");
    ended(over.sessionId);
    const body = (await (await listed(here.cookie)).json()) as {
      sessions: Array<{ id: string }>;
    };
    expect(body.sessions.map((entry) => entry.id)).toEqual([here.sessionId]);
    const response = await send(
      "DELETE",
      `/api/sessions/${over.sessionId}`,
      here.cookie,
    );
    expect(response.status).toBe(404);
    await settled();
    expect(calls).toHaveLength(0);
    expect(revokedAt(over.sessionId)).toBeNull();
  });

  it("tells them nothing for a device that is not the person's", async () => {
    const laptop = await signedIn();
    const response = await send("DELETE", "/api/sessions/nope", laptop.cookie);
    expect(response.status).toBe(404);
    await settled();
    expect(calls).toHaveLength(0);
  });

  it("tells them about every session when the person signs out everywhere", async () => {
    const first = await signedIn();
    const second = await signedIn();
    const response = await send(
      "POST",
      "/api/sessions/revoke-all",
      first.cookie,
    );
    expect(response.status).toBe(200);
    expect(await delivered()).toEqual(
      await expected(first.sessionId, second.sessionId),
    );
  });

  it("tells them about every session when a password reset ends them", async () => {
    const first = await signedIn();
    const second = await signedIn();
    db.sqlite
      .prepare(
        `INSERT INTO verification_tokens (id, user_id, purpose, token_hash, expires_at)
         VALUES ('t1', 'user-1', 'PASSWORD_RESET', ?, ?)`,
      )
      .run(
        await hashToken("r".repeat(43)),
        new Date(Date.now() + 60_000).toISOString(),
      );
    const response = await send("POST", "/api/password/reset", "", {
      token: "r".repeat(43),
      credential: { salt: "s".repeat(22), authVerifier: "v".repeat(43) },
    });
    expect(response.status).toBe(200);
    expect(await delivered()).toEqual(
      await expected(first.sessionId, second.sessionId),
    );
  });

  it("tells them when the account is deleted, though the grants go with it", async () => {
    const first = await signedIn();
    const second = await signedIn();
    const response = await send(
      "DELETE",
      "/api/account",
      `${first.cookie}; ${await freshCheck()}`,
      { confirmEmail: IDENTITY.email, confirmUsername: IDENTITY.username },
    );
    expect(response.status).toBe(200);
    expect(db.sqlite.prepare("SELECT COUNT(*) AS n FROM users").get()).toEqual({
      n: 0,
    });
    expect(await delivered()).toEqual(
      await expected(first.sessionId, second.sessionId),
    );
  });

  it("tells each session's own clients when the account is deleted, reading them before they cascade away", async () => {
    const first = await signedIn("notes");
    const second = await signedIn("docs");
    const response = await send(
      "DELETE",
      "/api/account",
      `${first.cookie}; ${await freshCheck()}`,
      { confirmEmail: IDENTITY.email, confirmUsername: IDENTITY.username },
    );
    expect(response.status).toBe(200);
    expect(
      db.sqlite.prepare("SELECT COUNT(*) AS n FROM session_clients").get(),
    ).toEqual({ n: 0 });
    expect(await delivered()).toEqual(
      await expectedFor(
        [first.sessionId, ["notes"]],
        [second.sessionId, ["docs"]],
      ),
    );
  });

  it("tells them nothing when the account is not deleted", async () => {
    const first = await signedIn();
    const response = await send(
      "DELETE",
      "/api/account",
      `${first.cookie}; ${await freshCheck()}`,
      { confirmEmail: "someone-else@product.test", confirmUsername: "owner" },
    );
    expect(response.status).toBe(400);
    await settled();
    expect(calls).toHaveLength(0);
    expect(
      db.sqlite
        .prepare("SELECT COUNT(*) AS n FROM sessions WHERE revoked_at IS NULL")
        .get(),
    ).toEqual({ n: 1 });
  });

  it.each([
    ["another username", { confirmUsername: "someone_else" }, 400],
    ["no username", {}, 400],
    ["a username with other letters in it", { confirmUsername: "Own er" }, 400],
  ])(
    "tells them nothing and deletes nothing for %s",
    async (_label, extra, status) => {
      const first = await signedIn();
      const response = await send(
        "DELETE",
        "/api/account",
        `${first.cookie}; ${await freshCheck()}`,
        { confirmEmail: IDENTITY.email, ...extra },
      );
      expect(response.status).toBe(status);
      await settled();
      expect(calls).toHaveLength(0);
      expect(
        db.sqlite.prepare("SELECT COUNT(*) AS n FROM users").get(),
      ).toEqual({ n: 1 });
    },
  );

  it("answers confirmation_mismatch when the username is well formed but not the account's", async () => {
    const first = await signedIn();
    const response = await send(
      "DELETE",
      "/api/account",
      `${first.cookie}; ${await freshCheck()}`,
      { confirmEmail: IDENTITY.email, confirmUsername: "someone_else" },
    );
    expect(await response.json()).toMatchObject({
      code: "confirmation_mismatch",
    });
  });
});

describe("signing in over a held session", () => {
  const VERIFIER = "v".repeat(43);

  async function withBo(): Promise<void> {
    seedUser(db, { id: "user-2", email: "bo@product.test", username: "bo" });
    db.sqlite
      .prepare(
        "INSERT INTO passwords (user_id, kdf_salt, verifier_hash) VALUES ('user-2', 'salt', ?)",
      )
      .run(await hashAuthVerifier(VERIFIER));
  }

  function signIn(email: string, cookie: string) {
    return send("POST", "/api/login", cookie, {
      email,
      authVerifier: VERIFIER,
    });
  }

  it("ends the session another person held, tells its clients, and makes a session of the new person", async () => {
    await withBo();
    const held = await signedIn();
    const response = await signIn("bo@product.test", held.cookie);
    expect(response.status).toBe(200);
    expect(revokedAt(held.sessionId)).not.toBeNull();
    expect(await delivered()).toEqual(await expected(held.sessionId));
    expect(
      response.headers
        .getSetCookie()
        .find((line) => line.startsWith("__Host-session=")),
    ).toBeDefined();
    expect(
      db.sqlite
        .prepare("SELECT user_id FROM sessions WHERE revoked_at IS NULL")
        .all()
        .map((row) => ({ ...row })),
    ).toEqual([{ user_id: "user-2" }]);
    expect(
      db.sqlite
        .prepare("SELECT user_id FROM auth_events WHERE event_type = 'logout'")
        .all()
        .map((row) => ({ ...row })),
    ).toEqual([{ user_id: "user-1" }]);
  });

  it("ends nothing and tells nobody when the same person signs in again", async () => {
    await withBo();
    const held = await signedIn();
    db.sqlite
      .prepare(
        "INSERT INTO passwords (user_id, kdf_salt, verifier_hash) VALUES ('user-1', 'salt', ?)",
      )
      .run(await hashAuthVerifier(VERIFIER));
    const response = await signIn(IDENTITY.email, held.cookie);
    expect(response.status).toBe(200);
    expect(revokedAt(held.sessionId)).toBeNull();
    await settled();
    expect(calls).toHaveLength(0);
  });
});

describe("the sign-out never waits for a client", () => {
  it("answers 200 while a client's endpoint never answers, then gives up at 5 s and retries once", async () => {
    answer = hang;
    const { cookie } = await signedIn();
    const response = await send("POST", "/api/logout", cookie);
    expect(response.status).toBe(200);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    await reached(2);
    expect(
      calls.every((call) => !(call.init.signal as AbortSignal).aborted),
    ).toBe(true);
    expect(
      db.sqlite
        .prepare(
          "SELECT COUNT(*) AS n FROM auth_events WHERE event_type = 'backchannel_logout_failed'",
        )
        .get(),
    ).toEqual({ n: 0 });

    await vi.advanceTimersByTimeAsync(5000);
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(5000);
    await settled();
    expect(calls).toHaveLength(4);
    expect(
      db.sqlite
        .prepare(
          "SELECT COUNT(*) AS n FROM auth_events WHERE event_type = 'backchannel_logout_failed'",
        )
        .get(),
    ).toEqual({ n: 2 });
  });

  it("answers 200 while a client's endpoint answers 500, and retries after the answer is sent", async () => {
    answer = async () => new Response("down", { status: 500 });
    const { cookie } = await signedIn();
    const response = await send("POST", "/api/sessions/revoke-all", cookie);
    expect(response.status).toBe(200);
    await reached(2);
    expect(calls).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(1000);
    await reached(4);
    await settled();
    expect(calls).toHaveLength(4);
  });
});

describe("the question before a sign-out, asked of whoever holds the session", () => {
  function asked(cookie: string) {
    return app.request(
      new Request(`${ORIGIN}/oauth/logout?client_id=notes`, {
        headers: { cookie },
      }),
      undefined,
      env,
      ctx,
    );
  }

  function expiryOf(sessionId: string): string {
    return (
      db.sqlite
        .prepare("SELECT expires_at FROM sessions WHERE id = ?")
        .get(sessionId) as { expires_at: string }
    ).expires_at;
  }

  it("asks, and leaves the idle expiry where it was, however near it is", async () => {
    const { cookie, sessionId } = await signedIn();
    const near = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    db.sqlite
      .prepare("UPDATE sessions SET expires_at = ? WHERE id = ?")
      .run(near, sessionId);
    const response = await asked(cookie);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("Stay signed in");
    expect(expiryOf(sessionId)).toBe(near);
  });

  it("names the holder of a session that only ran out of idle time", async () => {
    const { cookie, sessionId } = await signedIn();
    idle(sessionId);
    const body = await (await asked(cookie)).text();
    expect(body).toMatch(
      /data-cell="holder"[\s\S]*?data-value=""[^>]*>owner</u,
    );
  });

  it("counts the days left of a session still running, and none for one that ran out of idle time", async () => {
    const session = (body: string): string | undefined =>
      /data-cell="session"[\s\S]*?data-value=""[^>]*>([^<]*)</u.exec(body)?.[1];
    const { cookie, sessionId } = await signedIn();
    expect(session(await (await asked(cookie)).text())).toBe(
      "ENGAGED · 7 DAYS",
    );
    const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    db.sqlite
      .prepare("UPDATE sessions SET expires_at = ? WHERE id = ?")
      .run(hourAgo, sessionId);
    expect(session(await (await asked(cookie)).text())).toBe("ENGAGED");
  });

  it("cannot be framed, shared with another window or read by another origin", async () => {
    const { cookie } = await signedIn();
    const { headers } = await asked(cookie);
    expect(headers.get("x-frame-options")).toBe("DENY");
    expect(headers.get("cross-origin-opener-policy")).toBe("same-origin");
    expect(headers.get("cross-origin-resource-policy")).toBe("same-origin");
    expect(headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
    expect(headers.get("access-control-allow-origin")).toBeNull();
  });
});
