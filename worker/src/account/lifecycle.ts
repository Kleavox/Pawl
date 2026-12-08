import type { AccountCredential, Identity } from "@pawl/protocol";

import type { Env } from "../env";
import { writeAuditEvent } from "../lib/audit";
import { purgeUserSessions } from "../lib/session";
import { endedSessions, type EndedSession } from "../oidc/logout";
import { findPassword, preparePasswordUpsert } from "./passwords";

type SetupAccountResult =
  | { kind: "ready"; identity: Identity }
  | { kind: "already_set" }
  | { kind: "username_taken" };

type DeleteAccountResult = { kind: "deleted" };
type SetCredentialResult = { kind: "created" } | { kind: "exists" };
type ResetCredentialResult =
  { kind: "reset"; ended: EndedSession[] } | { kind: "invalid_token" };

export interface AccountLifecycle {
  setup(input: {
    identity: Identity;
    username: string;
    credential?: AccountCredential;
    request: Request;
  }): Promise<SetupAccountResult>;
  delete(input: { userId: string }): Promise<DeleteAccountResult>;
  setCredential(input: {
    userId: string;
    credential: AccountCredential;
    request: Request;
  }): Promise<SetCredentialResult>;
  resetCredential(input: {
    tokenHash: string;
    credential: AccountCredential;
    request: Request;
    now?: number;
  }): Promise<ResetCredentialResult>;
}

interface ResetTokenRow {
  id: string;
  user_id: string;
  expires_at: string;
  auth_version: number;
}

export function createAccountLifecycle(env: Env): AccountLifecycle {
  return {
    async setup(input) {
      const current = await env.DB.prepare(
        `SELECT username FROM users WHERE id = ?`,
      )
        .bind(input.identity.id)
        .first<{ username: string | null }>();
      if (current?.username) return { kind: "already_set" };

      const taken = await env.DB.prepare(
        `SELECT id FROM users WHERE username = ? AND id != ? LIMIT 1`,
      )
        .bind(input.username, input.identity.id)
        .first<{ id: string }>();
      if (taken) return { kind: "username_taken" };

      const statements = [
        env.DB.prepare(
          `UPDATE users
           SET username = ?, updated_at = datetime('now')
           WHERE id = ?`,
        ).bind(input.username, input.identity.id),
      ];
      if (input.credential) {
        statements.push(
          await preparePasswordUpsert(env, input.identity.id, input.credential),
        );
      }
      await env.DB.batch(statements);

      const identity = { ...input.identity, username: input.username };
      await audit(env, input.request, identity.id, "account_setup");
      return { kind: "ready", identity };
    },

    async delete(input) {
      await env.DB.prepare(`DELETE FROM users WHERE id = ?`)
        .bind(input.userId)
        .run();
      await recordDeletion(env);
      return { kind: "deleted" };
    },

    async setCredential(input) {
      if (await findPassword(env, input.userId)) return { kind: "exists" };
      await (
        await preparePasswordUpsert(env, input.userId, input.credential)
      ).run();
      await audit(env, input.request, input.userId, "password_set");
      return { kind: "created" };
    },

    async resetCredential(input) {
      const token = await env.DB.prepare(
        `SELECT vt.id, vt.user_id, vt.expires_at, u.auth_version
         FROM verification_tokens vt
         JOIN users u ON u.id = vt.user_id
         WHERE vt.token_hash = ? AND vt.purpose = 'PASSWORD_RESET'
           AND vt.consumed_at IS NULL
         LIMIT 1`,
      )
        .bind(input.tokenHash)
        .first<ResetTokenRow>();
      if (!token || Date.parse(token.expires_at) <= (input.now ?? Date.now())) {
        return { kind: "invalid_token" };
      }

      const nextAuthVersion = token.auth_version + 1;
      await env.DB.batch([
        await preparePasswordUpsert(env, token.user_id, input.credential),
        env.DB.prepare(
          `UPDATE users
           SET auth_version = ?, updated_at = datetime('now')
           WHERE id = ?`,
        ).bind(nextAuthVersion, token.user_id),
        env.DB.prepare(
          `UPDATE verification_tokens
           SET consumed_at = datetime('now')
           WHERE id = ?`,
        ).bind(token.id),
        env.DB.prepare(
          `DELETE FROM verification_tokens
           WHERE user_id = ? AND purpose = 'PASSWORD_RESET' AND id != ?`,
        ).bind(token.user_id, token.id),
      ]);
      const ended = await purgeUserSessions(env, token.user_id);
      await audit(
        env,
        input.request,
        token.user_id,
        "password_reset_completed",
      );
      return { kind: "reset", ended: endedSessions(token.user_id, ended) };
    },
  };
}

export async function claimUnverified(
  env: Env,
  userId: string,
  email?: string,
): Promise<EndedSession[] | null> {
  const unproved =
    email === undefined
      ? `id = ? AND email_verified_at IS NULL`
      : `id = ? AND email_verified_at IS NULL AND lower(email) = lower(?)`;
  const gate = email === undefined ? [userId] : [userId, email];
  const still = `EXISTS (SELECT 1 FROM users WHERE ${unproved})`;
  const results = await env.DB.batch([
    env.DB.prepare(`DELETE FROM passwords WHERE user_id = ? AND ${still}`).bind(
      userId,
      ...gate,
    ),
    env.DB.prepare(
      `DELETE FROM identities
       WHERE user_id = ? AND provider = 'password' AND ${still}`,
    ).bind(userId, ...gate),
    env.DB.prepare(`DELETE FROM passkeys WHERE user_id = ? AND ${still}`).bind(
      userId,
      ...gate,
    ),
    env.DB.prepare(
      `DELETE FROM webauthn_challenges WHERE user_id = ? AND ${still}`,
    ).bind(userId, ...gate),
    env.DB.prepare(
      `DELETE FROM verification_tokens WHERE user_id = ? AND ${still}`,
    ).bind(userId, ...gate),
    env.DB.prepare(
      `UPDATE users
       SET email_verified_at = datetime('now'), username = NULL,
           auth_version = auth_version + 1, updated_at = datetime('now')
       WHERE ${unproved}`,
    ).bind(...gate),
  ]);
  if ((results.at(-1)?.meta.changes ?? 0) < 1) return null;
  return endedSessions(userId, await purgeUserSessions(env, userId));
}

function auditFailed(cause: unknown): void {
  console.error(
    "[pass audit]",
    cause instanceof Error ? cause.name : "unknown",
  );
}

async function audit(
  env: Env,
  request: Request,
  userId: string,
  type: string,
): Promise<void> {
  try {
    await writeAuditEvent(env, { userId, type, request });
  } catch (cause) {
    auditFailed(cause);
  }
}

async function recordDeletion(env: Env): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO auth_events (id, event_type) VALUES (?, 'account_deleted')`,
    )
      .bind(crypto.randomUUID())
      .run();
  } catch (cause) {
    auditFailed(cause);
  }
}
