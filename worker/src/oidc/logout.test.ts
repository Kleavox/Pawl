import {
  createLocalJWKSet,
  decodeJwt,
  decodeProtectedHeader,
  jwtVerify,
} from "jose";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { Env } from "../env";
import { createSession } from "../lib/session";
import { sessionSid } from "./claims";
import { migratedDb, seedClient, seedUser, type TestDb } from "./db.testkit";
import { recordGrant, recordSessionClient } from "./grants";
import { publicJwks } from "./keys";
import {
  deliverBackchannelLogout,
  prepareBackchannelLogout,
  sendBackchannelLogout,
} from "./logout";

const ISSUER = "https://pawl.product.test";
const NOTES_HOOK = "https://notes.product.test/logout/back";
const DOCS_HOOK = "https://docs.product.test/logout/back";
const EVENT = "http://schemas.openid.net/event/backchannel-logout";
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
let waiters: Array<{ count: number; resolve: () => void }>;
let answer: (call: Call) => Promise<Response>;
let pending: Promise<unknown>[];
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

function tokenIn(call: Call): string {
  return new URLSearchParams(String(call.init.body)).get("logout_token") ?? "";
}

function callTo(url: string): Call {
  const found = calls.find((call) => call.url === url);
  if (!found) throw new Error(`no call to ${url}`);
  return found;
}

function failures(): Array<{
  user_id: string | null;
  metadata_json: string | null;
}> {
  return db.sqlite
    .prepare(
      `SELECT user_id, metadata_json FROM auth_events
       WHERE event_type = 'backchannel_logout_failed' ORDER BY created_at`,
    )
    .all() as Array<{ user_id: string | null; metadata_json: string | null }>;
}

async function liveSession(...clients: string[]): Promise<string> {
  const { sessionId } = (await createSession(env, IDENTITY, 1)).session;
  for (const client of clients.length > 0 ? clients : ["notes", "docs"]) {
    await recordSessionClient(env, sessionId, client);
  }
  return sessionId;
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
  seedClient(db, {
    id: "quiet",
    redirectUris: ["https://quiet.product.test/cb"],
    firstParty: false,
  });
  env = {
    DB: db.DB,
    PUBLIC_ORIGIN: ISSUER,
    OIDC_KEY_A: signingKey,
  } as unknown as Env;
  await recordGrant(env, "user-1", "notes", "user-1", ["openid"]);
  await recordGrant(env, "user-1", "docs", "pairwise-docs", ["openid"]);
  await recordGrant(env, "user-1", "quiet", "pairwise-quiet", ["openid"]);

  calls = [];
  waiters = [];
  pending = [];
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

describe("the logout token", () => {
  it("verifies against the JWKS and carries exactly the claims of Back-Channel Logout 1.0, typed logout+jwt", async () => {
    const sessionId = await liveSession();
    sendBackchannelLogout(env, ctx, [{ sessionId, userId: "user-1" }]);
    await reached(2);
    await settled();

    const jwks = createLocalJWKSet(await publicJwks(env));
    for (const [hook, client, sub] of [
      [NOTES_HOOK, "notes", "user-1"],
      [DOCS_HOOK, "docs", "pairwise-docs"],
    ] as const) {
      const token = tokenIn(callTo(hook));
      const { payload, protectedHeader } = await jwtVerify(token, jwks, {
        issuer: ISSUER,
        audience: client,
        typ: "logout+jwt",
      });
      expect(protectedHeader.typ, client).toBe("logout+jwt");
      expect(protectedHeader.alg, client).toBe("ES256");
      expect(Object.keys(payload).sort(), client).toEqual([
        "aud",
        "events",
        "exp",
        "iat",
        "iss",
        "jti",
        "sid",
        "sub",
      ]);
      expect(payload.sub, client).toBe(sub);
      expect(payload.sid, client).toBe(await sessionSid(sessionId, client));
      expect(payload.events, client).toEqual({ [EVENT]: {} });
      expect((payload.exp ?? 0) - (payload.iat ?? 0), client).toBe(120);
      expect(typeof payload.jti, client).toBe("string");
      expect(payload).not.toHaveProperty("nonce");
    }
  });

  it("gives each client its own sid and never the session's own id", async () => {
    const sessionId = await liveSession();
    sendBackchannelLogout(env, ctx, [{ sessionId, userId: "user-1" }]);
    await reached(2);
    await settled();
    const jwks = createLocalJWKSet(await publicJwks(env));
    const sids: string[] = [];
    for (const hook of [NOTES_HOOK, DOCS_HOOK]) {
      const { payload } = await jwtVerify(tokenIn(callTo(hook)), jwks);
      sids.push(String(payload.sid));
    }
    expect(sids[0]).not.toBe(sids[1]);
    expect(sids).not.toContain(sessionId);
  });

  it("gives every token its own jti", async () => {
    const sessionId = await liveSession();
    sendBackchannelLogout(env, ctx, [{ sessionId, userId: "user-1" }]);
    await reached(2);
    await settled();
    const jtis = calls.map((call) => decodeJwt(tokenIn(call)).jti);
    expect(new Set(jtis).size).toBe(2);
  });

  it("is posted as a form, to the registered address only, and a redirect is never followed", async () => {
    const sessionId = await liveSession();
    sendBackchannelLogout(env, ctx, [{ sessionId, userId: "user-1" }]);
    await reached(2);
    await settled();
    expect(calls.map((call) => call.url).sort()).toEqual(
      [DOCS_HOOK, NOTES_HOOK].sort(),
    );
    for (const call of calls) {
      expect(call.init.method).toBe("POST");
      expect(call.init.redirect).toBe("manual");
      expect(new Headers(call.init.headers).get("content-type")).toBe(
        "application/x-www-form-urlencoded",
      );
      expect([...new URLSearchParams(String(call.init.body)).keys()]).toEqual([
        "logout_token",
      ]);
    }
  });
});

describe("who is told", () => {
  it("sends nothing to a client without a back-channel address", async () => {
    const sessionId = await liveSession();
    sendBackchannelLogout(env, ctx, [{ sessionId, userId: "user-1" }]);
    await reached(2);
    await settled();
    expect(calls.some((call) => call.url.includes("quiet"))).toBe(false);
    expect(calls).toHaveLength(2);
  });

  it("sends nothing for a revoked grant or a disabled client", async () => {
    db.sqlite
      .prepare(
        "UPDATE oauth_grants SET revoked_at = datetime('now') WHERE client_id = 'docs'",
      )
      .run();
    db.sqlite
      .prepare(
        "UPDATE oauth_clients SET disabled_at = datetime('now') WHERE id = 'notes'",
      )
      .run();
    sendBackchannelLogout(env, ctx, [
      { sessionId: await liveSession(), userId: "user-1" },
    ]);
    await settled();
    expect(calls).toHaveLength(0);
  });

  it("sends nothing for a person who never connected a client", async () => {
    seedUser(db, { id: "user-2", email: "other@product.test" });
    sendBackchannelLogout(env, ctx, [
      { sessionId: "whatever", userId: "user-2" },
    ]);
    await settled();
    expect(calls).toHaveLength(0);
  });

  it("sends one token per ended session to each client, each with that session's sid", async () => {
    const first = await liveSession();
    const second = await liveSession();
    sendBackchannelLogout(env, ctx, [
      { sessionId: first, userId: "user-1" },
      { sessionId: second, userId: "user-1" },
    ]);
    await reached(4);
    await settled();
    const jwks = createLocalJWKSet(await publicJwks(env));
    const seen: string[] = [];
    for (const call of calls) {
      const { payload } = await jwtVerify(tokenIn(call), jwks);
      seen.push(`${String(payload.aud)} ${String(payload.sid)}`);
    }
    expect(seen.sort()).toEqual(
      [
        `notes ${await sessionSid(first, "notes")}`,
        `notes ${await sessionSid(second, "notes")}`,
        `docs ${await sessionSid(first, "docs")}`,
        `docs ${await sessionSid(second, "docs")}`,
      ].sort(),
    );
  });

  it("tells only the clients that session signed in to", async () => {
    const first = await liveSession("notes");
    const second = await liveSession("docs");
    sendBackchannelLogout(env, ctx, [{ sessionId: first, userId: "user-1" }]);
    await reached(1);
    await settled();
    expect(calls.map((call) => call.url)).toEqual([NOTES_HOOK]);

    calls.length = 0;
    sendBackchannelLogout(env, ctx, [{ sessionId: second, userId: "user-1" }]);
    await reached(1);
    await settled();
    expect(calls.map((call) => call.url)).toEqual([DOCS_HOOK]);

    calls.length = 0;
    sendBackchannelLogout(env, ctx, [
      { sessionId: first, userId: "user-1" },
      { sessionId: second, userId: "user-1" },
    ]);
    await reached(2);
    await settled();
    const jwks = createLocalJWKSet(await publicJwks(env));
    const seen: string[] = [];
    for (const call of calls) {
      const { payload } = await jwtVerify(tokenIn(call), jwks);
      seen.push(`${String(payload.aud)} ${String(payload.sid)}`);
    }
    expect(seen.sort()).toEqual(
      [
        `notes ${await sessionSid(first, "notes")}`,
        `docs ${await sessionSid(second, "docs")}`,
      ].sort(),
    );
  });

  it("tells nothing for a session that signed in to no client, though the person has live grants", async () => {
    const bare = await liveSession("quiet");
    sendBackchannelLogout(env, ctx, [{ sessionId: bare, userId: "user-1" }]);
    await settled();
    expect(calls).toHaveLength(0);
  });

  it("will not take a session for another person's", async () => {
    seedUser(db, { id: "user-2", email: "other@product.test" });
    const mine = await liveSession();
    sendBackchannelLogout(env, ctx, [{ sessionId: mine, userId: "user-2" }]);
    await settled();
    expect(calls).toHaveLength(0);
  });

  it("does nothing, not even asking to be kept alive, when no session ended", () => {
    const keep = vi.fn();
    sendBackchannelLogout(
      env,
      { waitUntil: keep } as unknown as ExecutionContext,
      [],
    );
    expect(keep).not.toHaveBeenCalled();
  });
});

describe("delivery", () => {
  it("returns at once and only then makes the call, through waitUntil", async () => {
    const sessionId = await liveSession();
    sendBackchannelLogout(env, ctx, [{ sessionId, userId: "user-1" }]);
    expect(pending).toHaveLength(1);
    expect(calls).toHaveLength(0);
    await reached(2);
    await settled();
  });

  it("abandons a fetch that never resolves at 5 s, retries once after 1 s, and records the failure once per client", async () => {
    answer = hang;
    sendBackchannelLogout(env, ctx, [
      { sessionId: await liveSession(), userId: "user-1" },
    ]);
    await reached(2);
    expect(calls).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(4999);
    expect(
      calls.every((call) => !(call.init.signal as AbortSignal).aborted),
    ).toBe(true);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    expect(
      calls.every((call) => (call.init.signal as AbortSignal).aborted),
    ).toBe(true);

    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    await reached(4);
    expect(calls).toHaveLength(4);
    expect(failures()).toHaveLength(0);

    await vi.advanceTimersByTimeAsync(5000);
    await settled();
    expect(calls).toHaveLength(4);
    expect(failures()).toHaveLength(2);
  });

  it("retries a 500 once and then records the failure, with the client and no token", async () => {
    answer = async () => new Response("down", { status: 500 });
    sendBackchannelLogout(env, ctx, [
      { sessionId: await liveSession(), userId: "user-1" },
    ]);
    await reached(2);
    await vi.advanceTimersByTimeAsync(999);
    expect(calls).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(1);
    await reached(4);
    await settled();

    expect(calls).toHaveLength(4);
    const rows = failures();
    expect(rows).toHaveLength(2);
    const metadata = rows.map(
      (row) => JSON.parse(row.metadata_json ?? "{}") as Record<string, unknown>,
    );
    expect(metadata.map((row) => row.clientId).sort()).toEqual([
      "docs",
      "notes",
    ]);
    for (const row of rows) {
      expect(row.user_id).toBe("user-1");
    }
    const written = JSON.stringify(rows);
    for (const call of calls) {
      expect(written).not.toContain(tokenIn(call));
    }
    expect(written).not.toContain("logout_token");
  });

  it("stops after a 500 followed by a 200, and records nothing", async () => {
    let attempts = 0;
    answer = async () =>
      new Response(null, { status: attempts++ < 2 ? 500 : 200 });
    sendBackchannelLogout(env, ctx, [
      { sessionId: await liveSession(), userId: "user-1" },
    ]);
    await reached(2);
    await vi.advanceTimersByTimeAsync(1000);
    await reached(4);
    await settled();
    expect(calls).toHaveLength(4);
    expect(failures()).toHaveLength(0);
  });

  it("stops at the first answer in 2xx, 204 included", async () => {
    answer = async () => new Response(null, { status: 204 });
    sendBackchannelLogout(env, ctx, [
      { sessionId: await liveSession(), userId: "user-1" },
    ]);
    await reached(2);
    await settled();
    expect(calls).toHaveLength(2);
    expect(failures()).toHaveLength(0);
  });

  it("treats a redirect as a failure and never follows it", async () => {
    answer = async () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://169.254.169.254/" },
      });
    sendBackchannelLogout(env, ctx, [
      { sessionId: await liveSession(), userId: "user-1" },
    ]);
    await reached(2);
    await vi.advanceTimersByTimeAsync(1000);
    await reached(4);
    await settled();
    expect(calls.every((call) => call.url !== "http://169.254.169.254/")).toBe(
      true,
    );
    expect(failures()).toHaveLength(2);
  });

  it("retries a network error, then records it", async () => {
    answer = async () => {
      throw new TypeError("fetch failed");
    };
    sendBackchannelLogout(env, ctx, [
      { sessionId: await liveSession(), userId: "user-1" },
    ]);
    await reached(2);
    await vi.advanceTimersByTimeAsync(1000);
    await reached(4);
    await settled();
    expect(calls).toHaveLength(4);
    expect(failures()).toHaveLength(2);
  });

  it("lets one client's failure leave another's delivery alone", async () => {
    answer = async (call) =>
      new Response(null, { status: call.url === DOCS_HOOK ? 500 : 200 });
    sendBackchannelLogout(env, ctx, [
      { sessionId: await liveSession(), userId: "user-1" },
    ]);
    await reached(2);
    await vi.advanceTimersByTimeAsync(1000);
    await reached(3);
    await settled();
    expect(calls.filter((call) => call.url === NOTES_HOOK)).toHaveLength(1);
    expect(calls.filter((call) => call.url === DOCS_HOOK)).toHaveLength(2);
    expect(failures()).toHaveLength(1);
  });

  it("never throws into waitUntil when the signing key is missing, and tells nobody", async () => {
    const lines: unknown[][] = [];
    const spy = vi
      .spyOn(console, "error")
      .mockImplementation((...args: unknown[]) => {
        lines.push(args);
      });
    sendBackchannelLogout(
      { ...env, OIDC_KEY_A: undefined } as unknown as Env,
      ctx,
      [{ sessionId: await liveSession(), userId: "user-1" }],
    );
    const results = await Promise.allSettled(pending);
    spy.mockRestore();
    expect(results.every((result) => result.status === "fulfilled")).toBe(true);
    expect(calls).toHaveLength(0);
    expect(JSON.stringify(lines)).not.toContain(signingKey);
  });
});

describe("a crowd of clients", () => {
  const CROWD = ["c1", "c2", "c3", "c4", "c5"];

  beforeEach(async () => {
    for (const id of CROWD) {
      seedClient(db, {
        id,
        redirectUris: [`https://${id}.product.test/cb`],
        firstParty: false,
        backchannelLogoutUri: `https://${id}.product.test/hook`,
      });
      await recordGrant(env, "user-1", id, `pairwise-${id}`, ["openid"]);
    }
  });

  function watched() {
    const state = {
      inFlight: 0,
      peak: 0,
      finish: [] as Array<(response: Response) => void>,
    };
    answer = (call) =>
      new Promise((resolve, reject) => {
        state.inFlight += 1;
        state.peak = Math.max(state.peak, state.inFlight);
        state.finish.push((response) => {
          state.inFlight -= 1;
          resolve(response);
        });
        (call.init.signal as AbortSignal).addEventListener("abort", () => {
          state.inFlight -= 1;
          reject(new DOMException("The operation was aborted.", "AbortError"));
        });
      });
    return state;
  }

  const aborted = (call: Call | undefined) =>
    (call?.init.signal as AbortSignal).aborted;

  it("has six deliveries in flight and no more, and starts the seventh when one has finished", async () => {
    const state = watched();
    const sessionId = await liveSession("notes", "docs", ...CROWD);
    sendBackchannelLogout(env, ctx, [{ sessionId, userId: "user-1" }]);
    await reached(6);
    await vi.advanceTimersByTimeAsync(2999);
    expect(calls).toHaveLength(6);

    await vi.advanceTimersByTimeAsync(1);
    state.finish[0]?.(new Response(null, { status: 200 }));
    await reached(7);
    expect(calls).toHaveLength(7);
    expect(state.inFlight).toBe(6);
    expect(new Set(calls.slice(0, 7).map((call) => call.url)).size).toBe(7);

    await vi.advanceTimersByTimeAsync(2000);
    expect(calls.slice(1, 6).every(aborted)).toBe(true);
    expect(aborted(calls[6])).toBe(false);

    await vi.advanceTimersByTimeAsync(2999);
    expect(aborted(calls[6])).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(aborted(calls[6])).toBe(true);

    await vi.advanceTimersByTimeAsync(20000);
    await settled();
    expect(state.peak).toBe(6);
    expect(failures()).toHaveLength(6);
  });

  it("makes the retries wait for a place as well", async () => {
    const state = watched();
    const sessionId = await liveSession("notes", "docs", ...CROWD);
    sendBackchannelLogout(env, ctx, [{ sessionId, userId: "user-1" }]);
    await reached(6);
    await vi.advanceTimersByTimeAsync(5000);
    await reached(7);
    await vi.advanceTimersByTimeAsync(1000);
    for (let round = 0; round < 6; round += 1) {
      await vi.advanceTimersByTimeAsync(5000);
    }
    await settled();
    expect(calls).toHaveLength(14);
    expect(state.peak).toBe(6);
    expect(failures()).toHaveLength(7);
  });
});

describe("an account that is being deleted", () => {
  it("signs its tokens while the grants still exist, delivers after the user is gone, and records a failure without the user", async () => {
    const sessionId = await liveSession();
    const deliveries = await prepareBackchannelLogout(env, [
      { sessionId, userId: "user-1" },
    ]);
    expect(deliveries).toHaveLength(2);

    db.sqlite.prepare("DELETE FROM users WHERE id = 'user-1'").run();
    expect(
      db.sqlite.prepare("SELECT COUNT(*) AS n FROM oauth_grants").get(),
    ).toEqual({ n: 0 });

    answer = async (call) =>
      new Response(null, { status: call.url === DOCS_HOOK ? 500 : 200 });
    deliverBackchannelLogout(env, ctx, deliveries);
    await reached(2);
    await vi.advanceTimersByTimeAsync(1000);
    await reached(3);
    await settled();

    const jwks = createLocalJWKSet(await publicJwks(env));
    const { payload } = await jwtVerify(tokenIn(callTo(NOTES_HOOK)), jwks, {
      audience: "notes",
    });
    expect(payload.sub).toBe("user-1");
    expect(decodeProtectedHeader(tokenIn(callTo(NOTES_HOOK))).typ).toBe(
      "logout+jwt",
    );
    const rows = failures();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.user_id).toBeNull();
    expect(JSON.parse(rows[0]?.metadata_json ?? "{}")).toMatchObject({
      clientId: "docs",
    });
  });
});
