import type { PasswordCredential } from "@pawl/crypto";

import type { Env } from "../env";
import { hashAuthVerifier } from "../lib/crypto";

export interface StoredPassword {
  kdfSalt: string;
  verifierHash: string;
}

export async function findPassword(
  env: Env,
  userId: string,
): Promise<StoredPassword | null> {
  const row = await env.DB.prepare(
    `SELECT kdf_salt, verifier_hash FROM passwords WHERE user_id = ?`,
  )
    .bind(userId)
    .first<{ kdf_salt: string; verifier_hash: string }>();
  return row
    ? { kdfSalt: row.kdf_salt, verifierHash: row.verifier_hash }
    : null;
}

export async function preparePasswordUpsert(
  env: Env,
  userId: string,
  credential: PasswordCredential,
): Promise<D1PreparedStatement> {
  return env.DB.prepare(
    `INSERT INTO passwords (user_id, kdf_salt, verifier_hash)
     VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       kdf_salt = excluded.kdf_salt,
       verifier_hash = excluded.verifier_hash,
       updated_at = datetime('now')`,
  ).bind(
    userId,
    credential.salt,
    await hashAuthVerifier(credential.authVerifier),
  );
}
