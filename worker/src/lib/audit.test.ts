import { beforeEach, describe, expect, it, vi } from "vitest";

import { createAccountLifecycle } from "../account/lifecycle";
import type { Env } from "../env";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";
import { SIGN_IN_METHODS, writeAuditEvent } from "./audit";

let db: TestDb;
let env: Env;

function requestFrom(cf?: Record<string, string>): Request {
  const request = new Request("https://pawl.product.test/api/login", {
    headers: { "cf-connecting-ip": "203.0.113.9", "user-agent": "Test/1" },
  });
  if (cf) Object.defineProperty(request, "cf", { value: cf });
  return request;
}

function insertEvent(userId: string, type: string, age: string): void {
  db.sqlite
    .prepare(
      `INSERT INTO auth_events (id, user_id, event_type, created_at)
       VALUES (?, ?, ?, datetime('now', ?))`,
    )
    .run(crypto.randomUUID(), userId, type, age);
}

function kept(userId: string): string[] {
  return (
    db.sqlite
      .prepare(
        "SELECT event_type FROM auth_events WHERE user_id = ? ORDER BY rowid",
      )
      .all(userId) as Array<{ event_type: string }>
  ).map((row) => row.event_type);
}

beforeEach(() => {
  db = migratedDb();
  seedUser(db, { id: "u1", email: "ana@product.test", username: "ana" });
  seedUser(db, { id: "u2", email: "bo@product.test", username: "bo" });
  env = { ENVIRONMENT: "development", DB: db.DB } as unknown as Env;
});

describe("which events are sign-ins", () => {
  it("names the way in for each kind of sign-in and no other", () => {
    expect(SIGN_IN_METHODS).toEqual({
      login_succeeded: "password",
      otp_login_succeeded: "code",
      passkey_sign_in: "passkey",
      oauth_google_succeeded: "google",
      oauth_github_succeeded: "github",
    });
  });
});

describe("forgetting old events when someone signs in", () => {
  it.each(Object.keys(SIGN_IN_METHODS))(
    "drops this person's events older than ninety days when a %s event is written",
    async (type) => {
      insertEvent("u1", "login_failed", "-91 days");
      insertEvent("u1", "passkey_added", "-200 days");
      insertEvent("u1", "login_succeeded", "-89 days");
      await writeAuditEvent(env, {
        userId: "u1",
        type,
        request: requestFrom(),
      });
      expect(kept("u1")).toEqual(["login_succeeded", type]);
    },
  );

  it("keeps another person's events of the last ninety days", async () => {
    insertEvent("u2", "login_succeeded", "-89 days");
    insertEvent("u2", "passkey_added", "-1 days");
    await writeAuditEvent(env, {
      userId: "u1",
      type: "login_succeeded",
      request: requestFrom(),
    });
    expect(kept("u2")).toEqual(["login_succeeded", "passkey_added"]);
  });

  it("drops the events older than ninety days of someone who has not signed in since, when another person signs in", async () => {
    insertEvent("u2", "login_succeeded", "-91 days");
    insertEvent("u2", "passkey_sign_in", "-400 days");
    insertEvent("u2", "logout", "-2 days");
    await writeAuditEvent(env, {
      userId: "u1",
      type: "login_succeeded",
      request: requestFrom(),
    });
    expect(kept("u2")).toEqual(["logout"]);
  });

  it("drops old events that belong to no one", async () => {
    db.sqlite
      .prepare(
        `INSERT INTO auth_events (id, user_id, event_type, ip_hash, created_at)
         VALUES ('old', NULL, 'error', 'hash', datetime('now', '-91 days')),
                ('new', NULL, 'error', 'hash', datetime('now', '-1 days'))`,
      )
      .run();
    await writeAuditEvent(env, {
      userId: "u1",
      type: "passkey_sign_in",
      request: requestFrom(),
    });
    expect(
      db.sqlite
        .prepare("SELECT id FROM auth_events WHERE user_id IS NULL")
        .all(),
    ).toEqual([{ id: "new" }]);
  });

  it("drops old events when an error is written too, with no person to write it for", async () => {
    insertEvent("u1", "login_succeeded", "-100 days");
    insertEvent("u1", "login_succeeded", "-5 days");
    db.sqlite
      .prepare(
        `INSERT INTO auth_events (id, user_id, event_type, created_at)
         VALUES ('stale-error', NULL, 'error', datetime('now', '-91 days'))`,
      )
      .run();
    await writeAuditEvent(env, { type: "error", request: requestFrom() });
    expect(kept("u1")).toEqual(["login_succeeded"]);
    expect(
      db.sqlite
        .prepare("SELECT id FROM auth_events WHERE id = 'stale-error'")
        .get(),
    ).toBeUndefined();
    expect(
      db.sqlite
        .prepare(
          "SELECT COUNT(*) AS n FROM auth_events WHERE event_type = 'error'",
        )
        .get(),
    ).toEqual({ n: 1 });
  });

  it("does not run for an event that is not a sign-in", async () => {
    insertEvent("u1", "login_succeeded", "-100 days");
    await writeAuditEvent(env, {
      userId: "u1",
      type: "passkey_added",
      request: requestFrom(),
    });
    expect(kept("u1")).toEqual(["login_succeeded", "passkey_added"]);
  });

  it("runs in the same batch that writes the event, so one round trip", async () => {
    const batch = vi.spyOn(db.DB, "batch");
    await writeAuditEvent(env, {
      userId: "u1",
      type: "login_succeeded",
      request: requestFrom(),
    });
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch.mock.calls[0]?.[0]).toHaveLength(2);
  });

  it("runs in one batch for an error too", async () => {
    const batch = vi.spyOn(db.DB, "batch");
    await writeAuditEvent(env, { type: "error", request: requestFrom() });
    expect(batch).toHaveBeenCalledTimes(1);
    expect(batch.mock.calls[0]?.[0]).toHaveLength(2);
  });
});

describe("an account that is deleted", () => {
  it("takes its events with it, whatever they were, and no one else's", async () => {
    insertEvent("u1", "login_succeeded", "-1 days");
    insertEvent("u1", "passkey_added", "-2 days");
    insertEvent("u1", "login_failed", "-3 days");
    insertEvent("u2", "login_succeeded", "-1 days");
    db.sqlite.prepare("DELETE FROM users WHERE id = 'u1'").run();
    expect(kept("u1")).toEqual([]);
    expect(
      db.sqlite.prepare("SELECT COUNT(*) AS n FROM auth_events").get(),
    ).toEqual({ n: 1 });
    expect(kept("u2")).toEqual(["login_succeeded"]);
  });

  it("leaves no event with its address hash or place behind when the account lifecycle deletes it, only the bare fact of the deletion", async () => {
    await writeAuditEvent(env, {
      userId: "u1",
      type: "login_succeeded",
      request: requestFrom({ city: "Jakarta", country: "ID" }),
    });
    await createAccountLifecycle(env).delete({ userId: "u1" });
    expect(
      db.sqlite
        .prepare(
          "SELECT user_id, event_type, ip_hash, user_agent, metadata_json FROM auth_events",
        )
        .all()
        .map((row) => ({ ...row })),
    ).toEqual([
      {
        user_id: null,
        event_type: "account_deleted",
        ip_hash: null,
        user_agent: null,
        metadata_json: null,
      },
    ]);
  });
});

describe("where a sign-in happened", () => {
  function metadata(type: string): unknown {
    const row = db.sqlite
      .prepare(
        "SELECT metadata_json FROM auth_events WHERE event_type = ? LIMIT 1",
      )
      .get(type) as { metadata_json: string | null };
    return row.metadata_json === null ? null : JSON.parse(row.metadata_json);
  }

  it("is the city and country, written with the sign-in and nowhere else", async () => {
    await writeAuditEvent(env, {
      userId: "u1",
      type: "login_succeeded",
      request: requestFrom({ city: "Jakarta", country: "ID" }),
    });
    expect(metadata("login_succeeded")).toEqual({ place: "Jakarta, ID" });
  });

  it("is null when the edge said nothing", async () => {
    await writeAuditEvent(env, {
      userId: "u1",
      type: "passkey_sign_in",
      request: requestFrom(),
    });
    expect(metadata("passkey_sign_in")).toEqual({ place: null });
  });

  it("is not added to an event that is not a sign-in", async () => {
    await writeAuditEvent(env, {
      userId: "u1",
      type: "passkey_added",
      request: requestFrom({ city: "Jakarta", country: "ID" }),
    });
    expect(metadata("passkey_added")).toBeNull();
  });
});
