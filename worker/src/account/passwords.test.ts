import type { PasswordCredential } from "@pawl/crypto";
import { beforeEach, describe, expect, it } from "vitest";

import type { Env } from "../env";
import { hashAuthVerifier, verifyAuthVerifier } from "../lib/crypto";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";
import { findPassword, preparePasswordUpsert } from "./passwords";

let db: TestDb;
let env: Env;

const first: PasswordCredential = {
  salt: "s".repeat(22),
  authVerifier: "v".repeat(43),
};
const second: PasswordCredential = {
  salt: "t".repeat(22),
  authVerifier: "w".repeat(43),
};

beforeEach(() => {
  db = migratedDb();
  env = { DB: db.DB } as unknown as Env;
  seedUser(db, { id: "u1", email: "ana@product.test" });
});

describe("passwords", () => {
  it("finds nothing for a user with no password", async () => {
    expect(await findPassword(env, "u1")).toBeNull();
  });

  it("keeps the salt and only a hash of the verifier", async () => {
    await (await preparePasswordUpsert(env, "u1", first)).run();
    const stored = await findPassword(env, "u1");
    expect(stored?.kdfSalt).toBe(first.salt);
    expect(stored?.verifierHash).toBe(
      await hashAuthVerifier(first.authVerifier),
    );
    expect(stored?.verifierHash).not.toContain(first.authVerifier);
    expect(
      await verifyAuthVerifier(first.authVerifier, stored!.verifierHash),
    ).toBe(true);
    expect(
      await verifyAuthVerifier(second.authVerifier, stored!.verifierHash),
    ).toBe(false);
  });

  it("replaces the first credential with the second", async () => {
    await (await preparePasswordUpsert(env, "u1", first)).run();
    await (await preparePasswordUpsert(env, "u1", second)).run();
    const stored = await findPassword(env, "u1");
    expect(stored?.kdfSalt).toBe(second.salt);
    expect(
      await verifyAuthVerifier(second.authVerifier, stored!.verifierHash),
    ).toBe(true);
    expect(
      db.sqlite.prepare("SELECT COUNT(*) AS n FROM passwords").get(),
    ).toEqual({ n: 1 });
  });

  it("goes with the user", async () => {
    await (await preparePasswordUpsert(env, "u1", first)).run();
    db.sqlite.prepare("DELETE FROM users WHERE id = 'u1'").run();
    expect(await findPassword(env, "u1")).toBeNull();
    expect(
      db.sqlite.prepare("SELECT COUNT(*) AS n FROM passwords").get(),
    ).toEqual({ n: 0 });
  });
});
