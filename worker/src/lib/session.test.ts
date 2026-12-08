import type { Identity } from "@pawl/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../env";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";
import { hashToken } from "./crypto";
import {
  confirmSession,
  createSession,
  deleteSession,
  deleteSessionById,
  getSession,
  invalidateUserSessions,
  isConfirmed,
  isConfirmedBy,
  listSessions,
  purgeUserSessions,
  reauthenticate,
  sessionById,
  sessionHeld,
  sessionOpen,
  sessionStartedAt,
} from "./session";

const DAY = 24 * 60 * 60 * 1000;
const start = Date.parse("2026-10-01T00:00:00.000Z");

const identity: Identity = {
  id: "user-1",
  email: "person@example.com",
  username: "person",
  role: "USER",
};

let db: TestDb;
let env: Env;

function sessionRow(sessionId: string) {
  return db.sqlite
    .prepare("SELECT * FROM sessions WHERE id = ?")
    .get(sessionId) as Record<string, string | number | null> | undefined;
}

beforeEach(() => {
  vi.useFakeTimers({ now: start, toFake: ["Date"] });
  db = migratedDb();
  seedUser(db, {
    id: identity.id,
    email: identity.email,
    username: identity.username,
  });
  env = { DB: db.DB } as unknown as Env;
});

afterEach(() => {
  vi.useRealTimers();
});

function at(days: number) {
  vi.setSystemTime(start + days * DAY);
}

describe("creating and reading a session", () => {
  it("stores only the hash of the browser's token", async () => {
    const created = await createSession(env, identity, 1);

    expect(created.session.sessionId).toBe(await hashToken(created.token));
    expect(sessionRow(created.token)).toBeUndefined();
    expect(sessionRow(created.session.sessionId)).toMatchObject({
      user_id: identity.id,
      auth_version: 1,
      revoked_at: null,
      confirmed_at: null,
    });
    await expect(getSession(env, created.token)).resolves.toMatchObject({
      identity,
      sessionId: created.session.sessionId,
      confirmedAt: null,
    });
  });

  it("answers the same through sessionById", async () => {
    const created = await createSession(env, identity, 1);
    await expect(
      sessionById(env, created.session.sessionId),
    ).resolves.toMatchObject({ identity });
    await expect(sessionById(env, created.token)).resolves.toBeNull();
  });

  it("knows no token it did not make", async () => {
    await expect(getSession(env, "made-up")).resolves.toBeNull();
  });

  it("takes the role and the name from the account on every read", async () => {
    const created = await createSession(env, identity, 1);

    db.sqlite.prepare("UPDATE users SET role = 'ADMIN'").run();
    await expect(getSession(env, created.token)).resolves.toMatchObject({
      identity: { role: "ADMIN" },
    });

    db.sqlite
      .prepare("UPDATE users SET role = 'USER', username = 'renamed'")
      .run();
    await expect(getSession(env, created.token)).resolves.toMatchObject({
      identity: { role: "USER", username: "renamed" },
    });
  });

  it("refuses a session once its account is disabled", async () => {
    const created = await createSession(env, identity, 1);
    db.sqlite
      .prepare("UPDATE users SET disabled_at = '2026-10-01T00:00:00.000Z'")
      .run();
    await expect(getSession(env, created.token)).resolves.toBeNull();
  });

  it("reads the session and the account in one query", async () => {
    const created = await createSession(env, identity, 1);
    const prepare = vi.spyOn(db.DB, "prepare");
    await getSession(env, created.token);
    expect(prepare).toHaveBeenCalledTimes(1);
  });
});

describe("ending a session", () => {
  it("refuses the very next read after a device sign-out", async () => {
    const created = await createSession(env, identity, 1);
    await expect(getSession(env, created.token)).resolves.not.toBeNull();

    await expect(
      deleteSessionById(env, identity.id, created.session.sessionId),
    ).resolves.toBe(true);

    await expect(getSession(env, created.token)).resolves.toBeNull();
    expect(sessionRow(created.session.sessionId)?.revoked_at).toBe(
      new Date(start).toISOString(),
    );
  });

  it("refuses another person's session id and leaves it alone", async () => {
    seedUser(db, { id: "user-2", email: "other@example.com" });
    const created = await createSession(env, identity, 1);

    await expect(
      deleteSessionById(env, "user-2", created.session.sessionId),
    ).resolves.toBe(false);
    await expect(getSession(env, created.token)).resolves.not.toBeNull();
  });

  it("answers false for a session already revoked or unknown", async () => {
    const created = await createSession(env, identity, 1);
    await deleteSessionById(env, identity.id, created.session.sessionId);
    await expect(
      deleteSessionById(env, identity.id, created.session.sessionId),
    ).resolves.toBe(false);
    await expect(deleteSessionById(env, identity.id, "nope")).resolves.toBe(
      false,
    );
  });

  it("revokes by token and says which session it was", async () => {
    const created = await createSession(env, identity, 1);

    await expect(deleteSession(env, created.token)).resolves.toEqual([
      { sessionId: created.session.sessionId, userId: identity.id },
    ]);
    await expect(getSession(env, created.token)).resolves.toBeNull();
    await expect(deleteSession(env, created.token)).resolves.toEqual([]);
    await expect(deleteSession(env, "made-up")).resolves.toEqual([]);
  });

  it("revokes every live session of one person and names them", async () => {
    seedUser(db, { id: "user-2", email: "other@example.com" });
    const first = await createSession(env, identity, 1);
    const second = await createSession(env, identity, 1);
    const other = await createSession(
      env,
      { ...identity, id: "user-2", email: "other@example.com" },
      1,
    );

    const ended = await purgeUserSessions(env, identity.id);
    expect([...ended].sort()).toEqual(
      [first.session.sessionId, second.session.sessionId].sort(),
    );
    await expect(getSession(env, first.token)).resolves.toBeNull();
    await expect(getSession(env, second.token)).resolves.toBeNull();
    await expect(getSession(env, other.token)).resolves.not.toBeNull();
    await expect(purgeUserSessions(env, identity.id)).resolves.toEqual([]);
  });

  it("still ends a session that only ran out of idle time, so its apps are told and its refresh tokens stop", async () => {
    const created = await createSession(env, identity, 1);
    at(8);
    await expect(getSession(env, created.token)).resolves.toBeNull();
    await expect(
      sessionOpen(env, created.session.sessionId, Date.now()),
    ).resolves.toBe(true);

    await expect(deleteSession(env, created.token)).resolves.toEqual([
      { sessionId: created.session.sessionId, userId: identity.id },
    ]);
    expect(sessionRow(created.session.sessionId)?.revoked_at).toBe(
      new Date(start + 8 * DAY).toISOString(),
    );
    await expect(
      sessionOpen(env, created.session.sessionId, Date.now()),
    ).resolves.toBe(false);
  });

  it("lists an idle-expired session, and a device sign-out revokes it", async () => {
    const created = await createSession(env, identity, 1);
    at(8);
    expect(
      (await listSessions(env, identity.id)).map((entry) => entry.sessionId),
    ).toEqual([created.session.sessionId]);
    await expect(
      deleteSessionById(env, identity.id, created.session.sessionId),
    ).resolves.toBe(true);
    await expect(listSessions(env, identity.id)).resolves.toEqual([]);
  });

  it("names an idle-expired session when everything is revoked", async () => {
    const idle = await createSession(env, identity, 1);
    at(5);
    const fresh = await createSession(env, identity, 1);
    at(8);
    const ended = await purgeUserSessions(env, identity.id);
    expect([...ended].sort()).toEqual(
      [idle.session.sessionId, fresh.session.sessionId].sort(),
    );
  });

  it("treats a session past its absolute end as already ended: not listed, not revocable, not named", async () => {
    const created = await createSession(env, identity, 1);
    at(31);
    await expect(listSessions(env, identity.id)).resolves.toEqual([]);
    await expect(
      deleteSessionById(env, identity.id, created.session.sessionId),
    ).resolves.toBe(false);
    await expect(deleteSession(env, created.token)).resolves.toEqual([]);
    await expect(purgeUserSessions(env, identity.id)).resolves.toEqual([]);
    await expect(
      sessionOpen(env, created.session.sessionId, Date.now()),
    ).resolves.toBe(false);
    expect(sessionRow(created.session.sessionId)?.revoked_at).toBeNull();
  });

  it("is open by the clock it is given, not only by its own", async () => {
    const created = await createSession(env, identity, 1);
    await expect(
      sessionOpen(env, created.session.sessionId, start + 29 * DAY),
    ).resolves.toBe(true);
    await expect(
      sessionOpen(env, created.session.sessionId, start + 31 * DAY),
    ).resolves.toBe(false);
  });

  it("names the holder of a session that is open, with its stored expiry, and reads it without sliding", async () => {
    const created = await createSession(env, identity, 1);
    at(5);
    const stored = sessionRow(created.session.sessionId)?.expires_at;
    const held = await sessionHeld(env, created.session.sessionId);
    expect(held?.identity).toEqual(identity);
    expect(held?.expiresAt).toBe(stored);
    expect(sessionRow(created.session.sessionId)?.expires_at).toBe(stored);
    at(8);
    await expect(
      sessionHeld(env, created.session.sessionId),
    ).resolves.toMatchObject({ expiresAt: stored });
    at(31);
    await expect(
      sessionHeld(env, created.session.sessionId),
    ).resolves.toBeNull();
  });

  it("refuses every older session once the account's auth version moves", async () => {
    const old = await createSession(env, identity, 1);

    await invalidateUserSessions(env, identity.id);

    expect(
      (
        db.sqlite
          .prepare("SELECT auth_version FROM users WHERE id = ?")
          .get(identity.id) as { auth_version: number }
      ).auth_version,
    ).toBe(2);
    await expect(getSession(env, old.token)).resolves.toBeNull();
    await expect(listSessions(env, identity.id)).resolves.toEqual([]);

    const fresh = await createSession(env, identity, 2);
    await expect(getSession(env, fresh.token)).resolves.not.toBeNull();
  });

  it("is gone with its account", async () => {
    const created = await createSession(env, identity, 1);
    db.sqlite.prepare("DELETE FROM users WHERE id = ?").run(identity.id);
    await expect(getSession(env, created.token)).resolves.toBeNull();
    expect(sessionRow(created.session.sessionId)).toBeUndefined();
  });
});

describe("forgetting old sessions", () => {
  it("drops this person's session revoked more than thirty days ago when a new one is made", async () => {
    const old = await createSession(env, identity, 1);
    await deleteSession(env, old.token);

    at(31);
    await createSession(env, identity, 1);

    expect(sessionRow(old.session.sessionId)).toBeUndefined();
  });

  it("drops this person's session that ran out more than thirty days ago", async () => {
    const lapsed = await createSession(env, identity, 1);

    at(61);
    await createSession(env, identity, 1);

    expect(sessionRow(lapsed.session.sessionId)).toBeUndefined();
  });

  it("keeps a session revoked within thirty days, for the apps that still need its id", async () => {
    const recent = await createSession(env, identity, 1);
    at(5);
    await deleteSession(env, recent.token);

    at(34);
    await createSession(env, identity, 1);

    expect(sessionRow(recent.session.sessionId)).toBeDefined();

    at(36);
    await createSession(env, identity, 1);

    expect(sessionRow(recent.session.sessionId)).toBeUndefined();
  });

  it("keeps a session that ended within thirty days", async () => {
    const lapsed = await createSession(env, identity, 1);

    at(59);
    await createSession(env, identity, 1);

    expect(sessionRow(lapsed.session.sessionId)).toBeDefined();
  });

  it("leaves another person's old rows alone", async () => {
    seedUser(db, { id: "user-2", email: "other@example.com" });
    const other = await createSession(
      env,
      { ...identity, id: "user-2", email: "other@example.com" },
      1,
    );
    await deleteSession(env, other.token);

    at(90);
    await createSession(env, identity, 1);

    expect(sessionRow(other.session.sessionId)).toBeDefined();
  });

  it("does it in the same statement batch that makes the session", async () => {
    const batch = vi.spyOn(db.DB, "batch");
    const prepare = vi.spyOn(db.DB, "prepare");

    await createSession(env, identity, 1);

    expect(batch).toHaveBeenCalledTimes(1);
    expect(prepare).toHaveBeenCalledTimes(2);
  });
});

describe("a session in use", () => {
  it("lives seven days past its last use", async () => {
    const { token } = await createSession(env, identity, 1);
    at(5);
    expect((await getSession(env, token))?.expiresAt).toBe(
      new Date(start + 12 * DAY).toISOString(),
    );
    at(11);
    expect(await getSession(env, token)).not.toBeNull();
  });

  it("ends seven days after its last use", async () => {
    const { token } = await createSession(env, identity, 1);
    at(7.01);
    expect(await getSession(env, token)).toBeNull();
  });

  it("ends at the very instant its idle time runs out", async () => {
    const early = await createSession(env, identity, 1);
    const exact = await createSession(env, identity, 1);
    vi.setSystemTime(start + 7 * DAY - 1);
    expect(await getSession(env, early.token)).not.toBeNull();
    vi.setSystemTime(start + 7 * DAY);
    expect(await getSession(env, exact.token)).toBeNull();
  });

  it("never slides past thirty days and ends there", async () => {
    const { token, session } = await createSession(env, identity, 1);
    for (const day of [5, 10, 15, 20, 25, 29]) {
      at(day);
      const read = await getSession(env, token);
      expect(Date.parse(read?.expiresAt ?? "")).toBeLessThanOrEqual(
        start + 30 * DAY,
      );
    }
    expect(sessionRow(session.sessionId)?.expires_at).toBe(
      new Date(start + 30 * DAY).toISOString(),
    );
    at(30.01);
    expect(await getSession(env, token)).toBeNull();
    vi.setSystemTime(start + 30 * DAY);
    expect(await getSession(env, token)).toBeNull();
  });

  it("is not written while more than half its week is left", async () => {
    const { token, session } = await createSession(env, identity, 1);
    const before = sessionRow(session.sessionId);
    at(1);
    expect((await getSession(env, token))?.expiresAt).toBe(
      new Date(start + 7 * DAY).toISOString(),
    );
    at(3.4);
    await getSession(env, token);
    expect(sessionRow(session.sessionId)).toEqual(before);
  });

  it("slides its expiry and last seen time once less than half is left", async () => {
    const { token, session } = await createSession(env, identity, 1);
    at(4);
    await getSession(env, token);
    expect(sessionRow(session.sessionId)).toMatchObject({
      last_seen_at: new Date(start + 4 * DAY).toISOString(),
      expires_at: new Date(start + 11 * DAY).toISOString(),
      ends_at: new Date(start + 30 * DAY).toISOString(),
    });
  });

  it("is read through the same query as an identity change", async () => {
    const { token } = await createSession(env, identity, 1);
    at(5);
    db.sqlite.prepare("UPDATE users SET role = 'ADMIN'").run();
    await expect(getSession(env, token)).resolves.toMatchObject({
      identity: { role: "ADMIN" },
      expiresAt: new Date(start + 12 * DAY).toISOString(),
    });
  });
});

describe("listing sessions", () => {
  it("shows when, which device and where, and never an address", async () => {
    const laptop = await createSession(env, identity, 1, {
      device: "Chrome on Windows",
      place: "Jakarta, ID",
    });
    at(1);
    const phone = await createSession(env, identity, 1, {
      device: "Safari on iOS",
      place: null,
    });

    const listed = await listSessions(env, identity.id);
    expect(listed).toEqual([
      {
        sessionId: phone.session.sessionId,
        createdAt: new Date(start + DAY).toISOString(),
        lastSeenAt: new Date(start + DAY).toISOString(),
        expiresAt: new Date(start + 8 * DAY).toISOString(),
        device: "Safari on iOS",
        place: null,
      },
      {
        sessionId: laptop.session.sessionId,
        createdAt: new Date(start).toISOString(),
        lastSeenAt: new Date(start).toISOString(),
        expiresAt: new Date(start + 7 * DAY).toISOString(),
        device: "Chrome on Windows",
        place: "Jakarta, ID",
      },
    ]);
    for (const entry of listed) {
      expect(Object.keys(entry).sort()).toEqual([
        "createdAt",
        "device",
        "expiresAt",
        "lastSeenAt",
        "place",
        "sessionId",
      ]);
    }
    const columns = db.sqlite
      .prepare("SELECT name FROM pragma_table_info('sessions')")
      .all() as { name: string }[];
    expect(columns.map((column) => column.name).join(" ")).not.toMatch(
      /(^|_)ip($|_)/,
    );
  });

  it("leaves out sessions that ended, expired or belong to someone else", async () => {
    seedUser(db, { id: "user-2", email: "other@example.com" });
    const kept = await createSession(env, identity, 1);
    const revoked = await createSession(env, identity, 1);
    await deleteSessionById(env, identity.id, revoked.session.sessionId);
    await createSession(
      env,
      { ...identity, id: "user-2", email: "other@example.com" },
      1,
    );

    expect(
      (await listSessions(env, identity.id)).map((entry) => entry.sessionId),
    ).toEqual([kept.session.sessionId]);

    at(8);
    expect(
      (await listSessions(env, identity.id)).map((entry) => entry.sessionId),
    ).toEqual([kept.session.sessionId]);

    at(31);
    await expect(listSessions(env, identity.id)).resolves.toEqual([]);
  });

  it("stores no client details a caller did not give", async () => {
    const { session } = await createSession(env, identity, 1);
    expect(sessionRow(session.sessionId)).toMatchObject({
      device: null,
      place: null,
    });
  });
});

describe("the safety catch", () => {
  it("is not confirmed until someone confirms", async () => {
    const { token } = await createSession(env, identity, 1);
    const session = (await getSession(env, token))!;
    expect(isConfirmed(session, Date.now())).toBe(false);
  });

  it("holds for five minutes and not a millisecond more", async () => {
    const { token, session } = await createSession(env, identity, 1);
    await confirmSession(env, session.sessionId, Date.now(), "code");

    const read = (await getSession(env, token))!;
    expect(read.confirmedAt).toBe(new Date(start).toISOString());
    expect(isConfirmed(read, start)).toBe(true);
    expect(isConfirmed(read, start + 5 * 60 * 1000)).toBe(true);
    expect(isConfirmed(read, start + 5 * 60 * 1000 + 1)).toBe(false);
  });

  it("is confirmed from the start when the sign-in that made it was the proof", async () => {
    const created = await createSession(env, identity, 1, undefined, "code");
    expect(created.session.confirmedAt).toBe(new Date(start).toISOString());
    expect(sessionRow(created.session.sessionId)?.confirmed_at).toBe(
      new Date(start).toISOString(),
    );
    const read = (await getSession(env, created.token))!;
    expect(isConfirmed(read, start + 5 * 60 * 1000)).toBe(true);
    expect(isConfirmed(read, start + 5 * 60 * 1000 + 1)).toBe(false);
  });

  it("is confirmed again from the moment of the new confirmation", async () => {
    const { token, session } = await createSession(env, identity, 1);
    await confirmSession(env, session.sessionId, start, "code");
    await confirmSession(
      env,
      session.sessionId,
      start + 10 * 60 * 1000,
      "code",
    );

    const read = (await getSession(env, token))!;
    expect(isConfirmed(read, start + 14 * 60 * 1000)).toBe(true);
    expect(isConfirmed(read, start + 16 * 60 * 1000)).toBe(false);
  });

  it("remembers how a sign-in confirmed its session", async () => {
    for (const method of [
      "password",
      "code",
      "google",
      "github",
      "passkey",
    ] as const) {
      const created = await createSession(env, identity, 1, undefined, method);
      expect(created.session.confirmedBy).toBe(method);
      expect(sessionRow(created.session.sessionId)?.confirmed_by).toBe(method);
      expect((await getSession(env, created.token))!.confirmedBy).toBe(method);
    }
  });

  it("has no way of confirming until someone confirms", async () => {
    const created = await createSession(env, identity, 1);
    expect(created.session.confirmedBy).toBeNull();
    expect(sessionRow(created.session.sessionId)?.confirmed_by).toBeNull();
  });

  it("remembers how the latest confirmation was made", async () => {
    const { token, session } = await createSession(
      env,
      identity,
      1,
      undefined,
      "password",
    );
    await confirmSession(env, session.sessionId, start, "passkey");
    expect((await getSession(env, token))!.confirmedBy).toBe("passkey");
    await confirmSession(env, session.sessionId, start + 1, "code");
    expect((await getSession(env, token))!.confirmedBy).toBe("code");
  });

  it("is confirmed by a method only while the confirmation holds", async () => {
    const { token, session } = await createSession(env, identity, 1);
    await confirmSession(env, session.sessionId, start, "password");
    const read = (await getSession(env, token))!;
    expect(isConfirmedBy(read, start, ["passkey", "code"])).toBe(false);
    expect(isConfirmedBy(read, start, ["password"])).toBe(true);
    await confirmSession(env, session.sessionId, start, "code");
    const again = (await getSession(env, token))!;
    expect(
      isConfirmedBy(again, start + 5 * 60 * 1000, ["passkey", "code"]),
    ).toBe(true);
    expect(
      isConfirmedBy(again, start + 5 * 60 * 1000 + 1, ["passkey", "code"]),
    ).toBe(false);
  });

  it("does not confirm a session that was revoked", async () => {
    const { token, session } = await createSession(env, identity, 1);
    await deleteSession(env, token);
    await confirmSession(env, session.sessionId, Date.now(), "code");
    expect(sessionRow(session.sessionId)?.confirmed_at).toBeNull();
  });
});

describe("when a session last proved who it is", () => {
  const MINUTE = 60 * 1000;

  it("starts as the moment the session was made", async () => {
    const created = await createSession(env, identity, 1);
    const row = sessionRow(created.session.sessionId);
    expect(row?.authenticated_at).toBe(row?.created_at);
    await expect(
      sessionStartedAt(env, created.session.sessionId),
    ).resolves.toBe(start);
  });

  it("is moved by a new proof and not by use, and the session keeps its start", async () => {
    const created = await createSession(env, identity, 1);
    vi.setSystemTime(start + 3 * DAY);
    await getSession(env, created.token);
    await expect(
      sessionStartedAt(env, created.session.sessionId),
    ).resolves.toBe(start);

    vi.setSystemTime(start + 4 * DAY);
    await reauthenticate(env, created.session.sessionId, "password");
    await expect(
      sessionStartedAt(env, created.session.sessionId),
    ).resolves.toBe(start + 4 * DAY);
    expect(sessionRow(created.session.sessionId)?.created_at).toBe(
      new Date(start).toISOString(),
    );
  });

  it.each(["password", "google", "github"] as const)(
    "does not confirm the session when %s proves it again",
    async (method) => {
      const created = await createSession(env, identity, 1);
      vi.setSystemTime(start + MINUTE);
      await reauthenticate(env, created.session.sessionId, method);
      expect(sessionRow(created.session.sessionId)).toMatchObject({
        authenticated_at: new Date(start + MINUTE).toISOString(),
        confirmed_at: null,
        confirmed_by: null,
      });
    },
  );

  it.each(["password", "google", "github"] as const)(
    "leaves a confirmation already made alone when %s proves it again",
    async (method) => {
      const created = await createSession(env, identity, 1, undefined, "code");
      vi.setSystemTime(start + MINUTE);
      await reauthenticate(env, created.session.sessionId, method);
      expect(sessionRow(created.session.sessionId)).toMatchObject({
        confirmed_at: new Date(start).toISOString(),
        confirmed_by: "code",
      });
    },
  );

  it.each(["passkey", "code"] as const)(
    "confirms the session too when %s proves it again",
    async (method) => {
      const created = await createSession(
        env,
        identity,
        1,
        undefined,
        "google",
      );
      vi.setSystemTime(start + MINUTE);
      await reauthenticate(env, created.session.sessionId, method);
      const stamp = new Date(start + MINUTE).toISOString();
      expect(sessionRow(created.session.sessionId)).toMatchObject({
        authenticated_at: stamp,
        confirmed_at: stamp,
        confirmed_by: method,
      });
    },
  );

  it("does nothing to a session that was revoked, or to one that is not there", async () => {
    const created = await createSession(env, identity, 1);
    await deleteSessionById(env, identity.id, created.session.sessionId);
    vi.setSystemTime(start + MINUTE);
    await reauthenticate(env, created.session.sessionId, "passkey");
    await reauthenticate(env, "nobody", "passkey");
    expect(sessionRow(created.session.sessionId)).toMatchObject({
      authenticated_at: new Date(start).toISOString(),
      confirmed_at: null,
    });
    await expect(sessionStartedAt(env, "nobody")).resolves.toBeNull();
  });
});
