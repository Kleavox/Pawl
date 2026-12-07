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
import { hashToken } from "../lib/crypto";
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

afterEach(() => {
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
    const rotated = await rotateRefreshToken(env, first, "docs");
    expect(rotated.kind).toBe("rotated");
    if (rotated.kind !== "rotated") return;

    expect((await send("POST", "/api/logout", lapsed.cookie)).status).toBe(200);

    expect(revokedAt(lapsed.sessionId)).not.toBeNull();
    expect(await delivered()).toEqual(await expected(lapsed.sessionId));
    expect((await rotateRefreshToken(env, rotated.raw, "docs")).kind).toBe(
      "rejected",
    );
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
      { confirmEmail: IDENTITY.email },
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
      { confirmEmail: IDENTITY.email },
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
      { confirmEmail: "someone-else@product.test" },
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
