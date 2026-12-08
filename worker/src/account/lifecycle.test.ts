import type { AccountCredential } from "@pawl/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { hashToken } from "../lib/crypto";
import { createSession, getSession } from "../lib/session";
import { migratedDb, seedClient, seedUser } from "../oidc/db.testkit";
import {
  issueRefreshToken,
  recordGrant,
  recordSessionClient,
} from "../oidc/grants";
import { createAccountLifecycle } from "./lifecycle";

const credential: AccountCredential = {
  salt: "salt-value",
  authVerifier: "auth-verifier",
};

describe("AccountLifecycle", () => {
  let database: FakeDatabase;
  let env: Env;

  afterEach(() => {
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    database = new FakeDatabase();
    env = {
      DB: database as unknown as D1Database,
      IP_HASH_SECRET: "test-secret",
    } as Env;
  });

  it("sets the username and verifier-only credential in one D1 batch", async () => {
    database.first = (sql) => {
      if (sql.includes("SELECT username FROM users")) return { username: null };
      if (sql.includes("SELECT id FROM users WHERE username")) return null;
      return null;
    };

    const result = await createAccountLifecycle(env).setup({
      identity: {
        id: "user-1",
        email: "owner@example.com",
        username: null,
        role: "USER",
      },
      username: "owner",
      credential,
      request: request(),
    });

    expect(result).toMatchObject({
      kind: "ready",
      identity: { username: "owner" },
    });
    expect(database.batches).toHaveLength(1);
    expect(database.batches[0]?.map((statement) => statement.sql)).toEqual([
      expect.stringContaining("UPDATE users"),
      expect.stringContaining("INSERT INTO passwords"),
    ]);
  });

  it("rotates a reset credential atomically and ends every session", async () => {
    const db = migratedDb();
    seedUser(db, { id: "user-1", email: "owner@product.test" });
    const real = { ...env, DB: db.DB } as Env;
    const identity = {
      id: "user-1",
      email: "owner@product.test",
      username: null,
      role: "USER" as const,
    };
    const before = await createSession(real, identity, 1);
    const other = await createSession(real, identity, 1);
    const tokenHash = await hashToken("reset-token");
    db.sqlite
      .prepare(
        `INSERT INTO verification_tokens (id, user_id, purpose, token_hash, expires_at)
         VALUES ('reset-1', 'user-1', 'PASSWORD_RESET', ?, '2026-07-18T11:00:00.000Z')`,
      )
      .run(tokenHash);

    const result = await createAccountLifecycle(real).resetCredential({
      tokenHash,
      credential,
      request: request(),
      now: Date.parse("2026-07-18T10:00:00.000Z"),
    });

    expect(result.kind).toBe("reset");
    expect(
      result.kind === "reset"
        ? result.ended.map((each) => each.sessionId).sort()
        : [],
    ).toEqual([before.session.sessionId, other.session.sessionId].sort());
    expect(
      result.kind === "reset" ? result.ended.map((each) => each.userId) : [],
    ).toEqual(["user-1", "user-1"]);
    expect(db.sqlite.prepare("SELECT auth_version FROM users").get()).toEqual({
      auth_version: 2,
    });
    expect(db.sqlite.prepare("SELECT kdf_salt FROM passwords").get()).toEqual({
      kdf_salt: "salt-value",
    });
    await expect(getSession(real, before.token)).resolves.toBeNull();
    await expect(getSession(real, other.token)).resolves.toBeNull();
    expect(
      db.sqlite
        .prepare("SELECT COUNT(*) AS n FROM sessions WHERE revoked_at IS NULL")
        .get(),
    ).toEqual({ n: 0 });
  });

  it("takes every Pawl grant and refresh token with a deleted account", async () => {
    const db = migratedDb();
    seedUser(db, { id: "user-1", email: "owner@product.test" });
    seedClient(db, {
      id: "docs-access",
      redirectUris: [
        "https://team.cloudflareaccess.com/cdn-cgi/access/callback",
      ],
      firstParty: false,
    });
    const real = { ...env, DB: db.DB } as Env;
    const grant = await recordGrant(real, "user-1", "docs-access", "p-1", [
      "openid",
    ]);
    const session = await createSession(
      real,
      {
        id: "user-1",
        email: "owner@product.test",
        username: null,
        role: "USER",
      },
      1,
    );
    await issueRefreshToken(real, grant.id, session.session.sessionId);
    await recordSessionClient(real, session.session.sessionId, "docs-access");

    const result = await createAccountLifecycle(real).delete({
      userId: "user-1",
    });

    expect(result).toEqual({ kind: "deleted" });
    await expect(getSession(real, session.token)).resolves.toBeNull();
    for (const table of [
      "oauth_grants",
      "oauth_refresh_tokens",
      "session_clients",
      "sessions",
    ]) {
      expect(
        db.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get(),
        table,
      ).toEqual({ n: 0 });
    }
  });

  it("keeps the deletion in the audit trail with no user, address or device to point at", async () => {
    const db = migratedDb();
    seedUser(db, { id: "user-1", email: "owner@product.test" });
    const real = { ...env, DB: db.DB } as Env;

    await createAccountLifecycle(real).delete({ userId: "user-1" });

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

  it("logs the name of a failed audit write and nothing of its message", async () => {
    const db = migratedDb();
    seedUser(db, { id: "user-1", email: "owner@product.test" });
    const failing = {
      ...env,
      DB: {
        prepare: (sql: string) => {
          if (sql.includes("INTO auth_events")) {
            throw new Error("detail for owner@product.test");
          }
          return db.DB.prepare(sql);
        },
        batch: (statements: D1PreparedStatement[]) => db.DB.batch(statements),
      },
    } as unknown as Env;
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    const result = await createAccountLifecycle(failing).delete({
      userId: "user-1",
    });

    expect(result).toEqual({ kind: "deleted" });
    expect(logged.mock.calls).toEqual([["[pass audit]", "Error"]]);
  });

  it("does not overwrite an existing verifier through the setup path", async () => {
    database.first = (sql) =>
      sql.includes("FROM passwords")
        ? { kdf_salt: "old", verifier_hash: "old" }
        : null;

    const result = await createAccountLifecycle(env).setCredential({
      userId: "user-1",
      credential,
      request: request(),
    });

    expect(result).toEqual({ kind: "exists" });
    expect(
      database.runs.some((statement) =>
        statement.sql.includes("INSERT INTO passwords"),
      ),
    ).toBe(false);
  });
});

interface RecordedStatement {
  sql: string;
  values: unknown[];
}

class FakeDatabase {
  first: (sql: string, values: unknown[]) => unknown = () => null;
  batches: RecordedStatement[][] = [];
  runs: RecordedStatement[] = [];

  prepare(sql: string): D1PreparedStatement {
    return new FakeStatement(this, sql) as unknown as D1PreparedStatement;
  }

  async batch(statements: D1PreparedStatement[]): Promise<D1Result[]> {
    this.batches.push(
      statements.map((statement) =>
        (statement as unknown as FakeStatement).record(),
      ),
    );
    return [];
  }
}

class FakeStatement {
  private readonly database: FakeDatabase;
  private readonly sql: string;
  private values: unknown[] = [];

  constructor(database: FakeDatabase, sql: string) {
    this.database = database;
    this.sql = sql;
  }

  bind(...values: unknown[]): this {
    this.values = values;
    return this;
  }

  async first<T>(): Promise<T | null> {
    return this.database.first(this.sql, this.values) as T | null;
  }

  async run(): Promise<D1Result> {
    this.database.runs.push(this.record());
    return { success: true } as D1Result;
  }

  record(): RecordedStatement {
    return { sql: this.sql, values: this.values };
  }
}

function request(): Request {
  return new Request("https://pass.example.com/api/account", {
    headers: {
      "cf-connecting-ip": "127.0.0.1",
      "user-agent": "pawl-lifecycle-test",
    },
  });
}
