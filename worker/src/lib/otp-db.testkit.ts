import type { DatabaseSync } from "node:sqlite";

import { migratedDb } from "../oidc/db.testkit";

export interface FakeOtpDb {
  DB: { prepare: (sql: string) => unknown };
  sqlite: DatabaseSync;
}

const OURS = /otp_codes|otp_failures/u;

export function fakeOtpDb(fallback?: (sql: string) => unknown): FakeOtpDb {
  const real = migratedDb();
  const prepare = (sql: string) => {
    if (OURS.test(sql)) return real.DB.prepare(sql);
    if (fallback) return fallback(sql);
    throw new Error(`the fake was not taught this statement: ${sql}`);
  };
  return { DB: { prepare }, sqlite: real.sqlite };
}
