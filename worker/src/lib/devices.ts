import type { ConfirmMethod } from "@pawl/protocol";

import type { Env } from "../env";
import { DEVICE_COOKIE } from "./config";
import { readCookie } from "./cookie-read";
import { makeDeviceCookie } from "./cookies";
import { hashToken, randomToken } from "./crypto";
import { deviceLabel, placeLabel } from "./device-label";
import { logFailure } from "./log";
import { sendNewDeviceEmail } from "./mail";

const SHAPE = /^[A-Za-z0-9_-]{43}$/u;

function heldToken(request: Request): string | null {
  try {
    const value = readCookie(request, DEVICE_COOKIE);
    return value !== null && SHAPE.test(value) ? value : null;
  } catch {
    return null;
  }
}

async function announce(
  env: Env,
  request: Request,
  userId: string,
  how: ConfirmMethod,
): Promise<void> {
  try {
    const user = await env.DB.prepare(`SELECT email FROM users WHERE id = ?`)
      .bind(userId)
      .first<{ email: string }>();
    if (!user) return;
    await sendNewDeviceEmail(env, user.email, {
      device: deviceLabel(request.headers.get("user-agent")),
      place: placeLabel(request.cf as IncomingRequestCfProperties | undefined),
      when: new Date(),
      how,
    });
  } catch (cause) {
    logFailure("[device email]", cause);
  }
}

export async function noteDevice(
  env: Env,
  ctx: Pick<ExecutionContext, "waitUntil">,
  request: Request,
  userId: string,
  how: ConfirmMethod,
): Promise<string | null> {
  const held = heldToken(request);
  const token = held ?? randomToken();
  const recorded = await env.DB.prepare(
    `INSERT INTO known_devices (user_id, device_hash) VALUES (?, ?)
     ON CONFLICT DO NOTHING`,
  )
    .bind(userId, await hashToken(token))
    .run();

  if (recorded.meta.changes === 1) {
    const total = await env.DB.prepare(
      `SELECT count(*) AS n FROM known_devices WHERE user_id = ?`,
    )
      .bind(userId)
      .first<{ n: number }>();
    if ((total?.n ?? 0) > 1) ctx.waitUntil(announce(env, request, userId, how));
  }

  return held === null ? makeDeviceCookie(token) : null;
}
