import { beforeEach, describe, expect, it } from "vitest";

import type { Env } from "../env";
import { createSession } from "../lib/session";
import { migratedDb, seedClient, seedUser, type TestDb } from "./db.testkit";
import {
  findGrant,
  findGrantBySubject,
  grantIdForRefreshToken,
  issueRefreshToken,
  recordGrant,
  recordSessionClient,
  revokeGrant,
  rotateRefreshToken,
} from "./grants";

const CLIENT = "docs-access";
const SUBJECT = "pairwise-1";
const ALL = ["openid", "email", "profile"];

let db: TestDb;
let env: Env;
let sessionId: string;

function grantFor(scopes: string[]) {
  return recordGrant(env, "user-1", CLIENT, SUBJECT, scopes);
}

beforeEach(async () => {
  db = migratedDb();
  seedUser(db, { id: "user-1", email: "owner@product.test" });
  seedClient(db, {
    id: CLIENT,
    redirectUris: ["https://team.cloudflareaccess.com/cdn-cgi/access/callback"],
    firstParty: false,
  });
  seedClient(db, {
    id: "other",
    redirectUris: ["https://other.test/cb"],
    firstParty: false,
  });
  env = { DB: db.DB } as Env;
  sessionId = (
    await createSession(
      env,
      {
        id: "user-1",
        email: "owner@product.test",
        username: null,
        role: "USER",
      },
      1,
    )
  ).session.sessionId;
});

describe("grants", () => {
  it("records what the person agreed to", async () => {
    await grantFor(["openid", "email"]);
    expect(await findGrant(env, "user-1", CLIENT)).toMatchObject({
      userId: "user-1",
      clientId: CLIENT,
      scopes: ["openid", "email"],
    });
  });

  it("widens an existing grant rather than shrinking it on a narrower sign-in", async () => {
    await grantFor(["openid", "email"]);
    await grantFor(["openid", "profile"]);
    const grant = await findGrant(env, "user-1", CLIENT);
    expect(grant?.scopes.sort()).toEqual(["email", "openid", "profile"]);
  });

  it("forgets a revoked grant entirely", async () => {
    await revokeGrant(env, (await grantFor(["openid"])).id);
    expect(await findGrant(env, "user-1", CLIENT)).toBeNull();
  });

  it("starts a grant afresh after revocation, without the old scopes", async () => {
    await revokeGrant(env, (await grantFor(["openid", "email"])).id);
    await grantFor(["openid"]);
    expect((await findGrant(env, "user-1", CLIENT))?.scopes).toEqual([
      "openid",
    ]);
  });
});

describe("grants by subject", () => {
  it("find the live grant behind the sub a client was given", async () => {
    await grantFor(["openid"]);
    expect(await findGrantBySubject(env, CLIENT, SUBJECT)).toMatchObject({
      userId: "user-1",
      scopes: ["openid"],
    });
  });

  it("find nothing once the grant is revoked", async () => {
    await revokeGrant(env, (await grantFor(["openid"])).id);
    expect(await findGrantBySubject(env, CLIENT, SUBJECT)).toBeNull();
  });

  it("find nothing for the same sub under another client", async () => {
    await grantFor(["openid"]);
    expect(await findGrantBySubject(env, "other", SUBJECT)).toBeNull();
  });
});

describe("refresh tokens", () => {
  it("stores the hash of the token, never the token itself", async () => {
    const raw = await issueRefreshToken(
      env,
      (await grantFor(["openid"])).id,
      sessionId,
    );
    const stored = JSON.stringify(
      db.sqlite.prepare("SELECT * FROM oauth_refresh_tokens").all(),
    );
    expect(stored).not.toContain(raw);
  });

  it("rotate on use, and hand back the grant they belong to", async () => {
    const grant = await grantFor(["openid", "email"]);
    const first = await issueRefreshToken(env, grant.id, sessionId);
    const rotated = await rotateRefreshToken(env, first, CLIENT, ALL);
    expect(rotated.kind).toBe("rotated");
    if (rotated.kind !== "rotated") return;
    expect(rotated.raw).not.toBe(first);
    expect(rotated.grant).toMatchObject({
      id: grant.id,
      userId: "user-1",
      subject: SUBJECT,
    });
  });

  it("hand back every scope of the grant when the client allows them all", async () => {
    const grant = await grantFor(["openid", "email", "profile"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    expect(await rotateRefreshToken(env, raw, CLIENT, ALL)).toMatchObject({
      kind: "rotated",
      scopes: ["openid", "email", "profile"],
    });
  });

  it("hand back only the grant's scopes the client may still have, in the grant's order", async () => {
    const grant = await grantFor(["openid", "email", "profile"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    expect(
      await rotateRefreshToken(env, raw, CLIENT, ["profile", "openid", "x"]),
    ).toMatchObject({ kind: "rotated", scopes: ["openid", "profile"] });
    expect(await findGrant(env, "user-1", CLIENT)).toMatchObject({
      scopes: ["openid", "email", "profile"],
    });
  });

  it("hand back only the scopes asked for, in the grant's order, when each is granted and allowed", async () => {
    const grant = await grantFor(["openid", "email", "profile"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    const rotated = await rotateRefreshToken(env, raw, CLIENT, ALL, [
      "profile",
      "openid",
      "profile",
    ]);
    expect(rotated).toMatchObject({
      kind: "rotated",
      scopes: ["openid", "profile"],
    });
    expect(await findGrant(env, "user-1", CLIENT)).toMatchObject({
      scopes: ["openid", "email", "profile"],
    });
  });

  it("refuse a scope asked for that is not granted, not allowed, or leaves openid out, and are not used up", async () => {
    const grant = await grantFor(["openid", "email"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    for (const [label, allowed, asked] of [
      ["not granted", ALL, ["openid", "profile"]],
      ["unknown", ALL, ["openid", "admin"]],
      ["no openid", ALL, ["email"]],
      ["no longer allowed", ["openid"], ["openid", "email"]],
    ] as const) {
      expect(
        (await rotateRefreshToken(env, raw, CLIENT, [...allowed], [...asked]))
          .kind,
        label,
      ).toBe("scope_refused");
    }
    expect(
      db.sqlite.prepare("SELECT replaced_by FROM oauth_refresh_tokens").all(),
    ).toEqual([{ replaced_by: null }]);
    expect(
      await rotateRefreshToken(env, raw, CLIENT, ALL, ["openid"]),
    ).toMatchObject({ kind: "rotated", scopes: ["openid"] });
  });

  it("revoke the whole grant when a retired token is replayed asking for a scope it does not have", async () => {
    const grant = await grantFor(["openid", "email"]);
    const first = await issueRefreshToken(env, grant.id, sessionId);
    expect((await rotateRefreshToken(env, first, CLIENT, ALL)).kind).toBe(
      "rotated",
    );
    expect(
      (await rotateRefreshToken(env, first, CLIENT, ALL, ["admin"])).kind,
    ).toBe("rejected");
    expect(await findGrant(env, "user-1", CLIENT)).toBeNull();
  });

  it("say the scope is lost, and are not used up, when openid is no longer allowed", async () => {
    const grant = await grantFor(["openid", "email"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    expect(
      (await rotateRefreshToken(env, raw, CLIENT, ["email", "profile"])).kind,
    ).toBe("scope_refused");
    expect(
      db.sqlite.prepare("SELECT replaced_by FROM oauth_refresh_tokens").all(),
    ).toEqual([{ replaced_by: null }]);
    expect(await findGrant(env, "user-1", CLIENT)).not.toBeNull();
    expect(
      (await rotateRefreshToken(env, raw, CLIENT, ["openid", "email"])).kind,
    ).toBe("rotated");
  });

  it("are still refused outright, never as a lost scope, for every reason they were refused before", async () => {
    const lost = ["email"];
    const grant = await grantFor(["openid", "email"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    expect((await rotateRefreshToken(env, raw, "other", lost)).kind).toBe(
      "rejected",
    );
    expect((await rotateRefreshToken(env, "invented", CLIENT, lost)).kind).toBe(
      "rejected",
    );
    const later = Date.now() + 31 * 24 * 60 * 60 * 1000;
    expect(
      (await rotateRefreshToken(env, raw, CLIENT, lost, [], later)).kind,
    ).toBe("rejected");
    db.sqlite
      .prepare("UPDATE sessions SET revoked_at = datetime('now') WHERE id = ?")
      .run(sessionId);
    expect((await rotateRefreshToken(env, raw, CLIENT, lost)).kind).toBe(
      "rejected",
    );
    db.sqlite.prepare("UPDATE sessions SET revoked_at = NULL").run();
    await revokeGrant(env, grant.id);
    expect((await rotateRefreshToken(env, raw, CLIENT, lost)).kind).toBe(
      "rejected",
    );
  });

  it("revoke the whole grant when a retired token is replayed, even once openid is no longer allowed", async () => {
    const grant = await grantFor(["openid", "email"]);
    const first = await issueRefreshToken(env, grant.id, sessionId);
    expect((await rotateRefreshToken(env, first, CLIENT, ALL)).kind).toBe(
      "rotated",
    );
    expect((await rotateRefreshToken(env, first, CLIENT, ["email"])).kind).toBe(
      "rejected",
    );
    expect(await findGrant(env, "user-1", CLIENT)).toBeNull();
  });

  it("revoke the whole grant when a retired token is replayed", async () => {
    const grant = await grantFor(["openid", "email"]);
    const first = await issueRefreshToken(env, grant.id, sessionId);
    const rotated = await rotateRefreshToken(env, first, CLIENT, ALL);
    expect((await rotateRefreshToken(env, first, CLIENT, ALL)).kind).toBe(
      "rejected",
    );
    expect(await findGrant(env, "user-1", CLIENT)).toBeNull();
    if (rotated.kind !== "rotated") throw new Error("did not rotate");
    expect((await rotateRefreshToken(env, rotated.raw, CLIENT, ALL)).kind).toBe(
      "rejected",
    );
  });

  it("refuse a token presented by a client it was not issued to", async () => {
    const raw = await issueRefreshToken(
      env,
      (await grantFor(["openid"])).id,
      sessionId,
    );
    expect((await rotateRefreshToken(env, raw, "other", ALL)).kind).toBe(
      "rejected",
    );
  });

  it("refuse an expired token", async () => {
    const raw = await issueRefreshToken(
      env,
      (await grantFor(["openid"])).id,
      sessionId,
    );
    const later = Date.now() + 31 * 24 * 60 * 60 * 1000;
    expect(
      (await rotateRefreshToken(env, raw, CLIENT, ALL, [], later)).kind,
    ).toBe("rejected");
  });

  it("die with the grant they belong to", async () => {
    const grant = await grantFor(["openid"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    await revokeGrant(env, grant.id);
    expect((await rotateRefreshToken(env, raw, CLIENT, ALL)).kind).toBe(
      "rejected",
    );
  });

  it("name the grant they belong to, but only to the client holding them", async () => {
    const grant = await grantFor(["openid"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    expect(await grantIdForRefreshToken(env, raw, CLIENT)).toBe(grant.id);
    expect(await grantIdForRefreshToken(env, raw, "other")).toBeNull();
    expect(await grantIdForRefreshToken(env, "invented", CLIENT)).toBeNull();
  });

  it("keep the session they were first issued in, through every rotation", async () => {
    const grant = await grantFor(["openid"]);
    const first = await issueRefreshToken(env, grant.id, sessionId);
    const second = await rotateRefreshToken(env, first, CLIENT, ALL);
    if (second.kind !== "rotated") throw new Error("did not rotate");
    expect(second.sessionId).toBe(sessionId);
    const third = await rotateRefreshToken(env, second.raw, CLIENT, ALL);
    if (third.kind !== "rotated") throw new Error("did not rotate");
    expect(third.sessionId).toBe(sessionId);
    expect(
      db.sqlite
        .prepare("SELECT DISTINCT session_id FROM oauth_refresh_tokens")
        .all(),
    ).toEqual([{ session_id: sessionId }]);
  });

  it("are refused once the session they were issued in has ended, and are not used up", async () => {
    const grant = await grantFor(["openid"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    db.sqlite
      .prepare("UPDATE sessions SET revoked_at = datetime('now') WHERE id = ?")
      .run(sessionId);
    expect((await rotateRefreshToken(env, raw, CLIENT, ALL)).kind).toBe(
      "rejected",
    );
    expect(
      db.sqlite.prepare("SELECT replaced_by FROM oauth_refresh_tokens").all(),
    ).toEqual([{ replaced_by: null }]);
    expect(await findGrant(env, "user-1", CLIENT)).not.toBeNull();
  });

  it("keep working when the session only ran out of idle time, and keep its session", async () => {
    const grant = await grantFor(["openid"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    db.sqlite
      .prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'")
      .run();
    const rotated = await rotateRefreshToken(env, raw, CLIENT, ALL);
    expect(rotated.kind).toBe("rotated");
    if (rotated.kind !== "rotated") return;
    expect(rotated.sessionId).toBe(sessionId);
    expect((await rotateRefreshToken(env, rotated.raw, CLIENT, ALL)).kind).toBe(
      "rotated",
    );
  });

  it("are refused when the session's absolute end has passed", async () => {
    const grant = await grantFor(["openid"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    db.sqlite
      .prepare("UPDATE sessions SET ends_at = '2000-01-01T00:00:00.000Z'")
      .run();
    expect((await rotateRefreshToken(env, raw, CLIENT, ALL)).kind).toBe(
      "rejected",
    );
  });

  it("are refused when the person's sessions were all invalidated, or the person is disabled", async () => {
    const grant = await grantFor(["openid"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    db.sqlite.prepare("UPDATE users SET auth_version = 2").run();
    expect((await rotateRefreshToken(env, raw, CLIENT, ALL)).kind).toBe(
      "rejected",
    );

    db.sqlite.prepare("UPDATE users SET auth_version = 1").run();
    expect((await rotateRefreshToken(env, raw, CLIENT, ALL)).kind).toBe(
      "rotated",
    );

    const again = await issueRefreshToken(env, grant.id, sessionId);
    db.sqlite.prepare("UPDATE users SET disabled_at = datetime('now')").run();
    expect((await rotateRefreshToken(env, again, CLIENT, ALL)).kind).toBe(
      "rejected",
    );
  });

  it("do not make the session any longer", async () => {
    const grant = await grantFor(["openid"]);
    const raw = await issueRefreshToken(env, grant.id, sessionId);
    const before = db.sqlite.prepare("SELECT * FROM sessions").get();
    await rotateRefreshToken(env, raw, CLIENT, ALL);
    expect(db.sqlite.prepare("SELECT * FROM sessions").get()).toEqual(before);
  });

  it("go with the session row when it is deleted", async () => {
    const grant = await grantFor(["openid"]);
    await issueRefreshToken(env, grant.id, sessionId);
    db.sqlite.prepare("DELETE FROM sessions").run();
    expect(
      db.sqlite.prepare("SELECT COUNT(*) AS n FROM oauth_refresh_tokens").get(),
    ).toEqual({ n: 0 });
  });

  it("refuse a token nobody issued", async () => {
    expect((await rotateRefreshToken(env, "invented", CLIENT, ALL)).kind).toBe(
      "rejected",
    );
  });
});

describe("the clients a session signed in to", () => {
  it("are recorded once each, and go with the session", async () => {
    await recordSessionClient(env, sessionId, CLIENT);
    await recordSessionClient(env, sessionId, CLIENT);
    await recordSessionClient(env, sessionId, "other");
    expect(
      db.sqlite
        .prepare(
          "SELECT client_id FROM session_clients WHERE session_id = ? ORDER BY client_id",
        )
        .all(sessionId),
    ).toEqual([{ client_id: CLIENT }, { client_id: "other" }]);
    db.sqlite.prepare("DELETE FROM sessions").run();
    expect(
      db.sqlite.prepare("SELECT COUNT(*) AS n FROM session_clients").get(),
    ).toEqual({ n: 0 });
  });

  it("cannot be recorded for a session that does not exist", async () => {
    await expect(recordSessionClient(env, "nobody", CLIENT)).rejects.toThrow();
  });
});
