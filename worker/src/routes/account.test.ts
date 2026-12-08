import { beforeEach, describe, expect, it, vi } from "vitest";

import app from "../app";
import type { Env } from "../env";
import { SESSION_COOKIE } from "../lib/config";
import { hashAuthVerifier, hashToken } from "../lib/crypto";
import { putEphemeral } from "../lib/ephemeral";
import { createSession } from "../lib/session";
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

async function get(path: string, cookie?: string, ip = "203.0.113.9") {
  return app.request(
    new Request(`${ORIGIN}${path}`, {
      headers: {
        "cf-connecting-ip": ip,
        ...(cookie ? { cookie } : {}),
      },
    }),
    undefined,
    env,
  );
}

describe("checking a username before registering", () => {
  beforeEach(() => {
    seedUser(db, { id: "u1", email: "ana@product.test", username: "ana" });
  });

  it("says a free name is available", async () => {
    const response = await get("/api/username?name=bo_2");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ available: true });
  });

  it("says a taken name is not, however it is cased or spaced", async () => {
    for (const name of ["ana", "ANA", "%20Ana%20"]) {
      const response = await get(`/api/username?name=${name}`);
      expect(await response.json(), name).toEqual({ available: false });
    }
  });

  it.each([
    ["too short", "an"],
    ["too long", "a".repeat(21)],
    ["a dash", "an-a"],
    ["a space inside", "an%20a"],
    ["nothing", ""],
    ["a reserved name", "pawl"],
  ])("answers 400 with the reason for %s", async (_label, name) => {
    const response = await get(`/api/username?name=${name}`);
    expect(response.status).toBe(400);
    const body = (await response.json()) as { code: string; message: string };
    expect(body.code).toBe("invalid_input");
    expect(body.message.length).toBeGreaterThan(10);
  });

  it("answers 400 when no name is given at all", async () => {
    expect((await get("/api/username")).status).toBe(400);
  });

  it("says why a reserved name is refused, as the register route does", async () => {
    const response = await get("/api/username?name=pawl");
    expect(await response.json()).toMatchObject({
      message: "This username is reserved.",
    });
  });

  it("answers thirty calls a minute from one address and then rests", async () => {
    for (let call = 1; call <= 30; call += 1) {
      expect((await get("/api/username?name=free")).status, `${call}`).toBe(
        200,
      );
    }
    const refused = await get("/api/username?name=free");
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(await refused.json()).toMatchObject({ code: "rate_limited" });
  });

  it("counts an invalid name against the limit too", async () => {
    for (let call = 1; call <= 30; call += 1) await get("/api/username?name=a");
    expect((await get("/api/username?name=free")).status).toBe(429);
  });

  it("counts each address apart", async () => {
    for (let call = 1; call <= 31; call += 1) {
      await get("/api/username?name=free", undefined, "203.0.113.9");
    }
    expect(
      (await get("/api/username?name=free", undefined, "203.0.113.10")).status,
    ).toBe(200);
  });
});

describe("a person's recent sign-ins", () => {
  const SIGN_IN_TYPES = [
    "login_succeeded",
    "otp_login_succeeded",
    "passkey_sign_in",
    "oauth_google_succeeded",
    "oauth_github_succeeded",
  ];

  async function cookieOf(userId: string): Promise<string> {
    const row = db.sqlite
      .prepare("SELECT email, username, role FROM users WHERE id = ?")
      .get(userId) as {
      email: string;
      username: string | null;
      role: "USER";
    };
    const { token } = await createSession(env, { id: userId, ...row }, 1);
    return `${SESSION_COOKIE}=${token}`;
  }

  function event(
    userId: string,
    type: string,
    age: string,
    place: string | null = null,
  ): void {
    db.sqlite
      .prepare(
        `INSERT INTO auth_events (id, user_id, event_type, created_at, metadata_json)
         VALUES (?, ?, ?, datetime('now', ?), ?)`,
      )
      .run(
        crypto.randomUUID(),
        userId,
        type,
        age,
        place === null ? null : JSON.stringify({ place }),
      );
  }

  function events(count: number, userId = "u1", type = "login_succeeded") {
    for (let at = count; at >= 1; at -= 1) event(userId, type, `-${at} hours`);
  }

  async function list(page?: number, userId = "u1") {
    const response = await get(
      `/api/account/sign-ins${page === undefined ? "" : `?page=${page}`}`,
      await cookieOf(userId),
    );
    expect(response.status).toBe(200);
    return (await response.json()) as {
      signIns: Array<{
        rev: string;
        place: string | null;
        method: string;
        at: string;
      }>;
      more: boolean;
    };
  }

  beforeEach(() => {
    seedUser(db, { id: "u1", email: "ana@product.test", username: "ana" });
    seedUser(db, { id: "u2", email: "bo@product.test", username: "bo" });
  });

  it("needs a session", async () => {
    const response = await get("/api/account/sign-ins");
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "unauthorized" });
  });

  it("is empty for someone who has never signed in", async () => {
    expect(await list()).toEqual({ signIns: [], more: false });
  });

  it("gives each row its revision, place, way in and time, newest first", async () => {
    event("u1", "login_succeeded", "-3 days", "Jakarta, ID");
    event("u1", "passkey_sign_in", "-2 days");
    event("u1", "oauth_github_succeeded", "-1 days", "Bandung, ID");
    const { signIns, more } = await list();
    expect(more).toBe(false);
    expect(
      signIns.map(({ rev, place, method }) => ({ rev, place, method })),
    ).toEqual([
      { rev: "C", place: "Bandung, ID", method: "github" },
      { rev: "B", place: null, method: "passkey" },
      { rev: "A", place: "Jakarta, ID", method: "password" },
    ]);
    for (const row of signIns) {
      expect(Object.keys(row).sort()).toEqual(["at", "method", "place", "rev"]);
      expect(new Date(row.at).toISOString()).toBe(row.at);
    }
    expect(Date.parse(signIns[0]!.at)).toBeGreaterThan(
      Date.parse(signIns[2]!.at),
    );
  });

  it("names the way in for every kind of sign-in", async () => {
    SIGN_IN_TYPES.forEach((type, index) =>
      event("u1", type, `-${index + 1} days`),
    );
    const { signIns } = await list();
    expect(signIns.map((row) => row.method).reverse()).toEqual([
      "github",
      "google",
      "passkey",
      "code",
      "password",
    ]);
  });

  it("reads the time as UTC", async () => {
    db.sqlite
      .prepare(
        `INSERT INTO auth_events (id, user_id, event_type, created_at)
         VALUES ('e1', 'u1', 'login_succeeded', '2026-12-06 09:12:30')`,
      )
      .run();
    expect((await list()).signIns[0]?.at).toBe("2026-12-06T09:12:30.000Z");
  });

  it("gives ten to a page and says whether another follows", async () => {
    events(25);
    const first = await list();
    const second = await list(2);
    const third = await list(3);
    expect(first.signIns.map((row) => row.rev).join("")).toBe("YXWVUTSRQP");
    expect(second.signIns.map((row) => row.rev).join("")).toBe("ONMLKJIHGF");
    expect(third.signIns.map((row) => row.rev).join("")).toBe("EDCBA");
    expect([first.more, second.more, third.more]).toEqual([true, true, false]);
    expect((await list(4)).signIns).toEqual([]);
  });

  it("is not more after exactly a full page", async () => {
    events(10);
    expect(await list()).toMatchObject({ more: false });
    expect((await list()).signIns).toHaveLength(10);
  });

  it("goes on with AA after Z, counting from the oldest", async () => {
    events(28);
    const { signIns } = await list();
    expect(signIns.map((row) => row.rev)).toEqual([
      "AB",
      "AA",
      "Z",
      "Y",
      "X",
      "W",
      "V",
      "U",
      "T",
      "S",
    ]);
    const last = await list(3);
    expect(last.signIns.map((row) => row.rev)).toEqual([
      "H",
      "G",
      "F",
      "E",
      "D",
      "C",
      "B",
      "A",
    ]);
  });

  it("goes on to AZ and BA", async () => {
    events(54);
    const first = (await list()).signIns.map((row) => row.rev);
    expect(first[0]).toBe("BB");
    expect(first[1]).toBe("BA");
    expect(first[2]).toBe("AZ");
  });

  it("leaves out sign-ins older than ninety days and counts from the oldest it keeps", async () => {
    event("u1", "login_succeeded", "-120 days");
    event("u1", "login_succeeded", "-91 days");
    event("u1", "passkey_sign_in", "-89 days");
    event("u1", "login_succeeded", "-1 days");
    const { signIns } = await list();
    expect(signIns.map((row) => [row.rev, row.method])).toEqual([
      ["B", "password"],
      ["A", "passkey"],
    ]);
  });

  it("leaves out what is not a sign-in", async () => {
    event("u1", "login_failed", "-3 hours");
    event("u1", "passkey_added", "-2 hours");
    event("u1", "logout", "-1 hours");
    event("u1", "session_confirmed", "-1 hours");
    event("u1", "error", "-1 hours");
    event("u1", "passkey_sign_in", "-30 minutes");
    expect((await list()).signIns.map((row) => row.rev)).toEqual(["A"]);
  });

  it("shows only the caller's own", async () => {
    events(3, "u2", "oauth_google_succeeded");
    event("u1", "login_succeeded", "-1 hours");
    const own = await list(undefined, "u1");
    expect(own.signIns).toHaveLength(1);
    expect(own.signIns[0]).toMatchObject({ rev: "A", method: "password" });
    expect((await list(undefined, "u2")).signIns).toHaveLength(3);
  });

  it("takes no person from the request", async () => {
    events(2, "u2");
    const response = await get(
      "/api/account/sign-ins?user=u2&userId=u2&user_id=u2",
      await cookieOf("u1"),
    );
    expect(await response.json()).toEqual({ signIns: [], more: false });
  });

  it.each(["0", "-1", "abc", "1.5", "", "2e1", "10001"])(
    "answers 400 for page %j",
    async (page) => {
      const response = await get(
        `/api/account/sign-ins?page=${page}`,
        await cookieOf("u1"),
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: "invalid_input" });
    },
  );

  it("forgets a sign-in past ninety days once the person signs in again", async () => {
    event("u1", "login_succeeded", "-100 days");
    event("u1", "login_succeeded", "-2 days");
    const user = db.sqlite
      .prepare("SELECT 1 FROM auth_events WHERE user_id = 'u1'")
      .all();
    expect(user).toHaveLength(2);
    const verifier = "v".repeat(43);
    db.sqlite
      .prepare(
        "INSERT INTO passwords (user_id, kdf_salt, verifier_hash) VALUES ('u1', 's', ?)",
      )
      .run(await hashAuthVerifier(verifier));
    const signedIn = await post("/api/login", {
      email: "ana@product.test",
      authVerifier: verifier,
    });
    expect(signedIn.status).toBe(200);
    const left = db.sqlite
      .prepare(
        "SELECT event_type FROM auth_events WHERE user_id = 'u1' ORDER BY rowid",
      )
      .all();
    expect(left).toHaveLength(2);
    expect((await list()).signIns.map((row) => row.rev)).toEqual(["B", "A"]);
  });
});
