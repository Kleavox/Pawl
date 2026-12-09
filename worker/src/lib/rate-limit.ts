import type { Env } from "../env";
import { keyedHash } from "./crypto";

export interface RateLimitResult {
  allowed: boolean;
  retryAfter: number;
}

export async function rateLimit(
  env: Env,
  scope: string,
  subject: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const now = Date.now();
  const bucket = Math.floor(now / (windowSeconds * 1000));
  const key = `rate:${scope}:${await keyedHash(env, subject)}:${bucket}`;
  const retryAfter = Math.max(
    1,
    windowSeconds - (Math.floor(now / 1000) % windowSeconds),
  );

  const counted = await env.DB.prepare(
    `INSERT INTO rate_hits (key, hits, expires_at) VALUES (?, 1, ?)
     ON CONFLICT(key) DO UPDATE SET hits = hits + 1
     RETURNING hits`,
  )
    .bind(key, (bucket + 1) * windowSeconds * 1000)
    .first<{ hits: number }>();
  if (counted?.hits === 1) {
    await env.DB.prepare(`DELETE FROM rate_hits WHERE expires_at <= ?`)
      .bind(now)
      .run();
  }

  return { allowed: (counted?.hits ?? 1) <= limit, retryAfter };
}
