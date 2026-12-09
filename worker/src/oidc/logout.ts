import type { Env } from "../env";
import { logFailure } from "../lib/log";
import { sessionSid } from "./claims";
import { readJwt, signJwt, type SigningKey } from "./jose";
import { loadSigningKey, publicJwks } from "./keys";

const EVENT = "http://schemas.openid.net/event/backchannel-logout";
const TOKEN_TTL_SECONDS = 120;
const ATTEMPT_MS = 5000;
const RETRY_MS = 1000;
const SIMULTANEOUS = 6;

type Keeper = Pick<ExecutionContext, "waitUntil">;

export interface EndedSession {
  sessionId: string;
  userId: string;
}

export interface LogoutDelivery {
  userId: string;
  clientId: string;
  uri: string;
  token: string;
}

export interface IdTokenHint {
  clientId: string;
  sid: string | null;
}

interface Listener {
  session_id: string;
  client_id: string;
  subject: string;
  uri: string;
}

async function listeners(
  env: Env,
  userId: string,
  sessionIds: string[],
): Promise<Listener[]> {
  const { results } = await env.DB.prepare(
    `SELECT sc.session_id, g.client_id, g.subject,
            c.backchannel_logout_uri AS uri
     FROM json_each(?) j
     JOIN session_clients sc ON sc.session_id = j.value
     JOIN sessions s ON s.id = sc.session_id AND s.user_id = ?
     JOIN oauth_grants g
       ON g.user_id = s.user_id AND g.client_id = sc.client_id
     JOIN oauth_clients c ON c.id = sc.client_id
     WHERE g.revoked_at IS NULL
       AND c.backchannel_logout_uri IS NOT NULL
       AND c.approved_at IS NOT NULL AND c.disabled_at IS NULL`,
  )
    .bind(JSON.stringify(sessionIds), userId)
    .all<Listener>();
  return results;
}

async function logoutToken(
  env: Env,
  key: SigningKey,
  listener: Listener,
): Promise<string> {
  const iat = Math.floor(Date.now() / 1000);
  return signJwt(
    key,
    {
      iss: env.PUBLIC_ORIGIN,
      aud: listener.client_id,
      iat,
      exp: iat + TOKEN_TTL_SECONDS,
      jti: crypto.randomUUID(),
      sub: listener.subject,
      sid: await sessionSid(listener.session_id, listener.client_id),
      events: { [EVENT]: {} },
    },
    "logout+jwt",
  );
}

export function endedSessions(
  userId: string,
  sessionIds: string[],
): EndedSession[] {
  return sessionIds.map((sessionId) => ({ sessionId, userId }));
}

export async function prepareBackchannelLogout(
  env: Env,
  ended: EndedSession[],
): Promise<LogoutDelivery[]> {
  const deliveries: LogoutDelivery[] = [];
  try {
    let key: SigningKey | null = null;
    for (const userId of new Set(ended.map((session) => session.userId))) {
      const heard = await listeners(
        env,
        userId,
        ended
          .filter((session) => session.userId === userId)
          .map((session) => session.sessionId),
      );
      if (heard.length === 0) continue;
      key ??= await loadSigningKey(env);
      for (const listener of heard) {
        deliveries.push({
          userId,
          clientId: listener.client_id,
          uri: listener.uri,
          token: await logoutToken(env, key, listener),
        });
      }
    }
  } catch (cause) {
    logFailure("[logout]", cause);
  }
  return deliveries;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function attempt(delivery: LogoutDelivery): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ATTEMPT_MS);
  try {
    const response = await fetch(delivery.uri, {
      method: "POST",
      redirect: "manual",
      signal: controller.signal,
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ logout_token: delivery.token }).toString(),
    });
    await response.body?.cancel();
    return response.ok ? null : `status ${response.status}`;
  } catch {
    return controller.signal.aborted ? "timeout" : "unreachable";
  } finally {
    clearTimeout(timer);
  }
}

async function recordFailure(
  env: Env,
  delivery: LogoutDelivery,
  reason: string,
): Promise<void> {
  try {
    await env.DB.prepare(
      `INSERT INTO auth_events (id, user_id, event_type, metadata_json)
       VALUES (?, (SELECT id FROM users WHERE id = ?),
               'backchannel_logout_failed', ?)`,
    )
      .bind(
        crypto.randomUUID(),
        delivery.userId,
        JSON.stringify({ clientId: delivery.clientId, reason }),
      )
      .run();
  } catch (cause) {
    logFailure("[logout]", cause);
  }
}

type Turn = <T>(task: () => Promise<T>) => Promise<T>;

function turns(places: number): Turn {
  let taken = 0;
  const waiting: Array<() => void> = [];
  return async (task) => {
    if (taken >= places) {
      await new Promise<void>((resolve) => waiting.push(resolve));
    } else {
      taken += 1;
    }
    try {
      return await task();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else taken -= 1;
    }
  };
}

async function deliver(
  env: Env,
  delivery: LogoutDelivery,
  turn: Turn,
): Promise<void> {
  let reason = await turn(() => attempt(delivery));
  if (reason !== null) {
    await pause(RETRY_MS);
    reason = await turn(() => attempt(delivery));
  }
  if (reason !== null) await recordFailure(env, delivery, reason);
}

function deliverAll(env: Env, deliveries: LogoutDelivery[]): Promise<unknown> {
  const turn = turns(SIMULTANEOUS);
  return Promise.all(
    deliveries.map((delivery) => deliver(env, delivery, turn)),
  );
}

export function deliverBackchannelLogout(
  env: Env,
  ctx: Keeper,
  deliveries: LogoutDelivery[],
): void {
  if (deliveries.length > 0) ctx.waitUntil(deliverAll(env, deliveries));
}

export function sendBackchannelLogout(
  env: Env,
  ctx: Keeper,
  ended: EndedSession[],
): void {
  if (ended.length === 0) return;
  ctx.waitUntil(
    prepareBackchannelLogout(env, ended).then((deliveries) =>
      deliverAll(env, deliveries),
    ),
  );
}

export async function readIdTokenHint(
  env: Env,
  token: string,
): Promise<IdTokenHint | null> {
  try {
    const { keys } = await publicJwks(env);
    const claims = await readJwt(token, keys, env.PUBLIC_ORIGIN, "JWT");
    if (!claims || typeof claims.aud !== "string") return null;
    return {
      clientId: claims.aud,
      sid: typeof claims.sid === "string" ? claims.sid : null,
    };
  } catch {
    return null;
  }
}
