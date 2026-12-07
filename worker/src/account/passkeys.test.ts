import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { hashToken } from "../lib/crypto";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";
import {
  aaguidName,
  counterAllows,
  deletePasskey,
  findPasskey,
  listPasskeys,
  savePasskey,
  storeChallenge,
  takeChallenge,
  touchPasskey,
  webauthnUserId,
} from "./passkeys";

const START = Date.parse("2026-12-06T00:00:00.000Z");
const MINUTE = 60 * 1000;

let db: TestDb;
let env: Env;

function at(ms: number): void {
  vi.setSystemTime(START + ms);
}

function passkey(id: string, userId = "u1") {
  return {
    id,
    userId,
    publicKey: new Uint8Array([1, 2, 3, 4]),
    signCount: 0,
    transports: ["internal"],
    aaguid: "fbfc3007-154e-4ecc-8c0b-6e020557d7bd",
    name: "iCloud Keychain",
  };
}

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ["Date"] });
  db = migratedDb();
  seedUser(db, { id: "u1", email: "one@product.test", username: "one" });
  seedUser(db, { id: "u2", email: "two@product.test", username: "two" });
  env = { DB: db.DB } as unknown as Env;
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a challenge", () => {
  it("is stored as its hash and never as the value", async () => {
    await storeChallenge(env, "the-challenge", "authenticate", null, null);
    const rows = db.sqlite
      .prepare("SELECT * FROM webauthn_challenges")
      .all() as Array<Record<string, unknown>>;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.challenge_hash).toBe(await hashToken("the-challenge"));
    expect(JSON.stringify(rows)).not.toContain("the-challenge");
  });

  it("is taken once", async () => {
    await storeChallenge(env, "c1", "authenticate", null, null);
    await expect(takeChallenge(env, "c1", "authenticate", null)).resolves.toBe(
      true,
    );
    await expect(takeChallenge(env, "c1", "authenticate", null)).resolves.toBe(
      false,
    );
  });

  it("is refused when it was never issued", async () => {
    await expect(
      takeChallenge(env, "nope", "authenticate", null),
    ).resolves.toBe(false);
  });

  it("holds for five minutes and not a millisecond more", async () => {
    await storeChallenge(env, "on-time", "authenticate", null, null);
    await storeChallenge(env, "late", "authenticate", null, null);
    at(5 * MINUTE);
    await expect(
      takeChallenge(env, "on-time", "authenticate", null),
    ).resolves.toBe(true);
    at(5 * MINUTE + 1);
    await expect(
      takeChallenge(env, "late", "authenticate", null),
    ).resolves.toBe(false);
  });

  it("serves only the purpose it was issued for", async () => {
    await storeChallenge(env, "c2", "register", "u1", "s1");
    await expect(takeChallenge(env, "c2", "confirm", "s1")).resolves.toBe(
      false,
    );
    await expect(takeChallenge(env, "c2", "authenticate", null)).resolves.toBe(
      false,
    );
    await expect(takeChallenge(env, "c2", "register", "s1")).resolves.toBe(
      true,
    );
  });

  it("serves only the session it was issued to", async () => {
    await storeChallenge(env, "c3", "confirm", "u1", "s1");
    await expect(takeChallenge(env, "c3", "confirm", "s2")).resolves.toBe(
      false,
    );
    await expect(takeChallenge(env, "c3", "confirm", null)).resolves.toBe(
      false,
    );
    await expect(takeChallenge(env, "c3", "confirm", "s1")).resolves.toBe(true);
  });

  it("is not served to a session when it was issued to nobody", async () => {
    await storeChallenge(env, "c4", "authenticate", null, null);
    await expect(takeChallenge(env, "c4", "authenticate", "s1")).resolves.toBe(
      false,
    );
  });

  it("clears the expired ones away when a new one is issued", async () => {
    await storeChallenge(env, "old", "authenticate", null, null);
    at(6 * MINUTE);
    await storeChallenge(env, "new", "authenticate", null, null);
    const rows = db.sqlite
      .prepare("SELECT challenge_hash FROM webauthn_challenges")
      .all();
    expect(rows).toEqual([{ challenge_hash: await hashToken("new") }]);
  });
});

describe("the sign count rule", () => {
  it("refuses only when the stored count is above zero and the new one is not higher", () => {
    expect(counterAllows(0, 0)).toBe(true);
    expect(counterAllows(0, 7)).toBe(true);
    expect(counterAllows(5, 6)).toBe(true);
    expect(counterAllows(5, 5)).toBe(false);
    expect(counterAllows(5, 4)).toBe(false);
    expect(counterAllows(5, 0)).toBe(false);
  });
});

describe("stored passkeys", () => {
  it("round-trips a passkey with its public key and transports", async () => {
    await expect(savePasskey(env, passkey("cred-1"))).resolves.toBe(true);
    const found = await findPasskey(env, "cred-1");
    expect(found).toMatchObject({
      id: "cred-1",
      userId: "u1",
      signCount: 0,
      transports: ["internal"],
      aaguid: "fbfc3007-154e-4ecc-8c0b-6e020557d7bd",
      name: "iCloud Keychain",
      lastUsedAt: null,
    });
    expect([...found!.publicKey]).toEqual([1, 2, 3, 4]);
  });

  it("does not store a credential id twice", async () => {
    await savePasskey(env, passkey("cred-1"));
    await expect(savePasskey(env, passkey("cred-1", "u2"))).resolves.toBe(
      false,
    );
    expect((await findPasskey(env, "cred-1"))!.userId).toBe("u1");
  });

  it("finds nothing for an unknown id", async () => {
    await expect(findPasskey(env, "missing")).resolves.toBeNull();
  });

  it("lists only the person's own, oldest first, without the key", async () => {
    await savePasskey(env, passkey("cred-1"));
    at(MINUTE);
    await savePasskey(env, passkey("cred-2"));
    await savePasskey(env, passkey("cred-3", "u2"));
    const listed = await listPasskeys(env, "u1");
    expect(listed.map((each) => each.id)).toEqual(["cred-1", "cred-2"]);
  });

  it("records a use, with the new count and the time", async () => {
    await savePasskey(env, passkey("cred-1"));
    const stamp = new Date(START + MINUTE).toISOString();
    await expect(touchPasskey(env, "cred-1", 3, stamp)).resolves.toBe(true);
    expect(await findPasskey(env, "cred-1")).toMatchObject({
      signCount: 3,
      lastUsedAt: stamp,
    });
  });

  it("keeps a count of zero at zero on every use", async () => {
    await savePasskey(env, passkey("cred-1"));
    for (let use = 0; use < 3; use += 1) {
      const stamp = new Date(START + use * MINUTE).toISOString();
      await expect(touchPasskey(env, "cred-1", 0, stamp)).resolves.toBe(true);
    }
    expect((await findPasskey(env, "cred-1"))!.signCount).toBe(0);
  });

  it("will not move the count back or sideways, and says so", async () => {
    await savePasskey(env, passkey("cred-1"));
    const stamp = new Date(START).toISOString();
    await touchPasskey(env, "cred-1", 5, stamp);
    await expect(touchPasskey(env, "cred-1", 5, stamp)).resolves.toBe(false);
    await expect(touchPasskey(env, "cred-1", 4, stamp)).resolves.toBe(false);
    await expect(touchPasskey(env, "cred-1", 0, stamp)).resolves.toBe(false);
    expect((await findPasskey(env, "cred-1"))!.signCount).toBe(5);
  });

  it("deletes only the owner's passkey", async () => {
    await savePasskey(env, passkey("cred-1"));
    await expect(deletePasskey(env, "u2", "cred-1")).resolves.toBe(false);
    expect(await findPasskey(env, "cred-1")).not.toBeNull();
    await expect(deletePasskey(env, "u1", "cred-1")).resolves.toBe(true);
    expect(await findPasskey(env, "cred-1")).toBeNull();
  });
});

describe("the user handle", () => {
  it("is random, long, stable for a person and different between people", async () => {
    const first = await webauthnUserId(env, "u1");
    expect(await webauthnUserId(env, "u1")).toBe(first);
    const other = await webauthnUserId(env, "u2");
    expect(other).not.toBe(first);
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    expect(first).not.toContain("u1");
    expect(first).not.toContain("one@");
  });
});

describe("the authenticator's name", () => {
  it("comes from a small map of known authenticators", () => {
    expect(aaguidName("fbfc3007-154e-4ecc-8c0b-6e020557d7bd")).toBe(
      "iCloud Keychain",
    );
    expect(aaguidName("FBFC3007-154E-4ECC-8C0B-6E020557D7BD")).toBe(
      "iCloud Keychain",
    );
  });

  it("is Passkey for an unknown or empty one", () => {
    expect(aaguidName("11111111-2222-3333-4444-555555555555")).toBe("Passkey");
    expect(aaguidName("00000000-0000-0000-0000-000000000000")).toBe("Passkey");
    expect(aaguidName(null)).toBe("Passkey");
  });
});
