import { findPassword } from "../account/passwords";
import { VERIFICATION_COOKIE } from "../lib/config";
import { readCookie } from "../lib/cookie-read";
import {
  clearSessionCookie,
  makeVerificationCookie,
  VERIFICATION_TTL_SECONDS,
} from "../lib/cookies";
import {
  decoySalt,
  hashToken,
  randomToken,
  verifyAuthVerifier,
} from "../lib/crypto";
import { putEphemeral } from "../lib/ephemeral";
import { requireConfirmed } from "../lib/guard-confirmed";
import { safeReturnTo } from "../lib/oauth";
import {
  deleteSessionById,
  getSession,
  invalidateUserSessions,
  listSessions,
  purgeOtherSessions,
  purgeUserSessions,
  readSessionToken,
} from "../lib/session";
import { verifyTurnstile } from "../lib/turnstile";
import { endedSessions } from "../oidc/logout";
import {
  apiError,
  challengeSchema,
  checkVerification,
  clientIp,
  currentSession,
  endSessionOf,
  findUserByEmail,
  firstIssue,
  loginSchema,
  notifyEnded,
  preloginSchema,
  safeAudit,
  sessionsRevokeSchema,
  startSession,
  trackDevice,
  type PassApp,
  type VerificationRecord,
} from "./shared";
import {
  edgeLimited,
  guardSignIn,
  noteFailedSignIn,
  rememberDevice,
} from "./guard";

export function registerAuthRoutes(app: PassApp): void {
  app.post("/api/login/prelogin", async (context) => {
    const body = preloginSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }
    const held = await guardSignIn(context, "prelogin", body.data.email);
    if (held) return held;

    const stored = await context.env.DB.prepare(
      `SELECT p.kdf_salt FROM users u
       JOIN passwords p ON p.user_id = u.id
       WHERE lower(u.email) = ?
       LIMIT 1`,
    )
      .bind(body.data.email)
      .first<{ kdf_salt: string }>();
    const decoy = await decoySalt(context.env, body.data.email);
    return context.json({ salt: stored?.kdf_salt ?? decoy });
  });

  app.post("/api/login", async (context) => {
    const body = loginSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }

    const held = await guardSignIn(context, "login", body.data.email);
    if (held) return held;

    const user = await findUserByEmail(context.env, body.data.email);
    const password = user?.id ? await findPassword(context.env, user.id) : null;
    const verifierValid = password
      ? await verifyAuthVerifier(body.data.authVerifier, password.verifierHash)
      : false;
    if (!user || !password || !verifierValid || user.disabled_at) {
      await noteFailedSignIn(context, body.data.email);
      if (user) {
        await safeAudit(context.env, {
          userId: user.id,
          type: "login_failed",
          request: context.req.raw,
        });
      }
      return apiError(
        context,
        401,
        "invalid_credentials",
        "Email or password is incorrect.",
      );
    }
    if (!user.email_verified_at) {
      return apiError(
        context,
        403,
        "email_unverified",
        "Verify your email before signing in.",
      );
    }

    const identity = await startSession(context, user, "password");
    await context.env.DB.prepare(
      `UPDATE users
     SET last_login_at = datetime('now'), updated_at = datetime('now')
     WHERE id = ?`,
    )
      .bind(user.id)
      .run();
    await safeAudit(context.env, {
      userId: user.id,
      type: "login_succeeded",
      request: context.req.raw,
    });
    await rememberDevice(context, body.data.email);
    await trackDevice(context, user.id, "password");
    return context.json({ authenticated: true, user: identity });
  });

  app.post("/api/logout", async (context) => {
    await endSessionOf(context, readSessionToken(context.req.raw));
    context.header("Set-Cookie", clearSessionCookie());
    return context.json({ ok: true });
  });

  app.get("/api/session", async (context) => {
    const token = readSessionToken(context.req.raw);
    const session = token ? await getSession(context.env, token) : null;
    if (!session) {
      if (token) {
        context.header("Set-Cookie", clearSessionCookie());
      }
      return context.json({ authenticated: false });
    }
    return context.json({
      authenticated: true,
      user: session.identity,
      expiresAt: session.expiresAt,
    });
  });

  app.get("/api/sessions", async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }

    const devices = await listSessions(context.env, session.identity.id);
    return context.json({
      sessions: devices
        .map((device) => ({
          id: device.sessionId,
          createdAt: device.createdAt,
          lastSeenAt: device.lastSeenAt,
          expiresAt: device.expiresAt,
          device: device.device,
          place: device.place,
          current: device.sessionId === session.sessionId,
        }))
        .sort((left, right) => right.createdAt.localeCompare(left.createdAt)),
    });
  });

  app.delete("/api/sessions/:id", async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }

    const targetId = context.req.param("id");
    const deleted = await deleteSessionById(
      context.env,
      session.identity.id,
      targetId,
    );
    if (!deleted) {
      return apiError(context, 404, "not_found", "Unknown session.");
    }

    await safeAudit(context.env, {
      userId: session.identity.id,
      type: "session_revoked",
      request: context.req.raw,
    });
    notifyEnded(context, endedSessions(session.identity.id, [targetId]));

    if (targetId === session.sessionId) {
      context.header("Set-Cookie", clearSessionCookie());
    }
    return context.json({ ok: true });
  });

  app.post("/api/sessions/revoke-all", requireConfirmed(), async (context) => {
    const rawToken = readSessionToken(context.req.raw);
    const session = rawToken ? await getSession(context.env, rawToken) : null;
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in to continue.");
    }

    const body = sessionsRevokeSchema.safeParse(
      await context.req.json().catch(() => ({})),
    );
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }
    const keepCurrent = body.data.keepCurrent === true;
    let ended: string[];
    if (keepCurrent) {
      ended = await purgeOtherSessions(
        context.env,
        session.identity.id,
        session.sessionId,
      );
    } else {
      await invalidateUserSessions(context.env, session.identity.id);
      ended = await purgeUserSessions(context.env, session.identity.id);
      context.header("Set-Cookie", clearSessionCookie());
    }
    await safeAudit(context.env, {
      userId: session.identity.id,
      type: "sessions_revoked",
      request: context.req.raw,
      metadata: keepCurrent ? { keepCurrent } : undefined,
    });
    notifyEnded(context, endedSessions(session.identity.id, ended));
    return context.json({ ok: true });
  });

  app.post("/api/challenge", async (context) => {
    const body = challengeSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }

    const limited = await edgeLimited(context, "challenge", null);
    if (limited) return limited;
    const ip = clientIp(context.req.raw);
    if (!(await verifyTurnstile(context.env, body.data.token, ip))) {
      return apiError(
        context,
        400,
        "challenge_failed",
        "Security challenge failed.",
      );
    }

    const token = randomToken();
    const ttl = VERIFICATION_TTL_SECONDS[body.data.scope];
    const record: VerificationRecord = { scope: body.data.scope };
    await putEphemeral(
      context.env,
      `verification:${await hashToken(token)}`,
      record,
      ttl,
    );

    context.header("Set-Cookie", makeVerificationCookie(token, ttl));

    return context.json({
      ok: true,
      returnTo: safeReturnTo(body.data.returnTo ?? null, context.env),
    });
  });

  app.get("/api/challenge/status", async (context) => {
    const scopeParam = context.req.query("scope");
    const scope: "basic" | "fresh" = scopeParam === "basic" ? "basic" : "fresh";
    const token = readCookie(context.req.raw, VERIFICATION_COOKIE);
    const verified = await checkVerification(context.env, token, scope);
    return context.json({ verified });
  });
}
