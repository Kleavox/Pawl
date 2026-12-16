import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { URL } from "node:url";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { hashToken } from "../lib/crypto";
import { createSession } from "../lib/session";
import { findClient, pkceExempt, verifyClientSecret } from "./clients";
import { migratedDb, seedUser, type TestDb } from "./db.testkit";
import { findGrant, recordGrant } from "./grants";
import {
  disableClient,
  getClient,
  InvalidClient,
  listClients,
  normaliseEntries,
  registerClient,
  updateClient,
  type NewClient,
} from "./registry";

const NOTES: NewClient = {
  name: "Notes",
  homepage: "https://notes.example.test",
  redirectUris: ["https://notes.example.test/callback"],
  postLogoutRedirectUris: ["https://notes.example.test/"],
  backchannelLogoutUri: "https://notes.example.test/backchannel",
  confidential: true,
  trust: "outside",
  allowedScopes: ["openid", "email", "profile"],
};

let db: TestDb;
let env: Env;

function count(): number {
  return (
    db.sqlite.prepare("SELECT COUNT(*) AS n FROM oauth_clients").get() as {
      n: number;
    }
  ).n;
}

async function refused(input: Partial<NewClient>): Promise<string> {
  const before = count();
  const error = await registerClient(env, { ...NOTES, ...input }, "owner-1")
    .then(() => null)
    .catch((cause: unknown) => cause);
  expect(error).toBeInstanceOf(InvalidClient);
  expect(count()).toBe(before);
  return (error as InvalidClient).message;
}

beforeEach(() => {
  db = migratedDb();
  seedUser(db, { id: "owner-1", email: "owner@product.test", role: "ADMIN" });
  seedUser(db, { id: "user-1", email: "user@product.test" });
  env = { DB: db.DB } as unknown as Env;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("registerClient", () => {
  it("returns a confidential client's secret once and stores only its hash", async () => {
    const { id, secret } = await registerClient(env, NOTES, "owner-1");
    expect(id).toMatch(/^[a-z2-7]{12}$/u);
    expect(secret).not.toBeNull();
    expect(secret!.length).toBeGreaterThanOrEqual(43);
    expect(await verifyClientSecret(env, id, secret!)).toBe(true);
    expect(await verifyClientSecret(env, id, `${secret}x`)).toBe(false);

    const row = db.sqlite
      .prepare("SELECT * FROM oauth_clients WHERE id = ?")
      .get(id) as Record<string, unknown>;
    expect(row.secret_hash).toBe(await hashToken(secret!));
    expect(JSON.stringify(row)).not.toContain(secret);
    expect(row.created_by).toBe("owner-1");
    expect(row.trust).toBe("outside");
    expect(row.sector).toBe("notes.example.test");
    expect(row.post_logout_redirect_uris).toBe(
      JSON.stringify(NOTES.postLogoutRedirectUris),
    );
    expect(row.backchannel_logout_uri).toBe(NOTES.backchannelLogoutUri);
  });

  it("makes a public client with no secret at all", async () => {
    const { id, secret } = await registerClient(
      env,
      { ...NOTES, confidential: false },
      "owner-1",
    );
    expect(secret).toBeNull();
    const row = db.sqlite
      .prepare("SELECT secret_hash FROM oauth_clients WHERE id = ?")
      .get(id) as { secret_hash: string | null };
    expect(row.secret_hash).toBeNull();
    expect(await verifyClientSecret(env, id, "")).toBe(false);
  });

  it("gives every client its own random id and secret", async () => {
    const first = await registerClient(env, NOTES, "owner-1");
    const second = await registerClient(env, NOTES, "owner-1");
    expect(second.id).not.toBe(first.id);
    expect(second.secret).not.toBe(first.secret);
  });

  it("serves a first-party client as first-party and an outside one as not", async () => {
    const own = await registerClient(
      env,
      { ...NOTES, trust: "first_party" },
      "owner-1",
    );
    const other = await registerClient(env, NOTES, "owner-1");
    expect((await findClient(env, own.id))?.firstParty).toBe(true);
    expect((await findClient(env, other.id))?.firstParty).toBe(false);
  });

  it("takes the pairwise sector from the host of the first redirect address", async () => {
    const { id } = await registerClient(
      env,
      {
        ...NOTES,
        redirectUris: [
          "https://team.cloudflareaccess.com:8443/cdn-cgi/access/callback",
          "https://team.cloudflareaccess.com/other",
        ],
      },
      "owner-1",
    );
    expect((await findClient(env, id))?.sector).toBe(
      "team.cloudflareaccess.com",
    );
  });

  it("refuses redirect addresses on two hosts", async () => {
    await refused({
      redirectUris: [
        "https://notes.example.test/callback",
        "https://other.example.test/callback",
      ],
    });
  });

  it("refuses plain http except on the loopback", async () => {
    await refused({ redirectUris: ["http://example.com/cb"] });
    for (const uri of [
      "http://localhost:3000/cb",
      "http://127.0.0.1:3000/cb",
    ]) {
      const { id } = await registerClient(
        env,
        { ...NOTES, redirectUris: [uri], postLogoutRedirectUris: [] },
        "owner-1",
      );
      expect((await findClient(env, id))?.redirectUris).toEqual([uri]);
    }
  });

  it("refuses a fragment, a wildcard, a relative address and a script", async () => {
    for (const uri of [
      "https://notes.example.test/callback#done",
      "https://notes.example.test/*",
      "/callback",
      "javascript:alert(1)",
      "https://user:pass@notes.example.test/callback",
      "https://notes.example.test./callback",
      "http://localhost./callback",
    ]) {
      await refused({ redirectUris: [uri] });
    }
    await refused({ redirectUris: [] });
  });

  it("holds post-logout addresses to the same rules", async () => {
    await refused({
      postLogoutRedirectUris: ["https://notes.example.test/#x"],
    });
    await refused({ postLogoutRedirectUris: ["http://example.com/out"] });
    await refused({ postLogoutRedirectUris: ["/out"] });
    await refused({ postLogoutRedirectUris: ["https://notes.example.test./"] });
  });

  it("takes a back-channel address on https, or on http://localhost", async () => {
    await refused({ backchannelLogoutUri: "http://notes.example.test/bc" });
    await refused({ backchannelLogoutUri: "http://127.0.0.1:9000/bc" });
    await refused({ backchannelLogoutUri: "https://notes.example.test/bc#x" });
    await refused({ backchannelLogoutUri: "bc" });
    await refused({
      backchannelLogoutUri: "https://user:pass@notes.example.test/bc",
    });
    await refused({ backchannelLogoutUri: "https://notes.example.test./bc" });
    await refused({ backchannelLogoutUri: "http://localhost./bc" });
    for (const uri of [
      "http://localhost:9000/bc",
      "https://notes.example.test/bc",
    ]) {
      const { id } = await registerClient(
        env,
        { ...NOTES, backchannelLogoutUri: uri },
        "owner-1",
      );
      expect((await getClient(env, id))?.backchannelLogoutUri).toBe(uri);
    }
  });

  it("refuses a trust that is neither first_party nor outside", async () => {
    await refused({ trust: "admin" as NewClient["trust"] });
    await refused({ trust: "" as NewClient["trust"] });
  });

  it("refuses a name that is empty, long or not printable, and a homepage that is not a web address", async () => {
    await refused({ name: "  " });
    await refused({ name: "x".repeat(65) });
    await refused({ name: "bell\u0007" });
    await refused({ homepage: "javascript:alert(1)" });
  });

  it("refuses scopes Pawl does not offer, and scopes without openid", async () => {
    await refused({ allowedScopes: ["openid", "admin"] });
    await refused({ allowedScopes: ["email"] });
    await refused({ allowedScopes: [] });
  });

  it("marks a test-suite client exempt for seven days", async () => {
    vi.useFakeTimers({
      now: Date.parse("2026-12-11T10:20:30.000Z"),
      toFake: ["Date"],
    });
    const { id } = await registerClient(
      env,
      { ...NOTES, testSuite: true },
      "owner-1",
    );
    const record = await getClient(env, id);
    expect(record?.pkceExemptUntil).toBe("2026-12-18T10:20:30.000Z");
    expect(Date.parse(record!.pkceExemptUntil!)).toBe(
      Date.parse(record!.createdAt) + 7 * 24 * 3600 * 1000,
    );
    expect((await findClient(env, id))?.pkceExemptUntil).toBe(
      "2026-12-18T10:20:30.000Z",
    );
  });

  it("marks no client exempt unless it asked", async () => {
    const plain = await registerClient(env, NOTES, "owner-1");
    const off = await registerClient(
      env,
      { ...NOTES, testSuite: false },
      "owner-1",
    );
    for (const { id } of [plain, off]) {
      expect((await getClient(env, id))?.pkceExemptUntil).toBeNull();
      expect((await findClient(env, id))?.pkceExemptUntil).toBeNull();
    }
  });

  it("refuses a test-suite mark on a first-party client", async () => {
    expect(await refused({ trust: "first_party", testSuite: true })).toBe(
      "Only an outside, confidential client can be a test-suite client.",
    );
  });

  it("refuses a test-suite mark on a public client", async () => {
    expect(await refused({ confidential: false, testSuite: true })).toBe(
      "Only an outside, confidential client can be a test-suite client.",
    );
  });

  it("leaves existing clients without an exemption", async () => {
    db.sqlite
      .prepare(
        `INSERT INTO oauth_clients
         (id, name, redirect_uris, allowed_scopes, trust, sector, approved_at)
         VALUES ('old', 'Old', '["https://old.example.test/cb"]',
                 '["openid"]', 'outside', 'old.example.test', '2026-10-08')`,
      )
      .run();
    expect((await getClient(env, "old"))?.pkceExemptUntil).toBeNull();
    expect((await findClient(env, "old"))?.pkceExemptUntil).toBeNull();
    expect(pkceExempt((await findClient(env, "old"))!, Date.now())).toBe(false);
  });

  it("adds the column to a client that existed before the migration", () => {
    const sqlite = new DatabaseSync(":memory:");
    const migration = (file: string) =>
      readFileSync(
        new URL(`../../migrations/${file}`, import.meta.url),
        "utf8",
      );
    sqlite.exec(migration("0001_schema.sql"));
    sqlite.exec(
      `INSERT INTO oauth_clients
       (id, name, redirect_uris, allowed_scopes, trust, sector, approved_at)
       VALUES ('old', 'Old', '["https://old.example.test/cb"]',
               '["openid"]', 'outside', 'old.example.test', '2026-10-08')`,
    );
    expect(() =>
      sqlite.prepare("SELECT pkce_exempt_until FROM oauth_clients").get(),
    ).toThrow(/no such column/u);
    sqlite.exec(migration("0002_pkce_exempt.sql"));
    expect(
      sqlite
        .prepare("SELECT id, name, pkce_exempt_until FROM oauth_clients")
        .all(),
    ).toEqual([{ id: "old", name: "Old", pkce_exempt_until: null }]);
  });

  it("gives a client that existed before the migration the rule everyone", () => {
    const sqlite = new DatabaseSync(":memory:");
    const migration = (file: string) =>
      readFileSync(
        new URL(`../../migrations/${file}`, import.meta.url),
        "utf8",
      );
    sqlite.exec(migration("0001_schema.sql"));
    sqlite.exec(
      `INSERT INTO oauth_clients
       (id, name, redirect_uris, allowed_scopes, trust, sector, approved_at)
       VALUES ('old', 'Old', '["https://old.example.test/cb"]',
               '["openid"]', 'outside', 'old.example.test', '2026-10-08')`,
    );
    sqlite.exec(migration("0002_pkce_exempt.sql"));
    expect(
      sqlite.prepare("SELECT access, allowed_emails FROM oauth_clients").all(),
    ).toEqual([{ access: "everyone", allowed_emails: "[]" }]);
  });

  it("holds the access column to the three rules", () => {
    const insert = (id: string, access: string) =>
      db.sqlite
        .prepare(
          `INSERT INTO oauth_clients
           (id, name, redirect_uris, allowed_scopes, trust, sector, access)
           VALUES (?, 'X', '[]', '["openid"]', 'outside', 'x.test', ?)`,
        )
        .run(id, access);
    for (const access of ["everyone", "owner", "listed"]) {
      expect(() => insert(`ok-${access}`, access)).not.toThrow();
    }
    expect(() => insert("bad", "nobody")).toThrow(/CHECK constraint/u);
    expect(() => insert("empty", "")).toThrow(/CHECK constraint/u);
  });

  it("stores the rule and the list a client was registered with, normalised", async () => {
    const { id } = await registerClient(
      env,
      {
        ...NOTES,
        access: "listed",
        allowedEmails: [" Ana@Product.Test ", "@Team.Test"],
      },
      "owner-1",
    );
    expect(
      db.sqlite
        .prepare(
          "SELECT access, allowed_emails FROM oauth_clients WHERE id = ?",
        )
        .get(id),
    ).toEqual({
      access: "listed",
      allowed_emails: '["ana@product.test","@team.test"]',
    });
    expect(await getClient(env, id)).toMatchObject({
      access: "listed",
      allowedEmails: ["ana@product.test", "@team.test"],
    });
    expect(await findClient(env, id)).toMatchObject({
      access: "listed",
      allowedEmails: ["ana@product.test", "@team.test"],
    });
    const owner = await registerClient(
      env,
      { ...NOTES, access: "owner" },
      "owner-1",
    );
    expect(await getClient(env, owner.id)).toMatchObject({
      access: "owner",
      allowedEmails: [],
    });
  });

  it("refuses an access that is not everyone, owner or listed", async () => {
    for (const access of ["nobody", "", "LISTED"]) {
      expect(await refused({ access: access as NewClient["access"] })).toBe(
        "Access is everyone, owner or listed.",
      );
    }
  });

  it("refuses a listed rule with no entries, blank ones included", async () => {
    const message = "An access list needs at least one address or @domain.";
    expect(await refused({ access: "listed" })).toBe(message);
    expect(await refused({ access: "listed", allowedEmails: [] })).toBe(
      message,
    );
    expect(await refused({ access: "listed", allowedEmails: ["", "  "] })).toBe(
      message,
    );
  });

  it("refuses a list beside any other rule", async () => {
    const message = "Only a listed rule has an access list.";
    expect(await refused({ allowedEmails: ["a@product.test"] })).toBe(message);
    for (const access of ["everyone", "owner"] as const) {
      expect(await refused({ access, allowedEmails: ["a@product.test"] })).toBe(
        message,
      );
      expect(await refused({ access, allowedEmails: ["not an entry"] })).toBe(
        message,
      );
    }
  });

  it("names the entry it refuses, as the person wrote it but trimmed", async () => {
    expect(
      await refused({ access: "listed", allowedEmails: ["  *@Team.Test "] }),
    ).toBe("*@Team.Test is not an email address or an @domain.");
  });
});

describe("normaliseEntries", () => {
  const BAD = [
    "@@x.com",
    "*@x.com",
    "@.x.com",
    "a@b",
    "a@exämple.com",
    "@x.com.",
  ];

  it("trims, lower-cases, de-duplicates and drops blank lines, in the order written", () => {
    expect(
      normaliseEntries([
        " Hafidh@Example.COM ",
        "@Kleavox.xyz",
        "hafidh@example.com",
        "",
      ]),
    ).toEqual({ entries: ["hafidh@example.com", "@kleavox.xyz"] });
    expect(normaliseEntries([])).toEqual({ entries: [] });
    expect(normaliseEntries(["", "   "])).toEqual({ entries: [] });
  });

  it("trims the whitespace JavaScript trims, the BOM among it, and not the next-line character", () => {
    expect(normaliseEntries(["\u{feff}a@x.com\u{a0}\u{2003}\n"])).toEqual({
      entries: ["a@x.com"],
    });
    expect(normaliseEntries(["\u{85}a@x.com"])).toEqual({
      error: "\u{85}a@x.com is not an email address or an @domain.",
    });
  });

  it.each(BAD)("refuses %s, naming it", (entry) => {
    expect(normaliseEntries(["ok@x.com", ` ${entry} `])).toEqual({
      error: `${entry} is not an email address or an @domain.`,
    });
  });

  it("refuses what is not a plain ASCII address or domain", () => {
    for (const entry of [
      "a b@x.com",
      "a@x .com",
      "a@@x.com",
      "@",
      "a@",
      "@x",
      "@-x.com",
      "@x-.com",
      "@x..com",
      "a..b@x.com",
      ".a@x.com",
      "a.@x.com",
      "ａ@x.com",
      `${"a".repeat(65)}@x.com`,
      `@${"a".repeat(64)}.com`,
      `@${"a.".repeat(130)}com`,
    ]) {
      expect(normaliseEntries([entry]), entry).toEqual({
        error: `${entry} is not an email address or an @domain.`,
      });
    }
  });

  it("takes an IDN domain in its xn-- form, and a Kelvin sign for no letter", () => {
    expect(normaliseEntries(["@XN--bcher-kva.example"])).toEqual({
      entries: ["@xn--bcher-kva.example"],
    });
    expect(normaliseEntries(["Kim@x.com"])).toEqual({
      error: "Kim@x.com is not an email address or an @domain.",
    });
  });

  it("takes fifty distinct entries and refuses a fifty-first", () => {
    const entry = (n: number) => `person${n}@x.com`;
    const fifty = Array.from({ length: 50 }, (_, n) => entry(n));
    expect(normaliseEntries(fifty)).toEqual({ entries: fifty });
    expect(normaliseEntries([...fifty, entry(0).toUpperCase()])).toEqual({
      entries: fifty,
    });
    expect(normaliseEntries([...fifty, entry(50)])).toEqual({
      error: "An access list holds at most 50 entries.",
    });
  });

  it("names a bad entry before it counts a long list", () => {
    const many = Array.from({ length: 60 }, (_, n) => `p${n}@x.com`);
    expect(normaliseEntries([...many, "bad"])).toEqual({
      error: "bad is not an email address or an @domain.",
    });
  });
});

describe("listClients and getClient", () => {
  it("lists what was registered without any secret", async () => {
    const { id, secret } = await registerClient(env, NOTES, "owner-1");
    const listed = await listClients(env);
    expect(listed).toEqual([
      {
        ...NOTES,
        id,
        createdAt: expect.any(String) as string,
        pkceExemptUntil: null,
        access: "everyone",
        allowedEmails: [],
        requirePasskey: false,
      },
    ]);
    expect(JSON.stringify(listed)).not.toContain(secret);
    expect(await getClient(env, id)).toEqual(listed[0]);
    expect(await getClient(env, "nothing")).toBeNull();
  });
});

describe("updateClient", () => {
  it("changes what the owner may change and never the sector", async () => {
    const { id } = await registerClient(env, NOTES, "owner-1");
    const changed = await updateClient(env, id, {
      name: "Notes 2",
      homepage: null,
      redirectUris: ["https://notes.example.test/new"],
      backchannelLogoutUri: null,
    });
    expect(changed).toBe(true);
    expect(await getClient(env, id)).toMatchObject({
      name: "Notes 2",
      homepage: null,
      redirectUris: ["https://notes.example.test/new"],
      backchannelLogoutUri: null,
      trust: "outside",
      postLogoutRedirectUris: NOTES.postLogoutRedirectUris,
    });
    expect((await findClient(env, id))?.sector).toBe("notes.example.test");
  });

  it("refuses a move to another host, a change of type and a change of trust", async () => {
    const { id } = await registerClient(env, NOTES, "owner-1");
    await expect(
      updateClient(env, id, {
        redirectUris: ["https://elsewhere.example.test/callback"],
      }),
    ).rejects.toBeInstanceOf(InvalidClient);
    await expect(
      updateClient(env, id, { confidential: false }),
    ).rejects.toBeInstanceOf(InvalidClient);
    for (const trust of ["first_party", "outside", "root"]) {
      const asked = updateClient(env, id, {
        trust: trust as NewClient["trust"],
      });
      if (trust === "outside") expect(await asked).toBe(true);
      else await expect(asked).rejects.toBeInstanceOf(InvalidClient);
    }
    expect((await getClient(env, id))?.trust).toBe("outside");
    expect((await findClient(env, id))?.firstParty).toBe(false);
    expect((await findClient(env, id))?.redirectUris).toEqual(
      NOTES.redirectUris,
    );
  });

  it("keeps the test-suite mark out of every change", async () => {
    const mark = await registerClient(
      env,
      { ...NOTES, testSuite: true },
      "owner-1",
    );
    const plain = await registerClient(env, NOTES, "owner-1");
    const before = (await getClient(env, mark.id))?.pkceExemptUntil;
    expect(before).toEqual(expect.any(String));

    for (const { id } of [mark, plain]) {
      for (const testSuite of [true, false]) {
        const error = await updateClient(env, id, { testSuite })
          .then(() => null)
          .catch((cause: unknown) => cause);
        expect(error).toBeInstanceOf(InvalidClient);
        expect((error as InvalidClient).message).toBe(
          "A test-suite mark is set at registration and cannot change.",
        );
      }
    }

    expect(await updateClient(env, mark.id, { name: "Renamed" })).toBe(true);
    expect(await updateClient(env, plain.id, { name: "Renamed" })).toBe(true);
    expect((await getClient(env, mark.id))?.pkceExemptUntil).toBe(before);
    expect((await getClient(env, plain.id))?.pkceExemptUntil).toBeNull();
  });

  it("changes the rule and the list, and the list goes with the rule", async () => {
    const { id } = await registerClient(env, NOTES, "owner-1");
    expect(await updateClient(env, id, { access: "owner" })).toBe(true);
    expect(await getClient(env, id)).toMatchObject({
      access: "owner",
      allowedEmails: [],
    });
    expect(
      await updateClient(env, id, {
        access: "listed",
        allowedEmails: ["Ana@Product.Test", "@team.test"],
      }),
    ).toBe(true);
    expect(await findClient(env, id)).toMatchObject({
      access: "listed",
      allowedEmails: ["ana@product.test", "@team.test"],
    });
    expect(
      await updateClient(env, id, { allowedEmails: ["bo@product.test"] }),
    ).toBe(true);
    expect(await getClient(env, id)).toMatchObject({
      access: "listed",
      allowedEmails: ["bo@product.test"],
    });
    expect(await updateClient(env, id, { name: "Renamed" })).toBe(true);
    expect(await getClient(env, id)).toMatchObject({
      access: "listed",
      allowedEmails: ["bo@product.test"],
    });
    expect(await updateClient(env, id, { access: "everyone" })).toBe(true);
    expect(await getClient(env, id)).toMatchObject({
      access: "everyone",
      allowedEmails: [],
    });
  });

  it("requires a passkey from registration, keeps it through other changes and lets it be turned off", async () => {
    const { id } = await registerClient(
      env,
      { ...NOTES, requirePasskey: true },
      "owner-1",
    );
    expect((await findClient(env, id))?.requirePasskey).toBe(true);
    expect(await updateClient(env, id, { name: "Renamed" })).toBe(true);
    expect((await getClient(env, id))?.requirePasskey).toBe(true);
    expect(await updateClient(env, id, { requirePasskey: false })).toBe(true);
    expect((await findClient(env, id))?.requirePasskey).toBe(false);
  });

  it("gives a client that existed before the migration no passkey rule, and holds the column to 0 or 1", () => {
    const sqlite = new DatabaseSync(":memory:");
    const migration = (file: string) =>
      readFileSync(
        new URL(`../../migrations/${file}`, import.meta.url),
        "utf8",
      );
    sqlite.exec(migration("0001_schema.sql"));
    sqlite.exec(migration("0002_pkce_exempt.sql"));
    sqlite.exec(
      `INSERT INTO oauth_clients
       (id, name, redirect_uris, allowed_scopes, trust, sector, approved_at)
       VALUES ('old', 'Old', '["https://old.example.test/cb"]',
               '["openid"]', 'outside', 'old.example.test', '2026-12-14')`,
    );
    sqlite.exec(migration("0003_require_passkey.sql"));
    expect(
      sqlite.prepare("SELECT require_passkey FROM oauth_clients").all(),
    ).toEqual([{ require_passkey: 0 }]);
    expect(() =>
      sqlite.exec("UPDATE oauth_clients SET require_passkey = 2"),
    ).toThrow(/CHECK constraint/u);
  });

  it("refuses a change that leaves a list with no listed rule, or a listed rule with no list", async () => {
    const { id } = await registerClient(env, NOTES, "owner-1");
    const refuse = async (patch: Partial<NewClient>) => {
      const error = await updateClient(env, id, patch)
        .then(() => null)
        .catch((cause: unknown) => cause);
      expect(error).toBeInstanceOf(InvalidClient);
      return (error as InvalidClient).message;
    };
    expect(await refuse({ access: "listed" })).toBe(
      "An access list needs at least one address or @domain.",
    );
    expect(await refuse({ allowedEmails: ["a@product.test"] })).toBe(
      "Only a listed rule has an access list.",
    );
    expect(
      await refuse({ access: "owner", allowedEmails: ["a@product.test"] }),
    ).toBe("Only a listed rule has an access list.");
    expect(await refuse({ access: "nobody" as NewClient["access"] })).toBe(
      "Access is everyone, owner or listed.",
    );
    expect(await getClient(env, id)).toMatchObject({
      access: "everyone",
      allowedEmails: [],
    });
  });

  it("answers false for a client that does not exist or was disabled", async () => {
    expect(await updateClient(env, "nothing", { name: "x" })).toBe(false);
    const { id } = await registerClient(env, NOTES, "owner-1");
    await disableClient(env, id);
    expect(await updateClient(env, id, { name: "x" })).toBe(false);
  });
});

describe("a change of who is let in", () => {
  const PEOPLE = [
    { id: "ana", email: "ana@product.test", role: "USER" as const },
    { id: "bo", email: "bo@team.test", role: "USER" as const },
    { id: "cy", email: "cy@other.test", role: "USER" as const },
    {
      id: "di",
      email: "di@product.test",
      role: "USER" as const,
      verified: false,
    },
    { id: "ed", email: "ed@other.test", role: "ADMIN" as const },
  ];
  let client: string;
  let other: string;

  async function open(id: string, of = client): Promise<boolean> {
    return (await findGrant(env, id, of)) !== null;
  }

  function refreshTokens(id: string): number {
    return (
      db.sqlite
        .prepare(
          `SELECT COUNT(*) AS n FROM oauth_refresh_tokens r
           JOIN oauth_grants g ON g.id = r.grant_id
           WHERE g.user_id = ? AND g.client_id = ?`,
        )
        .get(id, client) as { n: number }
    ).n;
  }

  beforeEach(async () => {
    for (const person of PEOPLE) seedUser(db, person);
    client = (await registerClient(env, NOTES, "owner-1")).id;
    other = (await registerClient(env, NOTES, "owner-1")).id;
    for (const person of PEOPLE) {
      const { session } = await createSession(
        env,
        {
          id: person.id,
          email: person.email,
          username: null,
          role: person.role,
        },
        1,
      );
      for (const id of [client, other]) {
        const grant = await recordGrant(
          env,
          person.id,
          id,
          `sub-${person.id}`,
          ["openid"],
        );
        db.sqlite
          .prepare(
            `INSERT INTO oauth_refresh_tokens (token_hash, grant_id, session_id, expires_at)
             VALUES (?, ?, ?, '2999-01-01T00:00:00.000Z')`,
          )
          .run(`h-${person.id}-${id}`, grant.id, session.sessionId);
      }
    }
  });

  it("revokes the grants of exactly the people a listed rule refuses, with their refresh tokens, and touches no other client", async () => {
    await updateClient(env, client, {
      access: "listed",
      allowedEmails: ["ana@product.test", "@team.test", "di@product.test"],
    });
    expect(await open("ana")).toBe(true);
    expect(await open("bo")).toBe(true);
    expect(await open("cy")).toBe(false);
    expect(await open("di")).toBe(false);
    expect(await open("ed")).toBe(false);
    expect(refreshTokens("ana")).toBe(1);
    expect(refreshTokens("bo")).toBe(1);
    for (const id of ["cy", "di", "ed"]) expect(refreshTokens(id)).toBe(0);
    for (const person of PEOPLE) {
      expect(await open(person.id, other), person.id).toBe(true);
    }
  });

  it("revokes a crowd of refused grants and their refresh tokens in one round trip, and keeps the admitted ones", async () => {
    const crowd = Array.from({ length: 130 }, (_, n) => `crowd-${n}`);
    for (const id of crowd) {
      seedUser(db, { id, email: `${id}@crowd.test` });
      const { session } = await createSession(
        env,
        { id, email: `${id}@crowd.test`, username: null, role: "USER" },
        1,
      );
      const grant = await recordGrant(env, id, client, `sub-${id}`, ["openid"]);
      db.sqlite
        .prepare(
          `INSERT INTO oauth_refresh_tokens (token_hash, grant_id, session_id, expires_at)
           VALUES (?, ?, ?, '2999-01-01T00:00:00.000Z')`,
        )
        .run(`h-${id}`, grant.id, session.sessionId);
    }
    const batch = vi.spyOn(env.DB, "batch");
    await updateClient(env, client, {
      access: "listed",
      allowedEmails: ["ana@product.test", "@crowd.test"],
    });
    expect(batch).toHaveBeenCalledTimes(1);
    for (const id of ["cy", "di", "ed", "bo"]) {
      expect(await open(id), id).toBe(false);
      expect(refreshTokens(id), id).toBe(0);
    }
    expect(await open("ana")).toBe(true);
    expect(refreshTokens("ana")).toBe(1);
    for (const id of crowd) expect(await open(id), id).toBe(true);

    batch.mockClear();
    await updateClient(env, client, {
      access: "listed",
      allowedEmails: ["ana@product.test"],
    });
    expect(batch).toHaveBeenCalledTimes(1);
    for (const id of crowd) {
      expect(await open(id), id).toBe(false);
      expect(refreshTokens(id), id).toBe(0);
    }
    expect(await open("ana")).toBe(true);
    expect(await open("ana", other)).toBe(true);
  });

  it("keeps only the owner's grant for the owner rule, read from the role", async () => {
    await updateClient(env, client, { access: "owner" });
    expect(await open("ed")).toBe(true);
    for (const id of ["ana", "bo", "cy", "di"]) {
      expect(await open(id), id).toBe(false);
    }
  });

  it("revokes when a list is cut down, and not when it only widens", async () => {
    await updateClient(env, client, {
      access: "listed",
      allowedEmails: ["@product.test", "@team.test", "ed@other.test"],
    });
    expect(await open("cy")).toBe(false);
    expect(await open("ana")).toBe(true);
    await updateClient(env, client, {
      allowedEmails: ["@product.test", "@team.test", "@other.test"],
    });
    expect(await open("cy")).toBe(false);
    expect(await open("ana")).toBe(true);
    expect(await open("bo")).toBe(true);
    expect(await open("ed")).toBe(true);
    await updateClient(env, client, { allowedEmails: ["bo@team.test"] });
    expect(await open("ana")).toBe(false);
    expect(await open("ed")).toBe(false);
    expect(await open("bo")).toBe(true);
  });

  it("revokes nothing when the rule is everyone, or when something else changes", async () => {
    await updateClient(env, client, { name: "Renamed" });
    await updateClient(env, client, { access: "everyone" });
    for (const person of PEOPLE) expect(await open(person.id)).toBe(true);
  });

  it("does not bring a revoked grant back when the rule is widened", async () => {
    await updateClient(env, client, { access: "owner" });
    expect(await open("ana")).toBe(false);
    await updateClient(env, client, { access: "everyone" });
    expect(await open("ana")).toBe(false);
  });

  it("revokes nothing when the change is refused", async () => {
    await expect(
      updateClient(env, client, { access: "listed", allowedEmails: ["bad"] }),
    ).rejects.toBeInstanceOf(InvalidClient);
    for (const person of PEOPLE) expect(await open(person.id)).toBe(true);
  });
});

describe("disableClient", () => {
  it("stops serving the client, drops it from the list and keeps its grants revoked", async () => {
    const { id, secret } = await registerClient(env, NOTES, "owner-1");
    const grant = await recordGrant(env, "user-1", id, "sub-1", ["openid"]);
    const { session } = await createSession(
      env,
      {
        id: "user-1",
        email: "user@product.test",
        username: null,
        role: "USER",
      },
      1,
    );
    db.sqlite
      .prepare(
        `INSERT INTO oauth_refresh_tokens (token_hash, grant_id, session_id, expires_at)
         VALUES ('h', ?, ?, '2999-01-01T00:00:00.000Z')`,
      )
      .run(grant.id, session.sessionId);

    expect(await disableClient(env, id)).toBe(true);

    expect(await findClient(env, id)).toBeNull();
    expect(await verifyClientSecret(env, id, secret!)).toBe(false);
    expect(await listClients(env)).toEqual([]);
    expect(
      db.sqlite
        .prepare("SELECT revoked_at FROM oauth_grants WHERE id = ?")
        .get(grant.id),
    ).toEqual({ revoked_at: expect.any(String) as string });
    expect(
      db.sqlite.prepare("SELECT COUNT(*) AS n FROM oauth_refresh_tokens").get(),
    ).toEqual({ n: 0 });
    expect(await disableClient(env, id)).toBe(false);
    expect(await disableClient(env, "nothing")).toBe(false);
  });
});
