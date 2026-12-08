import type { ConfirmMethod } from "@pawl/protocol";

import type { Env } from "../env";
import { keyedHash } from "./crypto";
import { placeLabel } from "./device-label";

interface AuditEvent {
  userId?: string;
  type: string;
  request: Request;
  metadata?: Record<string, unknown>;
}

export const SIGN_IN_METHODS: Readonly<Record<string, ConfirmMethod>> = {
  login_succeeded: "password",
  otp_login_succeeded: "code",
  passkey_sign_in: "passkey",
  oauth_google_succeeded: "google",
  oauth_github_succeeded: "github",
};

export async function writeAuditEvent(
  env: Env,
  event: AuditEvent,
): Promise<void> {
  const ip = event.request.headers.get("cf-connecting-ip") ?? "unknown";
  const ipHash = await keyedHash(env, ip);
  const userAgent = (
    event.request.headers.get("user-agent") ?? "unknown"
  ).slice(0, 512);
  const signIn = Object.hasOwn(SIGN_IN_METHODS, event.type);
  const metadata = signIn
    ? {
        ...event.metadata,
        place: placeLabel(
          event.request.cf as IncomingRequestCfProperties | undefined,
        ),
      }
    : event.metadata;

  const insert = env.DB.prepare(
    `INSERT INTO auth_events (
       id, user_id, event_type, ip_hash, user_agent, metadata_json
     ) VALUES (?, ?, ?, ?, ?, ?)`,
  ).bind(
    crypto.randomUUID(),
    event.userId ?? null,
    event.type,
    ipHash,
    userAgent,
    metadata ? JSON.stringify(metadata) : null,
  );
  if (!signIn && event.type !== "error") {
    await insert.run();
    return;
  }
  await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM auth_events WHERE created_at < datetime('now', '-90 days')`,
    ),
    insert,
  ]);
}
