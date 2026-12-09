import type { Env } from "../env";

export async function putEphemeral(
  env: Env,
  key: string,
  value: unknown,
  ttlSeconds: number,
): Promise<void> {
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM ephemeral WHERE expires_at <= ?`).bind(now),
    env.DB.prepare(
      `INSERT INTO ephemeral (key, value, expires_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET
         value = excluded.value,
         expires_at = excluded.expires_at`,
    ).bind(key, JSON.stringify(value), now + ttlSeconds * 1000),
  ]);
}

export async function getEphemeral<T>(
  env: Env,
  key: string,
): Promise<T | null> {
  const row = await env.DB.prepare(
    `SELECT value FROM ephemeral WHERE key = ? AND expires_at > ?`,
  )
    .bind(key, Date.now())
    .first<{ value: string }>();
  return row ? (JSON.parse(row.value) as T) : null;
}

export async function takeEphemeral<T>(
  env: Env,
  key: string,
): Promise<T | null> {
  const row = await env.DB.prepare(
    `DELETE FROM ephemeral WHERE key = ? AND expires_at > ? RETURNING value`,
  )
    .bind(key, Date.now())
    .first<{ value: string }>();
  return row ? (JSON.parse(row.value) as T) : null;
}

export async function claimEphemeral(
  env: Env,
  key: string,
  ttlSeconds: number,
): Promise<boolean> {
  const now = Date.now();
  const row = await env.DB.prepare(
    `INSERT INTO ephemeral (key, value, expires_at) VALUES (?, 'true', ?)
     ON CONFLICT(key) DO UPDATE SET
       value = excluded.value,
       expires_at = excluded.expires_at
     WHERE ephemeral.expires_at <= ?
     RETURNING key`,
  )
    .bind(key, now + ttlSeconds * 1000, now)
    .first<{ key: string }>();
  return row !== null;
}
