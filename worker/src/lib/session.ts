import type { ConfirmMethod, Identity, SessionIdentity } from "@pawl/protocol";
import type { Env } from "../env";
import { SESSION_COOKIE } from "./config";
import { readCookie } from "./cookie-read";
import { SESSION_LIMIT_SECONDS, SESSION_TTL_SECONDS } from "./cookies";
import { hashToken, randomToken } from "./crypto";

const IDLE_MS = SESSION_TTL_SECONDS * 1000;
const LIMIT_MS = SESSION_LIMIT_SECONDS * 1000;
const CONFIRMATION_MS = 5 * 60 * 1000;
const FORGET_MS = 30 * 24 * 60 * 60 * 1000;

export interface SessionClient {
  device: string | null;
  place: string | null;
}

export interface SessionDevice extends SessionClient {
  sessionId: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface CreatedSession {
  token: string;
  session: SessionIdentity;
}

interface SessionRow {
  id: string;
  user_id: string;
  expires_at: string;
  ends_at: string;
  confirmed_at: string | null;
  confirmed_by: ConfirmMethod | null;
  email: string;
  username: string | null;
  role: Identity["role"];
}

const alive = (table = "") =>
  `${table}revoked_at IS NULL AND ${table}expires_at > ? AND ${table}ends_at > ?`;

const open = (table = "") =>
  `${table}revoked_at IS NULL AND ${table}ends_at > ?`;

export async function createSession(
  env: Env,
  identity: Identity,
  authVersion: number,
  client?: SessionClient,
  confirmedBy?: ConfirmMethod,
): Promise<CreatedSession> {
  const token = randomToken();
  const sessionId = await hashToken(token);
  const now = Date.now();
  const stamp = new Date(now).toISOString();
  const expiresAt = new Date(now + IDLE_MS).toISOString();
  const forgotten = new Date(now - FORGET_MS).toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM sessions
       WHERE user_id = ? AND (ends_at < ? OR revoked_at < ?)`,
    ).bind(identity.id, forgotten, forgotten),
    env.DB.prepare(
      `INSERT INTO sessions
         (id, user_id, auth_version, created_at, authenticated_at,
          last_seen_at, expires_at, ends_at, device, place, confirmed_at,
          confirmed_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(
      sessionId,
      identity.id,
      authVersion,
      stamp,
      stamp,
      stamp,
      expiresAt,
      new Date(now + LIMIT_MS).toISOString(),
      client?.device ?? null,
      client?.place ?? null,
      confirmedBy ? stamp : null,
      confirmedBy ?? null,
    ),
  ]);

  return {
    token,
    session: {
      identity,
      sessionId,
      expiresAt,
      confirmedAt: confirmedBy ? stamp : null,
      confirmedBy: confirmedBy ?? null,
    },
  };
}

export async function getSession(
  env: Env,
  token: string,
): Promise<SessionIdentity | null> {
  return sessionById(env, await hashToken(token));
}

const SESSION_COLUMNS = `s.id, s.user_id, s.expires_at, s.ends_at, s.confirmed_at,
            s.confirmed_by, u.email, u.username, u.role`;

function identityOf(row: SessionRow, expiresAt: string): SessionIdentity {
  return {
    identity: {
      id: row.user_id,
      email: row.email,
      username: row.username,
      role: row.role,
    },
    sessionId: row.id,
    expiresAt,
    confirmedAt: row.confirmed_at,
    confirmedBy: row.confirmed_by,
  };
}

export async function sessionById(
  env: Env,
  sessionId: string,
): Promise<SessionIdentity | null> {
  const now = Date.now();
  const stamp = new Date(now).toISOString();
  const row = await env.DB.prepare(
    `SELECT ${SESSION_COLUMNS}
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND ${alive("s.")}
       AND s.auth_version = u.auth_version AND u.disabled_at IS NULL`,
  )
    .bind(sessionId, stamp, stamp)
    .first<SessionRow>();
  if (!row) return null;
  return identityOf(row, await slide(env, row, now));
}

export async function sessionHeld(
  env: Env,
  sessionId: string,
  now: number = Date.now(),
): Promise<SessionIdentity | null> {
  const row = await env.DB.prepare(
    `SELECT ${SESSION_COLUMNS}
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.id = ? AND ${open("s.")}
       AND s.auth_version = u.auth_version AND u.disabled_at IS NULL`,
  )
    .bind(sessionId, new Date(now).toISOString())
    .first<SessionRow>();
  return row ? identityOf(row, row.expires_at) : null;
}

export async function sessionOpen(
  env: Env,
  sessionId: string,
  now: number = Date.now(),
): Promise<boolean> {
  return (await sessionHeld(env, sessionId, now)) !== null;
}

export async function sessionStartedAt(
  env: Env,
  sessionId: string,
): Promise<number | null> {
  const row = await env.DB.prepare(
    `SELECT authenticated_at FROM sessions WHERE id = ?`,
  )
    .bind(sessionId)
    .first<{ authenticated_at: string }>();
  return row === null ? null : Date.parse(row.authenticated_at);
}

export async function sessionProvedBy(
  env: Env,
  sessionId: string,
): Promise<ConfirmMethod | null> {
  const row = await env.DB.prepare(
    `SELECT confirmed_by FROM sessions WHERE id = ?`,
  )
    .bind(sessionId)
    .first<{ confirmed_by: ConfirmMethod | null }>();
  return row?.confirmed_by ?? null;
}

async function slide(env: Env, row: SessionRow, now: number): Promise<string> {
  const expires = Date.parse(row.expires_at);
  const next = Math.min(now + IDLE_MS, Date.parse(row.ends_at));
  if (expires - now >= IDLE_MS / 2 || next <= expires) return row.expires_at;

  const expiresAt = new Date(next).toISOString();
  await env.DB.prepare(
    `UPDATE sessions SET last_seen_at = ?, expires_at = ?
     WHERE id = ? AND revoked_at IS NULL`,
  )
    .bind(new Date(now).toISOString(), expiresAt, row.id)
    .run();
  return expiresAt;
}

export async function listSessions(
  env: Env,
  userId: string,
): Promise<SessionDevice[]> {
  const stamp = new Date().toISOString();
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.created_at, s.last_seen_at, s.expires_at, s.device, s.place
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.user_id = ? AND ${open("s.")}
       AND s.auth_version = u.auth_version AND u.disabled_at IS NULL
     ORDER BY s.created_at DESC, s.id`,
  )
    .bind(userId, stamp)
    .all<{
      id: string;
      created_at: string;
      last_seen_at: string;
      expires_at: string;
      device: string | null;
      place: string | null;
    }>();
  return results.map((row) => ({
    sessionId: row.id,
    createdAt: row.created_at,
    lastSeenAt: row.last_seen_at,
    expiresAt: row.expires_at,
    device: row.device,
    place: row.place,
  }));
}

export async function deleteSessionById(
  env: Env,
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const stamp = new Date().toISOString();
  const row = await env.DB.prepare(
    `UPDATE sessions SET revoked_at = ?
     WHERE id = ? AND user_id = ? AND ${open()}
     RETURNING id`,
  )
    .bind(stamp, sessionId, userId, stamp)
    .first<{ id: string }>();
  return row !== null;
}

export async function deleteSession(
  env: Env,
  token: string,
): Promise<Array<{ sessionId: string; userId: string }>> {
  const ended = await revoke(env, "id = ?", await hashToken(token));
  return ended.map((row) => ({ sessionId: row.id, userId: row.user_id }));
}

export async function purgeUserSessions(
  env: Env,
  userId: string,
): Promise<string[]> {
  return (await revoke(env, "user_id = ?", userId)).map((row) => row.id);
}

export async function purgeOtherSessions(
  env: Env,
  userId: string,
  keepSessionId: string,
): Promise<string[]> {
  return (
    await revoke(env, "user_id = ? AND id <> ?", userId, keepSessionId)
  ).map((row) => row.id);
}

async function revoke(
  env: Env,
  match: string,
  ...values: string[]
): Promise<Array<{ id: string; user_id: string }>> {
  const stamp = new Date().toISOString();
  const { results } = await env.DB.prepare(
    `UPDATE sessions SET revoked_at = ?
     WHERE ${match} AND ${open()}
     RETURNING id, user_id`,
  )
    .bind(stamp, ...values, stamp)
    .all<{ id: string; user_id: string }>();
  return results;
}

export async function confirmSession(
  env: Env,
  sessionId: string,
  nowMs: number,
  method: ConfirmMethod,
): Promise<void> {
  await env.DB.prepare(
    `UPDATE sessions SET confirmed_at = ?, confirmed_by = ?
     WHERE id = ? AND revoked_at IS NULL`,
  )
    .bind(new Date(nowMs).toISOString(), method, sessionId)
    .run();
}

export async function reauthenticate(
  env: Env,
  sessionId: string,
  method: ConfirmMethod,
): Promise<void> {
  const stamp = new Date().toISOString();
  await (
    method === "passkey" || method === "code"
      ? env.DB.prepare(
          `UPDATE sessions
         SET authenticated_at = ?, confirmed_at = ?, confirmed_by = ?
         WHERE id = ? AND revoked_at IS NULL`,
        ).bind(stamp, stamp, method, sessionId)
      : env.DB.prepare(
          `UPDATE sessions SET authenticated_at = ?
         WHERE id = ? AND revoked_at IS NULL`,
        ).bind(stamp, sessionId)
  ).run();
}

export function isConfirmed(session: SessionIdentity, nowMs: number): boolean {
  return (
    session.confirmedAt !== null &&
    nowMs - Date.parse(session.confirmedAt) <= CONFIRMATION_MS
  );
}

export function isConfirmedBy(
  session: SessionIdentity,
  nowMs: number,
  methods: readonly ConfirmMethod[],
): boolean {
  return (
    isConfirmed(session, nowMs) &&
    session.confirmedBy !== null &&
    methods.includes(session.confirmedBy)
  );
}

export async function invalidateUserSessions(
  env: Env,
  userId: string,
): Promise<void> {
  await env.DB.prepare(
    `UPDATE users SET auth_version = auth_version + 1,
       updated_at = datetime('now')
     WHERE id = ?`,
  )
    .bind(userId)
    .run();
}

export function readSessionToken(request: Request): string | null {
  return readCookie(request, SESSION_COOKIE);
}
