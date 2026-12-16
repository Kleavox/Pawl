import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";

import type { Env } from "../env";
import { SESSION_COOKIE } from "../lib/config";
import { confirmSession, createSession } from "../lib/session";
import { verifyClientSecret } from "../oidc/clients";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";
import { registerRegistryRoutes } from "./registry";
import type { AppEnv } from "./shared";

const ORIGIN = "https://pawl.product.test";
const BASE = `${ORIGIN}/api/registry/clients`;

let db: TestDb;
let env: Env;
let app: Hono<AppEnv>;

async function cookieFor(role: "ADMIN" | "USER"): Promise<string> {
  const { token, session } = await createSession(
    env,
    { id: `${role}-1`, email: `${role}@product.test`, username: role, role },
    1,
  );
  await confirmSession(env, session.sessionId, Date.now(), "code");
  return `${SESSION_COOKIE}=${token}`;
}

const NEW_CLIENT = {
  name: "Notes",
  homepage: "https://notes.example.test",
  redirectUris: ["https://notes.example.test/callback"],
  postLogoutRedirectUris: ["https://notes.example.test/"],
  backchannelLogoutUri: "https://notes.example.test/backchannel",
  confidential: true,
  trust: "outside",
  allowedScopes: ["openid", "email", "profile"],
};

function call(
  cookie: string | null,
  method: string,
  path = "",
  body?: unknown,
) {
  return app.request(
    `${BASE}${path}`,
    {
      method,
      headers: {
        ...(cookie ? { cookie } : {}),
        "content-type": "application/json",
      },
      ...(body === undefined || method === "GET"
        ? {}
        : { body: JSON.stringify(body) }),
    },
    env,
  );
}

async function register(body: unknown = NEW_CLIENT): Promise<{
  client: { id: string; pkceExemptUntil: string | null };
  secret: string | null;
}> {
  const response = await call(await cookieFor("ADMIN"), "POST", "", body);
  expect(response.status).toBe(201);
  return (await response.json()) as {
    client: { id: string; pkceExemptUntil: string | null };
    secret: null;
  };
}

beforeEach(() => {
  db = migratedDb();
  seedUser(db, { id: "ADMIN-1", email: "ADMIN@product.test", role: "ADMIN" });
  seedUser(db, { id: "USER-1", email: "USER@product.test" });
  env = {
    ENVIRONMENT: "production",
    IP_HASH_SECRET: "test-hash-secret",
    PUBLIC_ORIGIN: ORIGIN,
    ROOT_DOMAIN: "product.test",
    DB: db.DB,
  } as unknown as Env;
  app = new Hono<AppEnv>();
  registerRegistryRoutes(app);
});

describe("the client registry, for the owner", () => {
  it("registers a client, shows its secret once and lists it without the secret", async () => {
    const { client, secret } = await register();
    expect(client).toMatchObject({ trust: "outside", name: "Notes" });
    expect(client.id).toMatch(/^[a-z2-7]{12}$/u);
    expect(secret).not.toBeNull();
    expect(await verifyClientSecret(env, client.id, secret!)).toBe(true);

    const listed = await call(await cookieFor("ADMIN"), "GET");
    expect(listed.status).toBe(200);
    expect(listed.headers.get("cache-control")).toBe("no-store");
    const text = await listed.text();
    expect(text).not.toContain(secret);
    expect(JSON.parse(text)).toEqual({
      clients: [expect.objectContaining({ id: client.id, name: "Notes" })],
    });
  });

  it("lets the owner register a first-party client and a public one", async () => {
    const own = await register({ ...NEW_CLIENT, trust: "first_party" });
    expect(own.client).toMatchObject({ trust: "first_party" });
    const spa = await register({ ...NEW_CLIENT, confidential: false });
    expect(spa.secret).toBeNull();
  });

  it("defaults to an outside, confidential client", async () => {
    const { client, secret } = await register({
      name: "Bare",
      redirectUris: ["https://bare.example.test/cb"],
    });
    expect(client).toMatchObject({
      trust: "outside",
      confidential: true,
      homepage: null,
      postLogoutRedirectUris: [],
      backchannelLogoutUri: null,
      allowedScopes: ["openid", "email", "profile"],
    });
    expect(secret).not.toBeNull();
  });

  it("accepts testSuite on registration and returns pkceExemptUntil", async () => {
    const before = Date.now();
    const { client } = await register({ ...NEW_CLIENT, testSuite: true });
    const week = 7 * 24 * 3600 * 1000;
    const until = Date.parse(client.pkceExemptUntil ?? "");
    expect(until).toBeGreaterThanOrEqual(before + week);
    expect(until).toBeLessThanOrEqual(Date.now() + week);

    const listed = (await (
      await call(await cookieFor("ADMIN"), "GET")
    ).json()) as { clients: { id: string }[] };
    expect(listed.clients).toEqual([
      expect.objectContaining({
        id: client.id,
        pkceExemptUntil: client.pkceExemptUntil,
      }),
    ]);

    const plain = await register();
    expect(plain.client.pkceExemptUntil).toBeNull();
    const audited = db.sqlite
      .prepare("SELECT metadata_json FROM auth_events WHERE event_type = ?")
      .all("client_registered") as { metadata_json: string }[];
    expect(
      audited.map((row) => JSON.parse(row.metadata_json).testSuite as unknown),
    ).toEqual([true, false]);
  });

  it("refuses testSuite on a first-party or a public client with the registry's message", async () => {
    const cookie = await cookieFor("ADMIN");
    for (const other of [{ trust: "first_party" }, { confidential: false }]) {
      const response = await call(cookie, "POST", "", {
        ...NEW_CLIENT,
        ...other,
        testSuite: true,
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code: "invalid_input",
        message:
          "Only an outside, confidential client can be a test-suite client.",
      });
    }
    expect(
      db.sqlite.prepare("SELECT COUNT(*) AS n FROM oauth_clients").get(),
    ).toEqual({ n: 0 });
  });

  it("refuses testSuite in a change", async () => {
    const marked = await register({ ...NEW_CLIENT, testSuite: true });
    const plain = await register();
    const cookie = await cookieFor("ADMIN");
    for (const { id } of [marked.client, plain.client]) {
      for (const testSuite of [true, false]) {
        const response = await call(cookie, "PATCH", `/${id}`, { testSuite });
        expect(response.status).toBe(400);
        expect(await response.json()).toMatchObject({
          code: "invalid_input",
          message:
            "A test-suite mark is set at registration and cannot change.",
        });
      }
    }
    expect(
      db.sqlite
        .prepare("SELECT pkce_exempt_until FROM oauth_clients WHERE id = ?")
        .get(marked.client.id),
    ).toEqual({ pkce_exempt_until: marked.client.pkceExemptUntil });
    expect(
      db.sqlite
        .prepare("SELECT pkce_exempt_until FROM oauth_clients WHERE id = ?")
        .get(plain.client.id),
    ).toEqual({ pkce_exempt_until: null });
  });

  it("registers, lists and changes the rule and the list of who is let in", async () => {
    const cookie = await cookieFor("ADMIN");
    const bare = await register();
    expect(bare.client).toMatchObject({
      access: "everyone",
      allowedEmails: [],
    });

    const listed = await register({
      ...NEW_CLIENT,
      access: "listed",
      allowedEmails: [" Ana@Product.Test ", "@Team.Test", "ana@product.test"],
    });
    expect(listed.client).toMatchObject({
      access: "listed",
      allowedEmails: ["ana@product.test", "@team.test"],
    });
    const owner = await register({ ...NEW_CLIENT, access: "owner" });
    expect(owner.client).toMatchObject({ access: "owner", allowedEmails: [] });

    const all = (await (await call(cookie, "GET")).json()) as {
      clients: { id: string; access: string; allowedEmails: string[] }[];
    };
    expect(
      all.clients.map(({ id, access, allowedEmails }) => ({
        id,
        access,
        allowedEmails,
      })),
    ).toEqual([
      { id: bare.client.id, access: "everyone", allowedEmails: [] },
      {
        id: listed.client.id,
        access: "listed",
        allowedEmails: ["ana@product.test", "@team.test"],
      },
      { id: owner.client.id, access: "owner", allowedEmails: [] },
    ]);

    const changed = await call(cookie, "PATCH", `/${bare.client.id}`, {
      access: "listed",
      allowedEmails: ["bo@product.test"],
    });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({
      client: { access: "listed", allowedEmails: ["bo@product.test"] },
    });
    const widened = await call(cookie, "PATCH", `/${bare.client.id}`, {
      access: "everyone",
    });
    expect(widened.status).toBe(200);
    expect(await widened.json()).toMatchObject({
      client: { access: "everyone", allowedEmails: [] },
    });
    const audited = db.sqlite
      .prepare("SELECT metadata_json FROM auth_events WHERE event_type = ?")
      .all("client_updated") as { metadata_json: string }[];
    expect(
      audited.map((row) => JSON.parse(row.metadata_json).fields as unknown),
    ).toEqual([["access", "allowedEmails"], ["access"]]);
  });

  it("registers, lists and changes whether an app requires a passkey", async () => {
    const cookie = await cookieFor("ADMIN");
    expect((await register()).client).toMatchObject({ requirePasskey: false });
    const strict = await register({ ...NEW_CLIENT, requirePasskey: true });
    expect(strict.client).toMatchObject({ requirePasskey: true });
    const off = await call(cookie, "PATCH", `/${strict.client.id}`, {
      requirePasskey: false,
    });
    expect(await off.json()).toMatchObject({
      client: { requirePasskey: false },
    });
    const refused = await call(cookie, "POST", "", {
      ...NEW_CLIENT,
      requirePasskey: "yes",
    });
    expect(refused.status).toBe(400);
  });

  it("does not infer a listed rule from a list", async () => {
    const cookie = await cookieFor("ADMIN");
    const response = await call(cookie, "POST", "", {
      ...NEW_CLIENT,
      allowedEmails: ["ana@product.test"],
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      code: "invalid_input",
      message: "Only a listed rule has an access list.",
    });
  });

  it("refuses a rule or a list it cannot take, with the verbatim messages, and stores nothing", async () => {
    const cookie = await cookieFor("ADMIN");
    const refused = async (extra: Record<string, unknown>) => {
      const response = await call(cookie, "POST", "", {
        ...NEW_CLIENT,
        ...extra,
      });
      expect(response.status).toBe(400);
      const body = (await response.json()) as { code: string; message: string };
      expect(body.code).toBe("invalid_input");
      return body.message;
    };
    expect(await refused({ access: "nobody" })).toBe(
      "Access is everyone, owner or listed.",
    );
    expect(await refused({ access: "listed" })).toBe(
      "An access list needs at least one address or @domain.",
    );
    expect(await refused({ access: "listed", allowedEmails: [""] })).toBe(
      "An access list needs at least one address or @domain.",
    );
    expect(
      await refused({ access: "owner", allowedEmails: ["a@x.test"] }),
    ).toBe("Only a listed rule has an access list.");
    expect(
      await refused({ access: "listed", allowedEmails: ["*@x.test"] }),
    ).toBe("*@x.test is not an email address or an @domain.");
    expect(
      await refused({
        access: "listed",
        allowedEmails: Array.from({ length: 51 }, (_, n) => `p${n}@x.test`),
      }),
    ).toBe("An access list holds at most 50 entries.");
    expect(
      (await call(cookie, "POST", "", { ...NEW_CLIENT, allowedEmails: "a" }))
        .status,
    ).toBe(400);
    expect(
      db.sqlite.prepare("SELECT COUNT(*) AS n FROM oauth_clients").get(),
    ).toEqual({ n: 0 });

    const { client } = await register();
    for (const patch of [
      { access: "listed" },
      { allowedEmails: ["a@x.test"] },
      { access: "nobody" },
    ]) {
      expect((await call(cookie, "PATCH", `/${client.id}`, patch)).status).toBe(
        400,
      );
    }
    expect(
      db.sqlite
        .prepare("SELECT access, allowed_emails FROM oauth_clients")
        .get(),
    ).toEqual({ access: "everyone", allowed_emails: "[]" });
  });

  it("revokes the grants a tightened rule refuses, through the API", async () => {
    const cookie = await cookieFor("ADMIN");
    const { client } = await register();
    seedUser(db, { id: "ana", email: "ana@product.test" });
    seedUser(db, { id: "bo", email: "bo@product.test" });
    for (const user of ["ana", "bo"]) {
      db.sqlite
        .prepare(
          `INSERT INTO oauth_grants (id, user_id, client_id, subject, scopes)
           VALUES (?, ?, ?, ?, '["openid"]')`,
        )
        .run(`g-${user}`, user, client.id, `s-${user}`);
    }
    const response = await call(cookie, "PATCH", `/${client.id}`, {
      access: "listed",
      allowedEmails: ["ana@product.test"],
    });
    expect(response.status).toBe(200);
    expect(
      db.sqlite
        .prepare(
          "SELECT user_id, revoked_at IS NULL AS open FROM oauth_grants ORDER BY user_id",
        )
        .all(),
    ).toEqual([
      { user_id: "ana", open: 1 },
      { user_id: "bo", open: 0 },
    ]);
  });

  it("writes the registration to the audit log without the secret", async () => {
    const { secret } = await register();
    const rows = db.sqlite
      .prepare("SELECT event_type, metadata_json FROM auth_events")
      .all() as { event_type: string; metadata_json: string }[];
    expect(rows.map((row) => row.event_type)).toContain("client_registered");
    expect(JSON.stringify(rows)).not.toContain(secret);
  });

  it("says what is wrong with a client it cannot store", async () => {
    const cookie = await cookieFor("ADMIN");
    const split = await call(cookie, "POST", "", {
      ...NEW_CLIENT,
      redirectUris: [
        "https://notes.example.test/callback",
        "https://other.example.test/callback",
      ],
    });
    expect(split.status).toBe(400);
    expect(((await split.json()) as { message: string }).message).toContain(
      "host",
    );
    const insecure = await call(cookie, "POST", "", {
      ...NEW_CLIENT,
      redirectUris: ["http://example.com/cb"],
    });
    expect(insecure.status).toBe(400);
    const dotted = await call(cookie, "POST", "", {
      ...NEW_CLIENT,
      redirectUris: ["https://notes.example.test./callback"],
    });
    expect(dotted.status).toBe(400);
    const odd = await call(cookie, "POST", "", {
      ...NEW_CLIENT,
      trust: "root",
    });
    expect(odd.status).toBe(400);
    expect((await call(cookie, "POST", "", { name: 1 })).status).toBe(400);
    expect(
      (await (await call(cookie, "GET")).json()) as { clients: unknown[] },
    ).toEqual({ clients: [] });
  });

  it("changes a client and refuses to move it to another host", async () => {
    const { client } = await register();
    const cookie = await cookieFor("ADMIN");
    const changed = await call(cookie, "PATCH", `/${client.id}`, {
      name: "Notes 2",
      redirectUris: ["https://notes.example.test/new"],
    });
    expect(changed.status).toBe(200);
    expect(
      ((await changed.json()) as { client: { name: string } }).client.name,
    ).toBe("Notes 2");
    const moved = await call(cookie, "PATCH", `/${client.id}`, {
      redirectUris: ["https://elsewhere.example.test/new"],
    });
    expect(moved.status).toBe(400);
    const trusted = await call(cookie, "PATCH", `/${client.id}`, {
      trust: "first_party",
    });
    expect(trusted.status).toBe(400);
    expect(
      db.sqlite
        .prepare("SELECT trust FROM oauth_clients WHERE id = ?")
        .get(client.id),
    ).toEqual({ trust: "outside" });
    expect(
      (await call(cookie, "PATCH", "/nothing", { name: "x" })).status,
    ).toBe(404);
    expect(
      (await call(cookie, "PATCH", `/${client.id}`, { sector: "x" })).status,
    ).toBe(400);
  });

  it("disables a client on DELETE", async () => {
    const { client } = await register();
    const cookie = await cookieFor("ADMIN");
    expect((await call(cookie, "DELETE", `/${client.id}`)).status).toBe(204);
    expect(
      ((await (await call(cookie, "GET")).json()) as { clients: unknown[] })
        .clients,
    ).toEqual([]);
    expect(
      db.sqlite
        .prepare("SELECT disabled_at FROM oauth_clients WHERE id = ?")
        .get(client.id),
    ).toEqual({ disabled_at: expect.any(String) as string });
    expect((await call(cookie, "DELETE", `/${client.id}`)).status).toBe(404);
  });

  it("follows the account's role, not the one the session was made with", async () => {
    const promoted = await cookieFor("USER");
    db.sqlite
      .prepare("UPDATE users SET role = 'ADMIN' WHERE id = 'USER-1'")
      .run();
    expect((await call(promoted, "POST", "", NEW_CLIENT)).status).toBe(201);
    const demoted = await cookieFor("ADMIN");
    db.sqlite
      .prepare("UPDATE users SET role = 'USER' WHERE id = 'ADMIN-1'")
      .run();
    expect((await call(demoted, "POST", "", NEW_CLIENT)).status).toBe(403);
  });
});

describe("the client registry, for everyone else", () => {
  it("asks a signed-out person to sign in", async () => {
    for (const [method, path] of [
      ["GET", ""],
      ["POST", ""],
      ["PATCH", "/abc"],
      ["DELETE", "/abc"],
    ] as const) {
      expect((await call(null, method, path, NEW_CLIENT)).status).toBe(401);
    }
  });

  it("refuses a user session on every route and stores nothing", async () => {
    const { client } = await register();
    const user = await cookieFor("USER");
    for (const [method, path] of [
      ["GET", ""],
      ["POST", ""],
      ["PATCH", `/${client.id}`],
      ["DELETE", `/${client.id}`],
    ] as const) {
      expect((await call(user, method, path, NEW_CLIENT)).status).toBe(403);
    }
    const rows = db.sqlite
      .prepare(
        "SELECT COUNT(*) AS n, MIN(name) AS name FROM oauth_clients WHERE disabled_at IS NULL",
      )
      .get();
    expect(rows).toEqual({ n: 1, name: "Notes" });
  });
});
