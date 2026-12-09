import { decodeBase64Url, encodeBase64Url } from "@pawl/crypto";

import type { Env } from "../env";
import { hashToken, randomToken } from "../lib/crypto";

const CHALLENGE_MS = 5 * 60 * 1000;
const UNNAMED = "Passkey";

export type ChallengePurpose = "register" | "authenticate" | "confirm";

export interface StoredPasskey {
  id: string;
  userId: string;
  publicKey: Uint8Array<ArrayBuffer>;
  signCount: number;
  transports: string[];
  aaguid: string | null;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface NewPasskey {
  id: string;
  userId: string;
  publicKey: Uint8Array;
  signCount: number;
  transports: string[];
  aaguid: string | null;
  name: string;
}

interface PasskeyRow {
  id: string;
  user_id: string;
  public_key: string;
  sign_count: number;
  transports: string;
  aaguid: string | null;
  name: string | null;
  created_at: string;
  last_used_at: string | null;
}

const AUTHENTICATORS: Readonly<Record<string, string>> = {
  "fbfc3007-154e-4ecc-8c0b-6e020557d7bd": "iCloud Keychain",
  "dd4ec289-e01d-41c9-bb89-70fa845d4bf2": "iCloud Keychain",
  "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4": "Google Password Manager",
  "adce0002-35bc-c60a-648b-0b25f1f05503": "Chrome on Mac",
  "08987058-cadc-4b81-b6e1-30de50dcbe96": "Windows Hello",
  "9ddd1817-af5a-4672-a2b9-3e3dd95000a9": "Windows Hello",
  "6028b017-b1d4-4c02-b4b3-afcdafc96bb2": "Windows Hello",
  "bada5566-a7aa-401f-bd96-45619a55120d": "1Password",
  "d548826e-79b4-db40-a3d8-11116f7e8349": "Bitwarden",
  "531126d6-e717-415c-9320-3d9aa6981239": "Dashlane",
  "fdb141b2-5d84-443e-8a35-4698c205a502": "KeePassXC",
  "53414d53-554e-4700-0000-000000000000": "Samsung Pass",
};

export function aaguidName(aaguid: string | null): string {
  return (aaguid && AUTHENTICATORS[aaguid.toLowerCase()]) || UNNAMED;
}

export function counterAllows(stored: number, next: number): boolean {
  return stored === 0 || next > stored;
}

function transportsOf(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((each): each is string => typeof each === "string")
      : [];
  } catch {
    return [];
  }
}

function toPasskey(row: PasskeyRow): StoredPasskey {
  return {
    id: row.id,
    userId: row.user_id,
    publicKey: decodeBase64Url(row.public_key),
    signCount: row.sign_count,
    transports: transportsOf(row.transports),
    aaguid: row.aaguid,
    name: row.name ?? UNNAMED,
    createdAt: row.created_at,
    lastUsedAt: row.last_used_at,
  };
}

const COLUMNS = `id, user_id, public_key, sign_count, transports, aaguid,
                 name, created_at, last_used_at`;

export async function findPasskey(
  env: Env,
  id: string,
): Promise<StoredPasskey | null> {
  const row = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM passkeys WHERE id = ?`,
  )
    .bind(id)
    .first<PasskeyRow>();
  return row ? toPasskey(row) : null;
}

export async function listPasskeys(
  env: Env,
  userId: string,
): Promise<StoredPasskey[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM passkeys WHERE user_id = ?
     ORDER BY created_at, id`,
  )
    .bind(userId)
    .all<PasskeyRow>();
  return results.map(toPasskey);
}

export async function savePasskey(
  env: Env,
  passkey: NewPasskey,
): Promise<boolean> {
  const result = await env.DB.prepare(
    `INSERT INTO passkeys
       (id, user_id, public_key, sign_count, transports, aaguid, name,
        created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO NOTHING`,
  )
    .bind(
      passkey.id,
      passkey.userId,
      encodeBase64Url(passkey.publicKey),
      passkey.signCount,
      JSON.stringify(passkey.transports),
      passkey.aaguid,
      passkey.name,
      new Date().toISOString(),
    )
    .run();
  return result.meta.changes === 1;
}

export async function touchPasskey(
  env: Env,
  id: string,
  signCount: number,
  nowIso: string,
): Promise<boolean> {
  const result = await env.DB.prepare(
    `UPDATE passkeys SET sign_count = ?, last_used_at = ?
     WHERE id = ? AND (sign_count = 0 OR ? > sign_count)`,
  )
    .bind(signCount, nowIso, id, signCount)
    .run();
  return result.meta.changes === 1;
}

export async function deletePasskey(
  env: Env,
  userId: string,
  id: string,
): Promise<boolean> {
  const result = await env.DB.prepare(
    `DELETE FROM passkeys WHERE id = ? AND user_id = ?`,
  )
    .bind(id, userId)
    .run();
  return result.meta.changes === 1;
}

export async function webauthnUserId(
  env: Env,
  userId: string,
): Promise<string> {
  const row = await env.DB.prepare(
    `UPDATE users SET webauthn_user_id = COALESCE(webauthn_user_id, ?)
     WHERE id = ? RETURNING webauthn_user_id`,
  )
    .bind(randomToken(), userId)
    .first<{ webauthn_user_id: string }>();
  if (!row) throw new Error("No such user.");
  return row.webauthn_user_id;
}

export async function findWebauthnUserId(
  env: Env,
  userId: string,
): Promise<string | null> {
  const row = await env.DB.prepare(
    `SELECT webauthn_user_id FROM users WHERE id = ?`,
  )
    .bind(userId)
    .first<{ webauthn_user_id: string | null }>();
  return row?.webauthn_user_id ?? null;
}

export async function storeChallenge(
  env: Env,
  challenge: string,
  purpose: ChallengePurpose,
  userId: string | null,
  sessionId: string | null,
): Promise<void> {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM webauthn_challenges WHERE expires_at < ?`).bind(
      new Date(now).toISOString(),
    ),
    env.DB.prepare(
      `INSERT INTO webauthn_challenges
         (challenge_hash, purpose, user_id, session_id, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    ).bind(
      await hashToken(challenge),
      purpose,
      userId,
      sessionId,
      new Date(now + CHALLENGE_MS).toISOString(),
    ),
  ]);
}

export async function takeChallenge(
  env: Env,
  challenge: string,
  purpose: ChallengePurpose,
  sessionId: string | null,
): Promise<boolean> {
  const now = new Date().toISOString();
  const row = await env.DB.prepare(
    `UPDATE webauthn_challenges SET used_at = ?
     WHERE challenge_hash = ? AND purpose = ? AND session_id IS ?
       AND used_at IS NULL AND expires_at >= ?
     RETURNING challenge_hash`,
  )
    .bind(now, await hashToken(challenge), purpose, sessionId, now)
    .first<{ challenge_hash: string }>();
  return row !== null;
}
