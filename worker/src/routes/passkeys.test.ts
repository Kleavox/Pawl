import type { ConfirmMethod, Identity } from "@pawl/protocol";
import type {
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  softwareAuthenticator,
  type Algorithm,
  type Authenticator,
  type CeremonyOptions,
} from "../account/authenticator.testkit";
import app from "../app";
import type { Env } from "../env";
import { SESSION_COOKIE } from "../lib/config";
import { hashAuthVerifier, hashToken } from "../lib/crypto";
import { issueOtp } from "../lib/otp";
import { confirmSession, createSession } from "../lib/session";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";

const ORIGIN = "https://pawl.product.test";
const RP_ID = "pawl.product.test";
const VERIFIER = "v".repeat(43);
const START = Date.parse("2026-12-06T00:00:00.000Z");
const MINUTE = 60 * 1000;
const ICLOUD = "fbfc3007-154e-4ecc-8c0b-6e020557d7bd";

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

function limiter(allowed: number) {
  const counts = new Map<string, number>();
  return {
    limit: async ({ key }: { key: string }) => {
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return { success: count <= allowed };
    },
  };
}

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
      body: method === "GET" ? undefined : JSON.stringify(body),
    }),
    undefined,
    env,
    ctx,
  );
}

async function signedIn(
  identity: Identity = OWNER,
  confirmedBy: ConfirmMethod | null = "code",
) {
  const { token, session } = await createSession(
    env,
    identity,
    1,
    undefined,
    confirmedBy ?? undefined,
  );
  return {
    cookie: `${SESSION_COOKIE}=${token}`,
    sessionId: session.sessionId,
  };
}

function at(ms: number): void {
  vi.setSystemTime(START + ms);
}

function cookieOf(response: Response): string {
  const line = response.headers
    .getSetCookie()
    .find((entry) => entry.startsWith(`${SESSION_COOKIE}=`));
  if (!line) throw new Error("no session cookie");
  return line.split(";")[0]!;
}

function hasCookie(response: Response): boolean {
  return response.headers
    .getSetCookie()
    .some((entry) => entry.startsWith(`${SESSION_COOKIE}=`));
}

const ceremony = (extra: Partial<CeremonyOptions> = {}): CeremonyOptions => ({
  origin: ORIGIN,
  rpId: RP_ID,
  ...extra,
});

interface Enrolled {
  authenticator: Authenticator;
  userHandle: string;
}

async function enroll(
  cookie: string,
  algorithm: Algorithm = "ES256",
  aaguid?: string,
  extra: Partial<CeremonyOptions> = {},
): Promise<Enrolled> {
  const authenticator = softwareAuthenticator(algorithm, aaguid);
  const options = (await (
    await send("POST", "/api/passkeys/register/options", cookie)
  ).json()) as PublicKeyCredentialCreationOptionsJSON;
  const response = await send("POST", "/api/passkeys/register/verify", cookie, {
    response: authenticator.register(options, ceremony(extra)),
  });
  expect(response.status).toBe(200);
  return { authenticator, userHandle: options.user.id };
}

async function requestOptions(
  path = "/api/passkeys/authenticate/options",
  cookie: string | null = null,
) {
  const response = await send("POST", path, cookie);
  expect(response.status).toBe(200);
  return (await response.json()) as PublicKeyCredentialRequestOptionsJSON;
}

async function signIn(
  enrolled: Enrolled,
  extra: Partial<CeremonyOptions> & { userHandle?: string | null } = {},
) {
  const options = await requestOptions();
  const { userHandle = enrolled.userHandle, ...rest } = extra;
  return send("POST", "/api/passkeys/authenticate/verify", null, {
    response: enrolled.authenticator.assert(options, {
      ...ceremony(rest),
      userHandle,
    }),
  });
}

function passkeyRow(id: string) {
  return db.sqlite.prepare("SELECT * FROM passkeys WHERE id = ?").get(id) as
    | { sign_count: number; name: string; last_used_at: string | null }
    | undefined;
}

function events(userId: string): string[] {
  return (
    db.sqlite
      .prepare(
        "SELECT event_type FROM auth_events WHERE user_id = ? ORDER BY rowid",
      )
      .all(userId) as Array<{ event_type: string }>
  ).map((row) => row.event_type);
}

function sessionRow(sessionId: string) {
  return db.sqlite
    .prepare("SELECT confirmed_at, confirmed_by FROM sessions WHERE id = ?")
    .get(sessionId) as {
    confirmed_at: string | null;
    confirmed_by: string | null;
  };
}

function setCount(id: string, count: number): void {
  db.sqlite
    .prepare("UPDATE passkeys SET sign_count = ? WHERE id = ?")
    .run(count, id);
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
    OIDC_SUB_SECRET: "s".repeat(32),
    DB: db.DB,
    ASSETS: { fetch: async () => new Response("asset") },
  } as unknown as Env;
  mail = [];
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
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
  vi.restoreAllMocks();
});

describe("asking to sign in with a passkey", () => {
  it("offers any passkey of this host, with the person verified", async () => {
    const options = await requestOptions();
    expect(options.rpId).toBe(RP_ID);
    expect(options.userVerification).toBe("required");
    expect(options.timeout).toBe(60000);
    expect(options.allowCredentials ?? []).toEqual([]);
    expect(Buffer.from(options.challenge, "base64url")).toHaveLength(32);
  });

  it("keeps the hash of the challenge and not the challenge", async () => {
    const options = await requestOptions();
    const rows = db.sqlite
      .prepare("SELECT * FROM webauthn_challenges")
      .all() as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      challenge_hash: await hashToken(options.challenge),
      purpose: "authenticate",
      user_id: null,
      session_id: null,
    });
    expect(JSON.stringify(rows)).not.toContain(options.challenge);
  });

  it("gives every request its own challenge", async () => {
    const first = await requestOptions();
    const second = await requestOptions();
    expect(first.challenge).not.toBe(second.challenge);
  });

  it("rests an address that asks too often, as the other sign-ins do", async () => {
    env.SIGNIN_RATE_LIMIT = limiter(3) as unknown as RateLimit;
    for (let ask = 0; ask < 3; ask += 1) await requestOptions();
    const response = await send(
      "POST",
      "/api/passkeys/authenticate/options",
      null,
    );
    expect(response.status).toBe(429);
  });

  it("asks for the human check when the guard has flagged the caller", async () => {
    env.SIGNIN_TRY_LIMIT = limiter(0) as unknown as RateLimit;
    const response = await send(
      "POST",
      "/api/passkeys/authenticate/options",
      null,
    );
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "challenge_required" });
  });
});

describe("signing in with a passkey", () => {
  it.each<Algorithm>(["ES256", "EdDSA", "RS256"])(
    "registers a %s passkey and signs in with it",
    async (algorithm) => {
      const { cookie } = await signedIn();
      const enrolled = await enroll(cookie, algorithm);

      const response = await signIn(enrolled);
      expect(response.status).toBe(200);
      expect(await response.clone().json()).toMatchObject({
        authenticated: true,
        user: { id: OWNER.id, email: OWNER.email },
        needsSetup: false,
      });

      const session = await send("GET", "/api/session", cookieOf(response));
      expect(await session.json()).toMatchObject({
        authenticated: true,
        user: { id: OWNER.id },
      });
    },
  );

  it("notes the device: a cookie the first time, and a plain email when a new browser follows", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);

    const first = await signIn(enrolled);
    expect(
      first.headers
        .getSetCookie()
        .find((line) => line.startsWith("__Host-device=")),
    ).toMatch(/^__Host-device=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure;/u);
    expect(mail).toEqual([]);

    await signIn(enrolled);
    await vi.waitFor(() => expect(mail).toHaveLength(1));
    expect(mail[0]).toMatchObject({
      to: OWNER.email,
      subject: "New sign-in to your Pawl key",
    });
    expect((mail[0] as { text?: string }).text).toContain("How: Passkey");
  });

  it("makes a session that the passkey itself has confirmed", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    const response = await signIn(enrolled);
    const token = cookieOf(response).split("=")[1]!;
    const row = sessionRow(await hashToken(token));
    expect(row.confirmed_by).toBe("passkey");
    expect(row.confirmed_at).toBe(new Date(START).toISOString());
    const guarded = await send(
      "POST",
      "/api/registry/clients",
      cookieOf(response),
      CLIENT,
    );
    expect(guarded.status).toBe(201);
  });

  it("ends like the other sign-ins: an audit event, the last login, the device cookie", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    const response = await signIn(enrolled);
    expect(events(OWNER.id)).toContain("passkey_sign_in");
    expect(
      db.sqlite
        .prepare("SELECT last_login_at FROM users WHERE id = ?")
        .get(OWNER.id),
    ).not.toEqual({ last_login_at: null });
    expect(
      response.headers
        .getSetCookie()
        .some((line) => line.startsWith("__Host-tags=")),
    ).toBe(true);
  });

  it("tells a new account to pick a username", async () => {
    seedUser(db, { id: "new-1", email: "new@product.test", username: null });
    const { cookie } = await signedIn({
      id: "new-1",
      email: "new@product.test",
      username: null,
      role: "USER",
    });
    const enrolled = await enroll(cookie);
    const response = await signIn(enrolled);
    expect(await response.json()).toMatchObject({ needsSetup: true });
  });

  it("refuses a challenge it has already accepted", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    const options = await requestOptions();
    const assertion = enrolled.authenticator.assert(options, {
      ...ceremony(),
      userHandle: enrolled.userHandle,
    });
    expect(
      (
        await send("POST", "/api/passkeys/authenticate/verify", null, {
          response: assertion,
        })
      ).status,
    ).toBe(200);
    const again = await send(
      "POST",
      "/api/passkeys/authenticate/verify",
      null,
      {
        response: assertion,
      },
    );
    expect(again.status).toBe(401);
    expect(hasCookie(again)).toBe(false);
  });

  it("refuses a challenge nobody issued", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    const response = await send(
      "POST",
      "/api/passkeys/authenticate/verify",
      null,
      {
        response: enrolled.authenticator.assert(
          { challenge: Buffer.alloc(32, 7).toString("base64url") },
          { ...ceremony(), userHandle: enrolled.userHandle },
        ),
      },
    );
    expect(response.status).toBe(401);
  });

  it("holds a challenge for five minutes and not a millisecond more", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);

    const onTime = await requestOptions();
    const late = await requestOptions();
    at(5 * MINUTE);
    const accepted = await send(
      "POST",
      "/api/passkeys/authenticate/verify",
      null,
      {
        response: enrolled.authenticator.assert(onTime, {
          ...ceremony(),
          userHandle: enrolled.userHandle,
        }),
      },
    );
    expect(accepted.status).toBe(200);

    at(5 * MINUTE + 1);
    const refused = await send(
      "POST",
      "/api/passkeys/authenticate/verify",
      null,
      {
        response: enrolled.authenticator.assert(late, {
          ...ceremony(),
          userHandle: enrolled.userHandle,
        }),
      },
    );
    expect(refused.status).toBe(401);
    expect(hasCookie(refused)).toBe(false);
  });

  it("refuses an answer given on another origin", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    for (const origin of [
      "https://evil.example",
      "https://product.test",
      "http://pawl.product.test",
      `${ORIGIN}:8443`,
    ]) {
      const response = await signIn(enrolled, { origin });
      expect(response.status).toBe(401);
      expect(hasCookie(response)).toBe(false);
    }
  });

  it("refuses an answer made for another relying party id", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    for (const rpId of ["product.test", "other.test", "other.product.test"]) {
      const response = await signIn(enrolled, { rpId });
      expect(response.status).toBe(401);
      expect(hasCookie(response)).toBe(false);
    }
  });

  it("refuses an answer where the person was not verified", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    const response = await signIn(enrolled, { userVerified: false });
    expect(response.status).toBe(401);
    expect(hasCookie(response)).toBe(false);
  });

  it.each<Algorithm>(["ES256", "EdDSA", "RS256"])(
    "refuses a %s signature that was tampered with",
    async (algorithm) => {
      const { cookie } = await signedIn();
      const enrolled = await enroll(cookie, algorithm);
      const options = await requestOptions();
      const assertion = enrolled.authenticator.assert(options, {
        ...ceremony(),
        userHandle: enrolled.userHandle,
      });
      const signature = Buffer.from(assertion.response.signature, "base64url");
      signature[signature.length - 1] = signature.at(-1)! ^ 0xff;
      const response = await send(
        "POST",
        "/api/passkeys/authenticate/verify",
        null,
        {
          response: {
            ...assertion,
            response: {
              ...assertion.response,
              signature: signature.toString("base64url"),
            },
          },
        },
      );
      expect(response.status).toBe(401);
      expect(hasCookie(response)).toBe(false);
    },
  );

  it("answers the same for a passkey nobody registered", async () => {
    const stranger = softwareAuthenticator();
    const options = await requestOptions();
    const response = await send(
      "POST",
      "/api/passkeys/authenticate/verify",
      null,
      {
        response: stranger.assert(options, ceremony({})),
      },
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "invalid_passkey" });
  });

  it("will not take a challenge meant for adding a passkey", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    const added = (await (
      await send("POST", "/api/passkeys/register/options", cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    const response = await send(
      "POST",
      "/api/passkeys/authenticate/verify",
      null,
      {
        response: enrolled.authenticator.assert(added, {
          ...ceremony(),
          userHandle: enrolled.userHandle,
        }),
      },
    );
    expect(response.status).toBe(401);
  });

  it("refuses a user handle that is not the passkey owner's", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    const other = await signedIn(OTHER);
    const theirs = await enroll(other.cookie);
    const response = await signIn(enrolled, { userHandle: theirs.userHandle });
    expect(response.status).toBe(401);
    expect(hasCookie(response)).toBe(false);
  });

  it("refuses a sign-in that names no user handle", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    const response = await signIn(enrolled, { userHandle: null });
    expect(response.status).toBe(401);
  });

  it("refuses a disabled account", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    db.sqlite
      .prepare("UPDATE users SET disabled_at = datetime('now') WHERE id = ?")
      .run(OWNER.id);
    const response = await signIn(enrolled, { counter: 7 });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "account_disabled" });
    expect(hasCookie(response)).toBe(false);
    expect(passkeyRow(enrolled.authenticator.credentialId)).toMatchObject({
      sign_count: 0,
      last_used_at: null,
    });
    expect(events(OWNER.id)).not.toContain("passkey_sign_in");
  });

  it("refuses an account whose address was never verified", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    db.sqlite
      .prepare("UPDATE users SET email_verified_at = NULL WHERE id = ?")
      .run(OWNER.id);
    const response = await signIn(enrolled, { counter: 7 });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ code: "email_unverified" });
    expect(hasCookie(response)).toBe(false);
    expect(passkeyRow(enrolled.authenticator.credentialId)).toMatchObject({
      sign_count: 0,
      last_used_at: null,
    });
    expect(events(OWNER.id)).not.toContain("passkey_sign_in");
  });

  it("logs only the kind of a refusal, never the challenge or the origin it names", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    const options = await requestOptions();
    const assertion = enrolled.authenticator.assert(options, {
      ...ceremony({ origin: "https://evil.example" }),
      userHandle: enrolled.userHandle,
    });
    const verify = () =>
      send("POST", "/api/passkeys/authenticate/verify", null, {
        response: assertion,
      });
    expect((await verify()).status).toBe(401);
    expect((await verify()).status).toBe(401);

    const attest = (await (
      await send("POST", "/api/passkeys/register/options", cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    const registered = await send(
      "POST",
      "/api/passkeys/register/verify",
      cookie,
      {
        response: softwareAuthenticator().register(
          attest,
          ceremony({ origin: "https://evil.example" }),
        ),
      },
    );
    expect(registered.status).toBe(400);

    const logged = JSON.stringify(vi.mocked(console.warn).mock.calls);
    expect(logged).toContain("[passkey]");
    expect(logged).toContain("UNEXPECTED_ORIGIN");
    for (const secret of [
      "evil.example",
      options.challenge,
      attest.challenge,
      ORIGIN,
    ]) {
      expect(logged).not.toContain(secret);
    }
  });

  it("does not sign in a passkey that was removed", async () => {
    const { cookie } = await signedIn();
    const first = await enroll(cookie);
    await enroll(cookie);
    const removed = await send(
      "DELETE",
      `/api/passkeys/${first.authenticator.credentialId}`,
      cookie,
    );
    expect(removed.status).toBe(200);
    expect((await signIn(first)).status).toBe(401);
  });
});

describe("a passkey's sign count", () => {
  it("is accepted three times in a row when the passkey reports zero every time", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    for (let use = 0; use < 3; use += 1) {
      const response = await signIn(enrolled, { counter: 0 });
      expect(response.status).toBe(200);
    }
    expect(passkeyRow(enrolled.authenticator.credentialId)).toMatchObject({
      sign_count: 0,
    });
    expect(events(OWNER.id)).not.toContain("passkey_counter_refused");
  });

  it("is refused when a stored five is followed by five", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    const id = enrolled.authenticator.credentialId;
    expect((await signIn(enrolled, { counter: 5 })).status).toBe(200);
    expect(passkeyRow(id)!.sign_count).toBe(5);

    const response = await signIn(enrolled, { counter: 5 });
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "passkey_counter" });
    expect(hasCookie(response)).toBe(false);
    expect(events(OWNER.id)).toContain("passkey_counter_refused");
    expect(passkeyRow(id)!.sign_count).toBe(5);
  });

  it("is refused when it goes backwards or back to zero after it counted", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    setCount(enrolled.authenticator.credentialId, 5);
    for (const counter of [4, 0]) {
      const response = await signIn(enrolled, { counter });
      expect(response.status).toBe(401);
      expect(hasCookie(response)).toBe(false);
    }
  });

  it("is stored when it goes up", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    const id = enrolled.authenticator.credentialId;
    expect((await signIn(enrolled, { counter: 1 })).status).toBe(200);
    expect((await signIn(enrolled, { counter: 9 })).status).toBe(200);
    const row = passkeyRow(id)!;
    expect(row.sign_count).toBe(9);
    expect(row.last_used_at).toBe(new Date(START).toISOString());
  });

  it("starts from the count the passkey reported when it was added", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie, "ES256", undefined, { counter: 3 });
    expect(passkeyRow(enrolled.authenticator.credentialId)!.sign_count).toBe(3);
    expect((await signIn(enrolled, { counter: 3 })).status).toBe(401);
    expect((await signIn(enrolled, { counter: 4 })).status).toBe(200);
  });
});

describe("adding a passkey", () => {
  it("needs a session", async () => {
    for (const path of ["options", "verify"]) {
      const response = await send(
        "POST",
        `/api/passkeys/register/${path}`,
        null,
        { response: {} },
      );
      expect(response.status).toBe(401);
    }
  });

  it("needs the safety catch", async () => {
    const { cookie } = await signedIn(OWNER, null);
    for (const path of ["options", "verify"]) {
      const response = await send(
        "POST",
        `/api/passkeys/register/${path}`,
        cookie,
        { response: {} },
      );
      expect(response.status).toBe(409);
      expect(await response.json()).toMatchObject({
        code: "confirmation_required",
      });
    }
    expect(db.sqlite.prepare("SELECT * FROM passkeys").all()).toEqual([]);
  });

  it.each<[ConfirmMethod, number]>([
    ["password", 409],
    ["google", 409],
    ["github", 409],
    ["code", 200],
    ["passkey", 200],
  ])("with a session confirmed by %s answers %i", async (by, status) => {
    const { cookie } = await signedIn(OWNER, by);
    const response = await send(
      "POST",
      "/api/passkeys/register/options",
      cookie,
    );
    expect(response.status).toBe(status);
  });

  it("asks for a resident, verified, unattested ES256, EdDSA or RS256 key from any authenticator", async () => {
    const { cookie } = await signedIn();
    const options = (await (
      await send("POST", "/api/passkeys/register/options", cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    expect(options.rp).toEqual({ id: RP_ID, name: "Pawl" });
    expect(options.attestation).toBe("none");
    expect(options.authenticatorSelection).toMatchObject({
      residentKey: "required",
      userVerification: "required",
    });
    expect(options.pubKeyCredParams.map((each) => each.alg)).toEqual([
      -7, -8, -257,
    ]);
    expect(options.authenticatorSelection).not.toHaveProperty(
      "authenticatorAttachment",
    );
    expect(options.timeout).toBe(60000);
    expect(options.user.name).toBe(OWNER.email);
  });

  it("gives a person one random handle, never their address or id", async () => {
    const { cookie } = await signedIn();
    const first = (await (
      await send("POST", "/api/passkeys/register/options", cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    const second = (await (
      await send("POST", "/api/passkeys/register/options", cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    expect(second.user.id).toBe(first.user.id);
    expect(Buffer.from(first.user.id, "base64url")).toHaveLength(32);
    expect(first.user.id).not.toContain(OWNER.id);
    expect(Buffer.from(first.user.id, "base64url").toString()).not.toContain(
      "owner",
    );

    const other = await signedIn(OTHER);
    const theirs = (await (
      await send("POST", "/api/passkeys/register/options", other.cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    expect(theirs.user.id).not.toBe(first.user.id);
  });

  it("does not offer the passkeys the person already has to be registered again", async () => {
    const { cookie } = await signedIn();
    const first = await enroll(cookie);
    const options = (await (
      await send("POST", "/api/passkeys/register/options", cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    expect(options.excludeCredentials?.map((each) => each.id)).toEqual([
      first.authenticator.credentialId,
    ]);
  });

  it("names the passkey from its authenticator, and Passkey when it is not known", async () => {
    const { cookie } = await signedIn();
    const known = await enroll(cookie, "ES256", ICLOUD);
    const unknown = await enroll(cookie, "ES256");
    expect(passkeyRow(known.authenticator.credentialId)!.name).toBe(
      "iCloud Keychain",
    );
    expect(passkeyRow(unknown.authenticator.credentialId)!.name).toBe(
      "Passkey",
    );
  });

  it("refuses any other key type", async () => {
    const { cookie } = await signedIn();
    const options = (await (
      await send("POST", "/api/passkeys/register/options", cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    const other = softwareAuthenticator("ES384");
    const response = await send(
      "POST",
      "/api/passkeys/register/verify",
      cookie,
      {
        response: other.register(options, ceremony()),
      },
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid_passkey" });
    expect(db.sqlite.prepare("SELECT * FROM passkeys").all()).toEqual([]);
  });

  it("refuses a registration whose id is not the credential the authenticator made", async () => {
    const { cookie } = await signedIn();
    const options = (await (
      await send("POST", "/api/passkeys/register/options", cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    const made = softwareAuthenticator().register(options, ceremony());
    const forged = Buffer.alloc(32, 9).toString("base64url");
    const response = await send(
      "POST",
      "/api/passkeys/register/verify",
      cookie,
      {
        response: { ...made, id: forged, rawId: forged },
      },
    );
    expect(response.status).toBe(400);
    expect(db.sqlite.prepare("SELECT * FROM passkeys").all()).toEqual([]);
  });

  it("refuses a registration where the person was not verified", async () => {
    const { cookie } = await signedIn();
    const options = (await (
      await send("POST", "/api/passkeys/register/options", cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    const response = await send(
      "POST",
      "/api/passkeys/register/verify",
      cookie,
      {
        response: softwareAuthenticator().register(
          options,
          ceremony({ userVerified: false }),
        ),
      },
    );
    expect(response.status).toBe(400);
    expect(db.sqlite.prepare("SELECT * FROM passkeys").all()).toEqual([]);
  });

  it("refuses a registration from another origin or for another relying party", async () => {
    const { cookie } = await signedIn();
    for (const wrong of [
      { origin: "https://evil.example" },
      { rpId: "other.test" },
      { rpId: "product.test" },
    ]) {
      const options = (await (
        await send("POST", "/api/passkeys/register/options", cookie)
      ).json()) as PublicKeyCredentialCreationOptionsJSON;
      const response = await send(
        "POST",
        "/api/passkeys/register/verify",
        cookie,
        {
          response: softwareAuthenticator().register(options, ceremony(wrong)),
        },
      );
      expect(response.status).toBe(400);
    }
    expect(db.sqlite.prepare("SELECT * FROM passkeys").all()).toEqual([]);
  });

  it("refuses a challenge it has already accepted", async () => {
    const { cookie } = await signedIn();
    const options = (await (
      await send("POST", "/api/passkeys/register/options", cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    const attestation = softwareAuthenticator().register(options, ceremony());
    expect(
      (
        await send("POST", "/api/passkeys/register/verify", cookie, {
          response: attestation,
        })
      ).status,
    ).toBe(200);
    const again = await send("POST", "/api/passkeys/register/verify", cookie, {
      response: attestation,
    });
    expect(again.status).toBe(400);
    expect(db.sqlite.prepare("SELECT * FROM passkeys").all()).toHaveLength(1);
  });

  it("refuses a challenge older than five minutes, though the session confirmed since", async () => {
    const { cookie, sessionId } = await signedIn();
    const options = (await (
      await send("POST", "/api/passkeys/register/options", cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    at(4 * MINUTE);
    await confirmSession(env, sessionId, Date.now(), "code");
    at(5 * MINUTE + 1);
    const response = await send(
      "POST",
      "/api/passkeys/register/verify",
      cookie,
      {
        response: softwareAuthenticator().register(options, ceremony()),
      },
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "invalid_passkey" });
  });

  it("refuses a challenge that was issued to another session", async () => {
    const mine = await signedIn();
    const theirs = await signedIn();
    const options = (await (
      await send("POST", "/api/passkeys/register/options", mine.cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    const response = await send(
      "POST",
      "/api/passkeys/register/verify",
      theirs.cookie,
      { response: softwareAuthenticator().register(options, ceremony()) },
    );
    expect(response.status).toBe(400);
    expect(db.sqlite.prepare("SELECT * FROM passkeys").all()).toEqual([]);
  });

  it("refuses a sign-in challenge", async () => {
    const { cookie } = await signedIn();
    const options = await requestOptions();
    const response = await send(
      "POST",
      "/api/passkeys/register/verify",
      cookie,
      {
        response: softwareAuthenticator().register(options, ceremony()),
      },
    );
    expect(response.status).toBe(400);
  });

  it("does not take a credential that is already registered", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie);
    const other = await signedIn(OTHER);
    const options = (await (
      await send("POST", "/api/passkeys/register/options", other.cookie)
    ).json()) as PublicKeyCredentialCreationOptionsJSON;
    const response = await send(
      "POST",
      "/api/passkeys/register/verify",
      other.cookie,
      { response: enrolled.authenticator.register(options, ceremony()) },
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "passkey_exists" });
    expect(db.sqlite.prepare("SELECT user_id FROM passkeys").all()).toEqual([
      { user_id: OWNER.id },
    ]);
  });

  it("records who added it and which authenticator it is", async () => {
    const { cookie } = await signedIn();
    const enrolled = await enroll(cookie, "ES256", ICLOUD);
    expect(events(OWNER.id)).toContain("passkey_added");
    expect(passkeyRow(enrolled.authenticator.credentialId)).toMatchObject({
      name: "iCloud Keychain",
    });
    expect(
      db.sqlite.prepare("SELECT aaguid, transports FROM passkeys").get(),
    ).toEqual({ aaguid: ICLOUD, transports: '["internal","hybrid"]' });
  });
});

describe("the list of passkeys", () => {
  it("needs a session", async () => {
    expect((await send("GET", "/api/passkeys", null)).status).toBe(401);
  });

  it("shows the person's own, without the key, the count or the handle", async () => {
    const { cookie } = await signedIn();
    const first = await enroll(cookie, "ES256", ICLOUD);
    at(MINUTE);
    const second = await enroll(cookie, "EdDSA");
    await signIn(second);
    const other = await signedIn(OTHER);
    await enroll(other.cookie);

    const response = await send("GET", "/api/passkeys", cookie);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      passkeys: [
        {
          id: first.authenticator.credentialId,
          name: "iCloud Keychain",
          createdAt: new Date(START).toISOString(),
          lastUsedAt: null,
        },
        {
          id: second.authenticator.credentialId,
          name: "Passkey",
          createdAt: new Date(START + MINUTE).toISOString(),
          lastUsedAt: new Date(START + MINUTE).toISOString(),
        },
      ],
    });
  });
});

describe("removing a passkey", () => {
  async function ownerWith(count: number) {
    const { cookie } = await signedIn();
    const passkeys: Enrolled[] = [];
    for (let each = 0; each < count; each += 1) {
      passkeys.push(await enroll(cookie));
    }
    return passkeys;
  }

  async function remove(cookie: string | null, id: string) {
    return send("DELETE", `/api/passkeys/${id}`, cookie);
  }

  it("needs a session", async () => {
    const [only] = await ownerWith(1);
    expect((await remove(null, only!.authenticator.credentialId)).status).toBe(
      401,
    );
  });

  it("lets a person who signed in with a code remove their only passkey", async () => {
    const [only] = await ownerWith(1);
    const code = await issueOtp(env, OWNER.email);
    const login = await send("POST", "/api/auth/otp/verify", null, {
      email: OWNER.email,
      code,
    });
    expect(login.status).toBe(200);
    const response = await remove(
      cookieOf(login),
      only!.authenticator.credentialId,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    expect(passkeyRow(only!.authenticator.credentialId)).toBeUndefined();
    expect(events(OWNER.id)).toContain("passkey_removed");
  });

  it("lets a person remove their only passkey after confirming with it", async () => {
    const [only] = await ownerWith(1);
    const signed = await signIn(only!);
    const response = await remove(
      cookieOf(signed),
      only!.authenticator.credentialId,
    );
    expect(response.status).toBe(200);
    expect(db.sqlite.prepare("SELECT * FROM passkeys").all()).toEqual([]);
  });

  it("removes a passkey when another passkey remains", async () => {
    const [first, second] = await ownerWith(2);
    const signed = await signIn(first!);
    const response = await remove(
      cookieOf(signed),
      first!.authenticator.credentialId,
    );
    expect(response.status).toBe(200);
    expect(passkeyRow(first!.authenticator.credentialId)).toBeUndefined();
    expect(passkeyRow(second!.authenticator.credentialId)).toBeDefined();
    expect(events(OWNER.id)).toContain("passkey_removed");
  });

  it("answers 404 for a passkey that is not the person's", async () => {
    const [mine] = await ownerWith(1);
    const other = await signedIn(OTHER);
    await enroll(other.cookie);
    await enroll(other.cookie);
    const response = await remove(
      other.cookie,
      mine!.authenticator.credentialId,
    );
    expect(response.status).toBe(404);
    expect(passkeyRow(mine!.authenticator.credentialId)).toBeDefined();
  });

  it("answers 404 for a passkey that does not exist", async () => {
    await ownerWith(2);
    const { cookie } = await signedIn(OWNER, "code");
    expect((await remove(cookie, "nothing-here")).status).toBe(404);
  });

  it("asks for a confirmation first, and says which ones count", async () => {
    await ownerWith(2);
    const { cookie } = await signedIn(OWNER, null);
    const [one] = db.sqlite.prepare("SELECT id FROM passkeys").all() as Array<{
      id: string;
    }>;
    const response = await remove(cookie, one!.id);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({
      code: "confirmation_required",
      needs: ["passkey", "code"],
    });
    expect(passkeyRow(one!.id)).toBeDefined();
  });

  it.each<[ConfirmMethod, number]>([
    ["passkey", 200],
    ["code", 200],
    ["password", 409],
    ["google", 409],
    ["github", 409],
  ])("with a session confirmed by %s answers %i", async (by, status) => {
    await ownerWith(2);
    const { cookie } = await signedIn(OWNER, by);
    const [one] = db.sqlite.prepare("SELECT id FROM passkeys").all() as Array<{
      id: string;
    }>;
    const response = await remove(cookie, one!.id);
    expect(response.status).toBe(status);
    if (status === 409) {
      expect(await response.json()).toMatchObject({
        code: "confirmation_required",
        needs: ["passkey", "code"],
      });
    }
  });

  it("will not take a password sign-in alone, and takes it once a code confirms", async () => {
    await ownerWith(2);
    db.sqlite
      .prepare(
        `INSERT INTO passwords (user_id, kdf_salt, verifier_hash)
         VALUES (?, 'salt', ?)`,
      )
      .run(OWNER.id, await hashAuthVerifier(VERIFIER));
    const login = await send("POST", "/api/login", null, {
      email: OWNER.email,
      authVerifier: VERIFIER,
    });
    expect(login.status).toBe(200);
    const cookie = cookieOf(login);
    const [one] = db.sqlite.prepare("SELECT id FROM passkeys").all() as Array<{
      id: string;
    }>;

    expect((await remove(cookie, one!.id)).status).toBe(409);
    expect(
      (await send("POST", "/api/registry/clients", cookie, CLIENT)).status,
    ).toBe(409);

    at(MINUTE);
    expect((await send("POST", "/api/confirm/otp/start", cookie)).status).toBe(
      200,
    );
    const code = />(\d{6})</u.exec(mail.at(-1)!.html)![1]!;
    expect(
      (await send("POST", "/api/confirm/otp/verify", cookie, { code })).status,
    ).toBe(200);
    expect((await remove(cookie, one!.id)).status).toBe(200);
  });

  it("asks again five minutes and a millisecond after the confirmation", async () => {
    const [first] = await ownerWith(2);
    const signed = await signIn(first!);
    const cookie = cookieOf(signed);
    const [one] = db.sqlite.prepare("SELECT id FROM passkeys").all() as Array<{
      id: string;
    }>;
    at(5 * MINUTE + 1);
    expect((await remove(cookie, one!.id)).status).toBe(409);
    at(5 * MINUTE);
    expect((await remove(cookie, one!.id)).status).toBe(200);
  });
});

describe("confirming with a passkey", () => {
  async function ready(by: ConfirmMethod | null = null) {
    const { cookie } = await signedIn(OWNER, "code");
    const enrolled = await enroll(cookie);
    const session = await signedIn(OWNER, by);
    return { enrolled, ...session };
  }

  async function confirmOptions(cookie: string) {
    return requestOptions("/api/confirm/passkey/options", cookie);
  }

  async function confirm(
    cookie: string,
    enrolled: Enrolled,
    options: PublicKeyCredentialRequestOptionsJSON,
    extra: Partial<CeremonyOptions> = {},
  ) {
    return send("POST", "/api/confirm/passkey/verify", cookie, {
      response: enrolled.authenticator.assert(options, {
        ...ceremony(extra),
        userHandle: enrolled.userHandle,
      }),
    });
  }

  it("needs a session", async () => {
    expect(
      (await send("POST", "/api/confirm/passkey/options", null)).status,
    ).toBe(401);
    expect(
      (
        await send("POST", "/api/confirm/passkey/verify", null, {
          response: {},
        })
      ).status,
    ).toBe(401);
  });

  it("offers the person's own passkeys and no other", async () => {
    const { enrolled, cookie } = await ready();
    const other = await signedIn(OTHER);
    await enroll(other.cookie);
    const options = await confirmOptions(cookie);
    expect(options.rpId).toBe(RP_ID);
    expect(options.userVerification).toBe("required");
    expect(options.allowCredentials?.map((each) => each.id)).toEqual([
      enrolled.authenticator.credentialId,
    ]);
  });

  it("has nothing to offer a person without a passkey", async () => {
    const { cookie } = await signedIn(OTHER);
    const response = await send("POST", "/api/confirm/passkey/options", cookie);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code: "no_passkey" });
  });

  it("binds the challenge to the session it was issued to", async () => {
    const { cookie, sessionId } = await ready();
    const options = await confirmOptions(cookie);
    expect(
      db.sqlite
        .prepare(
          "SELECT purpose, user_id, session_id FROM webauthn_challenges ORDER BY rowid",
        )
        .all()
        .at(-1),
    ).toEqual({ purpose: "confirm", user_id: OWNER.id, session_id: sessionId });
    expect(options.challenge).toBeTruthy();
  });

  it("confirms the session, and records that a passkey did", async () => {
    const { enrolled, cookie, sessionId } = await ready();
    expect(
      (await send("POST", "/api/registry/clients", cookie, CLIENT)).status,
    ).toBe(409);

    at(MINUTE);
    const response = await confirm(
      cookie,
      enrolled,
      await confirmOptions(cookie),
    );
    expect(response.status).toBe(200);
    expect(sessionRow(sessionId)).toEqual({
      confirmed_at: new Date(START + MINUTE).toISOString(),
      confirmed_by: "passkey",
    });
    expect(
      (await send("POST", "/api/registry/clients", cookie, CLIENT)).status,
    ).toBe(201);
    expect(events(OWNER.id)).toContain("session_confirmed");
  });

  it("does not unlock another session of the same person", async () => {
    const { enrolled, cookie } = await ready();
    const elsewhere = await signedIn(OWNER, null);
    await confirm(cookie, enrolled, await confirmOptions(cookie));
    expect(sessionRow(elsewhere.sessionId).confirmed_at).toBeNull();
  });

  it("refuses a challenge that another session was given", async () => {
    const { enrolled, cookie } = await ready();
    const elsewhere = await signedIn(OWNER, null);
    const options = await confirmOptions(elsewhere.cookie);
    const response = await confirm(cookie, enrolled, options);
    expect(response.status).toBe(401);
    expect(sessionRow(elsewhere.sessionId).confirmed_at).toBeNull();
  });

  it("refuses a challenge it has already accepted", async () => {
    const { enrolled, cookie } = await ready();
    const options = await confirmOptions(cookie);
    expect((await confirm(cookie, enrolled, options)).status).toBe(200);
    expect((await confirm(cookie, enrolled, options)).status).toBe(401);
  });

  it("refuses a challenge older than five minutes", async () => {
    const { enrolled, cookie, sessionId } = await ready();
    const options = await confirmOptions(cookie);
    at(5 * MINUTE + 1);
    const response = await confirm(cookie, enrolled, options);
    expect(response.status).toBe(401);
    expect(sessionRow(sessionId).confirmed_at).toBeNull();
  });

  it("refuses a sign-in challenge", async () => {
    const { enrolled, cookie } = await ready();
    const options = await requestOptions();
    expect((await confirm(cookie, enrolled, options)).status).toBe(401);
  });

  it("refuses someone else's passkey", async () => {
    const { cookie, sessionId } = await ready();
    const other = await signedIn(OTHER);
    const theirs = await enroll(other.cookie);
    const options = await confirmOptions(cookie);
    const response = await confirm(cookie, theirs, options);
    expect(response.status).toBe(401);
    expect(sessionRow(sessionId).confirmed_at).toBeNull();
  });

  it("refuses the wrong origin, the wrong relying party and an unverified person", async () => {
    const { enrolled, cookie, sessionId } = await ready();
    for (const wrong of [
      { origin: "https://evil.example" },
      { rpId: "other.test" },
      { userVerified: false },
    ]) {
      const options = await confirmOptions(cookie);
      const response = await confirm(cookie, enrolled, options, wrong);
      expect(response.status).toBe(401);
    }
    expect(sessionRow(sessionId).confirmed_at).toBeNull();
  });

  it("applies the sign count rule and records a refusal", async () => {
    const { enrolled, cookie, sessionId } = await ready();
    setCount(enrolled.authenticator.credentialId, 5);
    const response = await confirm(
      cookie,
      enrolled,
      await confirmOptions(cookie),
      { counter: 5 },
    );
    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ code: "passkey_counter" });
    expect(events(OWNER.id)).toContain("passkey_counter_refused");
    expect(sessionRow(sessionId).confirmed_at).toBeNull();
  });

  it("takes a passkey that reports zero every time", async () => {
    const { enrolled, cookie } = await ready();
    for (let use = 0; use < 3; use += 1) {
      const response = await confirm(
        cookie,
        enrolled,
        await confirmOptions(cookie),
      );
      expect(response.status).toBe(200);
    }
  });
});

describe("signing in with a passkey while holding a session", () => {
  function proofOf(sessionId: string) {
    return db.sqlite
      .prepare(
        `SELECT authenticated_at, confirmed_at, confirmed_by
         FROM sessions WHERE id = ?`,
      )
      .get(sessionId) as {
      authenticated_at: string;
      confirmed_at: string | null;
      confirmed_by: string | null;
    };
  }

  function sessionCount(): number {
    return (
      db.sqlite.prepare("SELECT COUNT(*) AS n FROM sessions").get() as {
        n: number;
      }
    ).n;
  }

  async function assertWith(enrolled: Enrolled, cookie: string | null) {
    const options = await requestOptions();
    return send("POST", "/api/passkeys/authenticate/verify", cookie, {
      response: enrolled.authenticator.assert(options, {
        ...ceremony(),
        userHandle: enrolled.userHandle,
      }),
    });
  }

  it("keeps that session, proves it again, confirms it and sets no cookie", async () => {
    const enrolled = await enroll((await signedIn()).cookie);
    const held = await signedIn(OWNER, "google");
    at(5 * MINUTE);

    const response = await assertWith(enrolled, held.cookie);

    expect(response.status).toBe(200);
    expect(hasCookie(response)).toBe(false);
    expect(sessionCount()).toBe(2);
    const stamp = new Date(START + 5 * MINUTE).toISOString();
    expect(proofOf(held.sessionId)).toEqual({
      authenticated_at: stamp,
      confirmed_at: stamp,
      confirmed_by: "passkey",
    });
  });

  it("makes a session of its own for a browser holding another person's", async () => {
    const enrolled = await enroll((await signedIn()).cookie);
    const theirs = await signedIn(OTHER, "google");
    at(5 * MINUTE);

    const response = await assertWith(enrolled, theirs.cookie);

    expect(response.status).toBe(200);
    expect(hasCookie(response)).toBe(true);
    expect(sessionCount()).toBe(3);
    expect(proofOf(theirs.sessionId).authenticated_at).toBe(
      new Date(START).toISOString(),
    );
  });

  it("makes a session for a browser with none", async () => {
    const enrolled = await enroll((await signedIn()).cookie);
    const response = await assertWith(enrolled, null);
    expect(hasCookie(response)).toBe(true);
    expect(sessionCount()).toBe(2);
  });
});
