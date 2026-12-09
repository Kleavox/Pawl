import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import app from "./app";
import type { Env } from "./env";
import { migratedDb, type TestDb } from "./oidc/db.testkit";

const ORIGIN = "https://pawl.product.test";
const REFERENCE = /^[0-9A-F]{4}-[0-9A-F]{2}$/u;
const SECRET = "secret-detail user@example.com token=abc123";

class Boom extends Error {
  override name = "Boom";
}

let db: TestDb;
let logged: unknown[][];

function breaking(error: Error = new Boom(SECRET)): Env {
  return {
    ENVIRONMENT: "development",
    PUBLIC_ORIGIN: ORIGIN,
    ROOT_DOMAIN: "product.test",
    DB: {
      prepare: (sql: string) => {
        if (sql.includes("sqlite_master")) throw error;
        return db.DB.prepare(sql);
      },
      batch: db.DB.batch.bind(db.DB),
    },
    ASSETS: { fetch: async () => new Response("asset") },
  } as unknown as Env;
}

function fail(
  path = "/ready",
  headers: Record<string, string> = {},
  env = breaking(),
) {
  return app.request(
    new Request(`${ORIGIN}${path}`, {
      headers: { "cf-connecting-ip": "203.0.113.9", ...headers },
    }),
    undefined,
    env,
  );
}

function logText(): string {
  return logged.flat().map(String).join("\n");
}

function referenceOf(body: unknown): string {
  const { reference } = body as { reference: string };
  expect(reference).toMatch(REFERENCE);
  return reference;
}

function errorEvents() {
  return db.sqlite
    .prepare(
      "SELECT user_id, ip_hash, metadata_json FROM auth_events WHERE event_type = 'error'",
    )
    .all() as Array<{
    user_id: string | null;
    ip_hash: string | null;
    metadata_json: string | null;
  }>;
}

beforeEach(() => {
  db = migratedDb();
  logged = [];
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    logged.push(args);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("a failure Pawl did not expect", () => {
  it("answers a program with 500 and a reference to quote, and says nothing of the cause", async () => {
    const response = await fail();
    expect(response.status).toBe(500);
    const body = (await response.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ code: "internal_error" });
    referenceOf(body);
    expect(JSON.stringify(body)).not.toContain("secret-detail");
  });

  it("answers a person's page with the same reference on the page", async () => {
    const response = await fail("/ready", { accept: "text/html" });
    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toContain("text/html");
    const html = await response.text();
    const reference = /REFERENCE ([0-9A-F]{4}-[0-9A-F]{2})/u.exec(html)?.[1];
    expect(reference).toMatch(REFERENCE);
    expect(html).toContain("The mechanism stuck.");
    expect(html).toContain(`href="${ORIGIN}/ready"`);
    expect(html).not.toContain("secret-detail");
    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'none'",
    );
    expect(response.headers.get("x-frame-options")).toBe("DENY");
  });

  it("is the reference written in the log and in the audit trail", async () => {
    const response = await fail("/ready", { accept: "text/html" });
    const html = await response.text();
    const reference = /REFERENCE ([0-9A-F]{4}-[0-9A-F]{2})/u.exec(html)?.[1];
    expect(logged.flat()).toContain(reference);
    const events = errorEvents();
    expect(events).toHaveLength(1);
    expect(JSON.parse(events[0]!.metadata_json ?? "null")).toEqual({
      reference,
      name: "Boom",
    });
    expect(events[0]!.user_id).toBeNull();
    expect(events[0]!.ip_hash).toBeTruthy();
  });

  it("gives an API call JSON even when the caller accepts a page", async () => {
    const env = breaking();
    const prepare = env.DB.prepare.bind(env.DB);
    (env.DB as unknown as { prepare: unknown }).prepare = (sql: string) => {
      if (sql.includes("rate_hits")) throw new Boom(SECRET);
      return prepare(sql);
    };
    const response = await fail(
      "/api/username?name=free",
      { accept: "text/html" },
      env,
    );
    expect(response.status).toBe(500);
    expect(response.headers.get("content-type")).toContain("application/json");
    referenceOf(await response.json());
  });

  it("logs the name of the error and never its message or its stack", async () => {
    await fail();
    const text = logText();
    expect(text).toContain("Boom");
    expect(text).not.toContain("secret-detail");
    expect(text).not.toContain("user@example.com");
    expect(text).not.toContain("abc123");
    expect(text).not.toMatch(/\bat\s+\S+\s*\(|\.ts:\d+|node_modules/u);
    expect(logged.flat().every((part) => typeof part === "string")).toBe(true);
  });

  it("drops error records older than ninety days as it writes a new one, and keeps the rest", async () => {
    db.sqlite
      .prepare(
        `INSERT INTO auth_events (id, user_id, event_type, ip_hash, created_at)
         VALUES ('stale', NULL, 'error', 'hash', datetime('now', '-91 days')),
                ('recent', NULL, 'error', 'hash', datetime('now', '-89 days'))`,
      )
      .run();
    await fail();
    const ids = (
      db.sqlite
        .prepare("SELECT id FROM auth_events WHERE event_type = 'error'")
        .all() as Array<{ id: string }>
    ).map((row) => row.id);
    expect(ids).toContain("recent");
    expect(ids).not.toContain("stale");
    expect(ids).toHaveLength(2);
  });

  it("records no message in the audit trail either", async () => {
    await fail();
    const [event] = errorEvents();
    expect(event?.metadata_json).not.toContain("secret-detail");
  });

  it("has a reference of its own each time", async () => {
    const references = new Set<string>();
    for (let call = 0; call < 12; call += 1) {
      references.add(referenceOf(await (await fail()).json()));
    }
    expect(references.size).toBeGreaterThan(1);
    expect(errorEvents()).toHaveLength(12);
  });

  it("still answers, and still logs only names, when the audit trail itself is down", async () => {
    const env = {
      ENVIRONMENT: "development",
      PUBLIC_ORIGIN: ORIGIN,
      ROOT_DOMAIN: "product.test",
      DB: {
        prepare: () => {
          throw new Boom(SECRET);
        },
        batch: () => {
          throw new Boom(SECRET);
        },
      },
      ASSETS: { fetch: async () => new Response("asset") },
    } as unknown as Env;
    const response = await fail("/ready", {}, env);
    expect(response.status).toBe(500);
    referenceOf(await response.json());
    const text = logText();
    expect(text).not.toContain("secret-detail");
    expect(text).toContain("Boom");
  });

  it("is still a 503 about migrations when the tables are missing, with no message logged", async () => {
    const response = await fail(
      "/ready",
      {},
      breaking(new Error("D1_ERROR: no such table: users")),
    );
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      code: "service_not_ready",
    });
    expect(logText()).not.toContain("no such table");
  });
});
