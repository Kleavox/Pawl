import { encodeBase64Url, timingSafeEqual } from "@pawl/crypto";

import type { Env } from "../env";
import { hashSecret, hashToken, hmac } from "./crypto";

const TTL_MS = 600_000;
const WRONG_LIMIT = 3;
export const REST_MS = 900_000;

interface OtpRow {
  code_hash: string;
  expires_at: number;
}

interface Failures {
  failures: number;
  first_at: number;
}

function normalize(email: string): string {
  return email.trim().toLowerCase();
}

const encoder = new TextEncoder();

async function codeHash(env: Env, key: string, code: string): Promise<string> {
  return encodeBase64Url(await hmac(hashSecret(env), `otp ${key} ${code}`));
}

export type OtpPurpose = "otp" | "confirm";

async function keyFor(email: string, purpose: OtpPurpose): Promise<string> {
  return `${purpose}:${await hashToken(normalize(email))}`;
}

function secondsToRest(failures: Failures, now: number): number {
  return Math.max(1, Math.ceil((failures.first_at + REST_MS - now) / 1000));
}

export async function issueOtp(
  env: Env,
  email: string,
  purpose: OtpPurpose = "otp",
): Promise<string> {
  const digits = crypto.getRandomValues(new Uint32Array(1))[0]! % 1000000;
  const code = String(digits).padStart(6, "0");
  const now = Date.now();
  const key = await keyFor(email, purpose);
  const hash = await codeHash(env, key, code);
  await env.DB.prepare(`DELETE FROM otp_codes WHERE expires_at <= ?`)
    .bind(now)
    .run();
  await env.DB.prepare(`DELETE FROM otp_failures WHERE first_at <= ?`)
    .bind(now - REST_MS)
    .run();
  await env.DB.prepare(
    `INSERT INTO otp_codes (key, code_hash, expires_at)
     VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET
       code_hash = excluded.code_hash,
       expires_at = excluded.expires_at`,
  )
    .bind(key, hash, now + TTL_MS)
    .run();
  return code;
}

export async function secondsResting(
  env: Env,
  email: string,
  purpose: OtpPurpose = "otp",
): Promise<number | null> {
  const now = Date.now();
  const row = await env.DB.prepare(
    `SELECT failures, first_at FROM otp_failures WHERE key = ?`,
  )
    .bind(await keyFor(email, purpose))
    .first<Failures>();
  if (!row || row.failures < WRONG_LIMIT) return null;
  return row.first_at + REST_MS > now ? secondsToRest(row, now) : null;
}

export interface OtpVerification {
  status: "ok" | "wrong" | "expired" | "rested";
  attemptsLeft?: number;
  attemptsAllowed?: number;
  restSeconds?: number;
  retryAfter?: number;
}

async function release(env: Env, key: string): Promise<void> {
  const emptied = await env.DB.prepare(
    `DELETE FROM otp_failures WHERE key = ? AND failures <= 1`,
  )
    .bind(key)
    .run();
  if (emptied.meta.changes === 1) return;
  await env.DB.prepare(
    `UPDATE otp_failures SET failures = failures - 1
     WHERE key = ? AND failures > 1`,
  )
    .bind(key)
    .run();
}

export async function verifyOtp(
  env: Env,
  email: string,
  code: string,
  purpose: OtpPurpose = "otp",
): Promise<OtpVerification> {
  const key = await keyFor(email, purpose);
  const now = Date.now();
  const lapsed = now - REST_MS;
  const claimed = await env.DB.prepare(
    `INSERT INTO otp_failures (key, failures, first_at) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET
       failures = CASE WHEN first_at <= ? THEN 1 ELSE failures + 1 END,
       first_at = CASE WHEN first_at <= ? THEN ? ELSE first_at END
     WHERE first_at <= ? OR failures < ?
     RETURNING failures, first_at`,
  )
    .bind(key, now, lapsed, lapsed, now, lapsed, WRONG_LIMIT)
    .first<Failures>();
  if (!claimed) {
    const held = await env.DB.prepare(
      `SELECT failures, first_at FROM otp_failures WHERE key = ?`,
    )
      .bind(key)
      .first<Failures>();
    return {
      status: "rested",
      retryAfter: held ? secondsToRest(held, now) : REST_MS / 1000,
    };
  }

  const row = await env.DB.prepare(
    `SELECT code_hash, expires_at FROM otp_codes WHERE key = ?`,
  )
    .bind(key)
    .first<OtpRow>();
  if (!row) {
    await release(env, key);
    return { status: "expired" };
  }

  if (!(now < row.expires_at)) {
    await env.DB.prepare(`DELETE FROM otp_codes WHERE key = ?`).bind(key).run();
    await release(env, key);
    return { status: "expired" };
  }

  const candidate = await codeHash(env, key, code);
  if (
    timingSafeEqual(encoder.encode(candidate), encoder.encode(row.code_hash))
  ) {
    const consumed = await env.DB.prepare(
      `DELETE FROM otp_codes WHERE key = ? AND code_hash = ?`,
    )
      .bind(key, row.code_hash)
      .run();
    if (consumed.meta.changes !== 1) {
      await release(env, key);
      return { status: "expired" };
    }
    await env.DB.prepare(`DELETE FROM otp_failures WHERE key = ?`)
      .bind(key)
      .run();
    return { status: "ok" };
  }

  if (claimed.failures >= WRONG_LIMIT) {
    return { status: "rested", retryAfter: secondsToRest(claimed, now) };
  }
  return {
    status: "wrong",
    attemptsLeft: WRONG_LIMIT - claimed.failures,
    attemptsAllowed: WRONG_LIMIT,
    restSeconds: REST_MS / 1000,
  };
}
