import { usernameSchema } from "@pawl/protocol";

import { claimUnverified, createAccountLifecycle } from "../account/lifecycle";
import { findPassword, preparePasswordUpsert } from "../account/passwords";
import type { Env } from "../env";
import { REGISTER_COOKIE, VERIFICATION_COOKIE } from "../lib/config";
import { readCookie } from "../lib/cookie-read";
import {
  clearRegisterCookie,
  clearSessionCookie,
  makeRegisterCookie,
} from "../lib/cookies";
import { SIGN_IN_METHODS } from "../lib/audit";
import { hashToken, randomToken } from "../lib/crypto";
import { getEphemeral, putEphemeral, takeEphemeral } from "../lib/ephemeral";
import { requireConfirmed, unconfirmed } from "../lib/guard-confirmed";
import { purgeUserSessions } from "../lib/session";
import {
  deliverBackchannelLogout,
  endedSessions,
  prepareBackchannelLogout,
} from "../oidc/logout";
import { sendPasswordResetEmail, sendVerificationEmail } from "../lib/mail";
import { rateLimit } from "../lib/rate-limit";
import {
  accountDeleteSchema,
  accountPasswordSchema,
  accountSetupSchema,
  accountUpdateSchema,
  apiError,
  checkVerification,
  clientIp,
  createVerificationToken,
  currentSession,
  emailActionSchema,
  EMAIL_VERIFICATION_TTL_MS,
  findUserByEmail,
  firstIssue,
  genericEmailResponse,
  notifyEnded,
  PASSWORD_RESET_TTL_MS,
  rateLimitError,
  registerSchema,
  resetPasswordSchema,
  safeAudit,
  tokenActionSchema,
  usernameTakenBy,
  type AppContext,
  type PassApp,
  type TokenRow,
} from "./shared";

const SIGN_INS_PER_PAGE = 10;

function revision(count: number): string {
  let letters = "";
  for (let rest = count; rest > 0; rest = Math.floor((rest - 1) / 26)) {
    letters = String.fromCharCode(65 + ((rest - 1) % 26)) + letters;
  }
  return letters;
}

function placeOf(metadata: string | null): string | null {
  if (metadata === null) return null;
  const { place } = JSON.parse(metadata) as { place?: unknown };
  return typeof place === "string" ? place : null;
}

interface Registration {
  hash: string;
  restarted: boolean;
}

async function registeredHere(
  request: Request,
  bound: Registration | null,
): Promise<boolean> {
  if (bound === null) return false;
  try {
    const held = readCookie(request, REGISTER_COOKIE);
    return held !== null && (await hashToken(held)) === bound.hash;
  } catch {
    return false;
  }
}

async function ownsRegistration(
  env: Env,
  request: Request,
  userId: string,
): Promise<boolean> {
  return registeredHere(
    request,
    await getEphemeral<Registration>(env, `register:${userId}`),
  );
}

interface NamedRow {
  id: string;
  email_verified_at: string | null;
  identity_id: string | null;
}

async function stillUnproved(env: Env, userId: string): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 AS open FROM users WHERE id = ? AND email_verified_at IS NULL`,
  )
    .bind(userId)
    .first();
  return row !== null;
}

function registrationChanged(context: AppContext) {
  return apiError(
    context,
    409,
    "registration_changed",
    "This registration changed while you were on it. Start the new key again.",
  );
}

function namedRow(env: Env, username: string): Promise<NamedRow | null> {
  return env.DB.prepare(
    `SELECT u.id, u.email_verified_at, i.id AS identity_id
     FROM users u
     LEFT JOIN identities i
       ON i.user_id = u.id AND i.provider = 'password'
     WHERE u.username = ?
     LIMIT 1`,
  )
    .bind(username)
    .first<NamedRow>();
}

async function nameIsOurs(
  env: Env,
  request: Request,
  named: NamedRow,
): Promise<boolean> {
  return (
    named.email_verified_at === null &&
    (await ownsRegistration(env, request, named.id))
  );
}

export function registerAccountRoutes(app: PassApp): void {
  app.post("/api/register", async (context) => {
    const body = registerSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }

    const ip = clientIp(context.req.raw);
    const ipLimit = await rateLimit(context.env, "register-ip", ip, 5, 3600);
    const emailLimit = await rateLimit(
      context.env,
      "register-email",
      body.data.email,
      3,
      3600,
    );
    if (!ipLimit.allowed || !emailLimit.allowed) {
      return rateLimitError(
        context,
        Math.max(ipLimit.retryAfter, emailLimit.retryAfter),
      );
    }

    if (
      !(await checkVerification(
        context.env,
        readCookie(context.req.raw, VERIFICATION_COOKIE),
        "fresh",
      ))
    ) {
      return apiError(
        context,
        400,
        "challenge_failed",
        "Security challenge failed.",
      );
    }

    const existing = await findUserByEmail(context.env, body.data.email);
    if (existing?.email_verified_at) {
      return apiError(
        context,
        409,
        "account_exists",
        "An account already exists for this email.",
      );
    }

    const named = existing
      ? null
      : await namedRow(context.env, body.data.username);
    if (named && !(await nameIsOurs(context.env, context.req.raw, named))) {
      return apiError(
        context,
        409,
        "username_taken",
        "This username is already in use.",
      );
    }

    const userId = existing?.id ?? crypto.randomUUID();
    const identityId = existing?.identity_id ?? crypto.randomUUID();
    const credential = body.data.credential;
    const passwordHash = null;
    const verification = await createVerificationToken(
      "EMAIL",
      EMAIL_VERIFICATION_TTL_MS,
    );

    const statements: D1PreparedStatement[] = [];
    if (existing) {
      if (existing.identity_id) {
        statements.push(
          context.env.DB.prepare(
            `UPDATE identities
           SET password_hash = ?, provider_subject = ?,
               updated_at = datetime('now')
           WHERE id = ?`,
          ).bind(passwordHash, body.data.email, identityId),
        );
      } else {
        statements.push(
          context.env.DB.prepare(
            `INSERT INTO identities (
             id, user_id, provider, provider_subject, password_hash
           ) VALUES (?, ?, 'password', ?, ?)`,
          ).bind(identityId, userId, body.data.email, passwordHash),
        );
      }
    } else if (named) {
      statements.push(
        context.env.DB.prepare(
          `DELETE FROM users WHERE id = ? AND email_verified_at IS NULL`,
        ).bind(named.id),
        context.env.DB.prepare(
          `DELETE FROM webauthn_challenges
           WHERE user_id = ?
             AND NOT EXISTS (SELECT 1 FROM users WHERE id = ?)`,
        ).bind(named.id, named.id),
        context.env.DB.prepare(
          `DELETE FROM ephemeral
           WHERE key = ?
              OR (key LIKE 'oauthlink:%'
                  AND json_extract(value, '$.userId') = ?)`,
        ).bind(`register:${named.id}`, named.id),
        context.env.DB.prepare(
          `INSERT INTO users (id, email, username)
           SELECT ?, ?, ?
           WHERE NOT EXISTS (SELECT 1 FROM users WHERE id = ?)`,
        ).bind(userId, body.data.email, body.data.username, named.id),
        context.env.DB.prepare(
          `INSERT INTO identities (
             id, user_id, provider, provider_subject, password_hash
           ) VALUES (?, ?, 'password', ?, ?)`,
        ).bind(identityId, userId, body.data.email, passwordHash),
      );
    } else {
      statements.push(
        context.env.DB.prepare(
          `INSERT INTO users (id, email, username)
         VALUES (?, ?, ?)`,
        ).bind(userId, body.data.email, body.data.username),
        context.env.DB.prepare(
          `INSERT INTO identities (
           id, user_id, provider, provider_subject, password_hash
         ) VALUES (?, ?, 'password', ?, ?)`,
        ).bind(identityId, userId, body.data.email, passwordHash),
      );
    }

    if (credential) {
      statements.push(
        await preparePasswordUpsert(context.env, userId, credential),
      );
    }

    statements.push(
      context.env.DB.prepare(
        `DELETE FROM verification_tokens
       WHERE user_id = ? AND purpose = 'EMAIL' AND consumed_at IS NULL`,
      ).bind(userId),
      context.env.DB.prepare(
        `INSERT INTO verification_tokens (
         id, user_id, purpose, token_hash, expires_at
       ) VALUES (?, ?, 'EMAIL', ?, ?)`,
      ).bind(
        verification.id,
        userId,
        verification.hash,
        verification.expiresAt,
      ),
    );

    let written: D1Result[];
    try {
      written = await context.env.DB.batch(statements);
    } catch (cause) {
      if (named && !(await stillUnproved(context.env, named.id))) {
        return registrationChanged(context);
      }
      throw cause;
    }
    if (named && (written[0]?.meta.changes ?? 0) < 1) {
      return registrationChanged(context);
    }
    const registration = randomToken();
    await putEphemeral(
      context.env,
      `register:${userId}`,
      {
        hash: await hashToken(registration),
        restarted: existing !== null,
      } satisfies Registration,
      EMAIL_VERIFICATION_TTL_MS / 1000,
    );
    try {
      await sendVerificationEmail(
        context.env,
        body.data.email,
        existing ? (existing.username ?? "there") : body.data.username,
        verification.raw,
      );
    } catch (cause) {
      console.error("[pass email]", cause);
      return apiError(
        context,
        503,
        "email_delivery_failed",
        "Account saved, but the verification email could not be sent. Check Resend, then retry.",
      );
    }
    await safeAudit(context.env, {
      userId,
      type: existing
        ? "registration_restarted"
        : named
          ? "registration_address_changed"
          : "registration_created",
      request: context.req.raw,
    });
    context.header(
      "Set-Cookie",
      makeRegisterCookie(registration, EMAIL_VERIFICATION_TTL_MS / 1000),
    );

    return context.json(
      {
        ok: true,
        message: "Check your email to verify the account.",
      },
      201,
    );
  });

  app.post("/api/verification/resend", async (context) => {
    const body = emailActionSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }

    const ip = clientIp(context.req.raw);
    const limit = await rateLimit(
      context.env,
      "verification-resend",
      `${ip}:${body.data.email}`,
      3,
      3600,
    );
    if (!limit.allowed) return rateLimitError(context, limit.retryAfter);

    if (
      !(await checkVerification(
        context.env,
        readCookie(context.req.raw, VERIFICATION_COOKIE),
        "fresh",
      ))
    ) {
      return apiError(
        context,
        400,
        "challenge_failed",
        "Security challenge failed.",
      );
    }

    const user = await findUserByEmail(context.env, body.data.email);
    if (user && !user.email_verified_at && user.identity_id) {
      const verification = await createVerificationToken(
        "EMAIL",
        EMAIL_VERIFICATION_TTL_MS,
      );
      await context.env.DB.batch([
        context.env.DB.prepare(
          `DELETE FROM verification_tokens
         WHERE user_id = ? AND purpose = 'EMAIL' AND consumed_at IS NULL`,
        ).bind(user.id),
        context.env.DB.prepare(
          `INSERT INTO verification_tokens (
           id, user_id, purpose, token_hash, expires_at
         ) VALUES (?, ?, 'EMAIL', ?, ?)`,
        ).bind(
          verification.id,
          user.id,
          verification.hash,
          verification.expiresAt,
        ),
      ]);
      await sendVerificationEmail(
        context.env,
        user.email,
        user.username ?? "there",
        verification.raw,
      );
      await safeAudit(context.env, {
        userId: user.id,
        type: "verification_resent",
        request: context.req.raw,
      });
    }

    return genericEmailResponse(context);
  });

  app.post("/api/verify-email", async (context) => {
    const body = tokenActionSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }

    const limit = await rateLimit(
      context.env,
      "verify-email",
      clientIp(context.req.raw),
      10,
      3600,
    );
    if (!limit.allowed) return rateLimitError(context, limit.retryAfter);

    const tokenHash = await hashToken(body.data.token);
    const token = await context.env.DB.prepare(
      `SELECT vt.id, vt.user_id, vt.expires_at, u.email, u.username,
            u.auth_version
     FROM verification_tokens vt
     JOIN users u ON u.id = vt.user_id
     WHERE vt.token_hash = ? AND vt.purpose = 'EMAIL'
       AND vt.consumed_at IS NULL
     LIMIT 1`,
    )
      .bind(tokenHash)
      .first<TokenRow>();

    if (!token || Date.parse(token.expires_at) <= Date.now()) {
      return apiError(
        context,
        400,
        "invalid_token",
        "Verification link is invalid or expired.",
      );
    }

    const registration = await takeEphemeral<Registration>(
      context.env,
      `register:${token.user_id}`,
    );
    const keptPassword = await registeredHere(context.req.raw, registration);
    const lapsed = () =>
      apiError(
        context,
        400,
        "invalid_token",
        "Verification link is invalid or expired.",
      );
    if (keptPassword) {
      const written = await context.env.DB.batch([
        context.env.DB.prepare(
          `UPDATE users
       SET email_verified_at = datetime('now'), updated_at = datetime('now'),
           username = CASE WHEN ? THEN NULL ELSE username END
       WHERE id = ? AND lower(email) = lower(?)`,
        ).bind(registration?.restarted ? 1 : 0, token.user_id, token.email),
        context.env.DB.prepare(
          `UPDATE verification_tokens
       SET consumed_at = datetime('now')
       WHERE id = ?`,
        ).bind(token.id),
        context.env.DB.prepare(
          `DELETE FROM verification_tokens
       WHERE user_id = ? AND purpose = 'EMAIL' AND id != ?`,
        ).bind(token.user_id, token.id),
      ]);
      if ((written[0]?.meta.changes ?? 0) < 1) return lapsed();
    } else {
      const ended = await claimUnverified(
        context.env,
        token.user_id,
        token.email,
      );
      if (ended === null) return lapsed();
      notifyEnded(context, ended);
    }
    await safeAudit(context.env, {
      userId: token.user_id,
      type: "email_verified",
      request: context.req.raw,
    });

    context.header("Set-Cookie", clearRegisterCookie());
    return context.json({ ok: true, keptPassword });
  });

  app.get("/api/username", async (context) => {
    const limit = await rateLimit(
      context.env,
      "username",
      clientIp(context.req.raw),
      30,
      60,
    );
    if (!limit.allowed) return rateLimitError(context, limit.retryAfter);

    const name = usernameSchema.safeParse(context.req.query("name") ?? "");
    if (!name.success) {
      return apiError(context, 400, "invalid_input", firstIssue(name.error));
    }
    const named = await namedRow(context.env, name.data);
    const available =
      named === null || (await nameIsOurs(context.env, context.req.raw, named));
    return context.json({ available });
  });

  app.get("/api/account/sign-ins", async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }
    const asked = context.req.query("page") ?? "1";
    if (!/^[1-9]\d{0,3}$/u.test(asked)) {
      return apiError(
        context,
        400,
        "invalid_input",
        "The page must be a whole number from 1 to 9999.",
      );
    }

    const types = Object.keys(SIGN_IN_METHODS);
    const { results } = await context.env.DB.prepare(
      `SELECT n, event_type, created_at, metadata_json FROM (
         SELECT event_type, created_at, metadata_json,
                ROW_NUMBER() OVER (ORDER BY created_at, rowid) AS n
         FROM auth_events
         WHERE user_id = ?
           AND event_type IN (${types.map(() => "?").join(", ")})
           AND created_at >= datetime('now', '-90 days')
       )
       ORDER BY n DESC
       LIMIT ? OFFSET ?`,
    )
      .bind(
        session.identity.id,
        ...types,
        SIGN_INS_PER_PAGE + 1,
        (Number(asked) - 1) * SIGN_INS_PER_PAGE,
      )
      .all<{
        n: number;
        event_type: string;
        created_at: string;
        metadata_json: string | null;
      }>();
    return context.json({
      signIns: results.slice(0, SIGN_INS_PER_PAGE).map((row) => ({
        rev: revision(row.n),
        place: placeOf(row.metadata_json),
        method: SIGN_IN_METHODS[row.event_type],
        at: new Date(`${row.created_at.replace(" ", "T")}Z`).toISOString(),
      })),
      more: results.length > SIGN_INS_PER_PAGE,
    });
  });

  app.get("/api/account", async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }

    const identities = await context.env.DB.prepare(
      `SELECT provider FROM identities WHERE user_id = ? ORDER BY created_at`,
    )
      .bind(session.identity.id)
      .all<{ provider: string }>();

    const providers = identities.results.map((row) => row.provider);
    if (
      !providers.includes("password") &&
      (await findPassword(context.env, session.identity.id))
    ) {
      providers.push("password");
    }

    return context.json({ user: session.identity, providers });
  });

  app.patch("/api/account", async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }

    const body = accountUpdateSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }

    const taken = await usernameTakenBy(
      context.env,
      body.data.username,
      session.identity.id,
    );
    if (taken) {
      return apiError(
        context,
        409,
        "username_taken",
        "This username is already in use.",
      );
    }

    await context.env.DB.prepare(
      `UPDATE users
     SET username = ?, updated_at = datetime('now')
     WHERE id = ?`,
    )
      .bind(body.data.username, session.identity.id)
      .run();

    const identity = { ...session.identity, username: body.data.username };
    await safeAudit(context.env, {
      userId: identity.id,
      type: "username_updated",
      request: context.req.raw,
    });

    return context.json({ ok: true, user: identity });
  });

  app.post("/api/account/setup", async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }

    const body = accountSetupSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }

    if (body.data.credential) {
      const refused = unconfirmed(context, session);
      if (refused) return refused;
    }

    const result = await createAccountLifecycle(context.env).setup({
      identity: session.identity,
      username: body.data.username,
      credential: body.data.credential,
      request: context.req.raw,
    });
    if (result.kind === "already_set") {
      return apiError(
        context,
        409,
        "already_set",
        "This account already has a username.",
      );
    }
    if (result.kind === "username_taken") {
      return apiError(
        context,
        409,
        "username_taken",
        "This username is already in use.",
      );
    }
    return context.json({ ok: true, user: result.identity });
  });

  app.delete("/api/account", requireConfirmed(), async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }

    if (
      !(await checkVerification(
        context.env,
        readCookie(context.req.raw, VERIFICATION_COOKIE),
        "fresh",
      ))
    ) {
      return apiError(
        context,
        403,
        "challenge_failed",
        "Security challenge failed.",
      );
    }

    const body = accountDeleteSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }
    if (body.data.confirmEmail !== session.identity.email.toLowerCase()) {
      return apiError(
        context,
        400,
        "confirmation_mismatch",
        "Type your account email to confirm deletion.",
      );
    }
    if (body.data.confirmUsername !== session.identity.username) {
      return apiError(
        context,
        400,
        "confirmation_mismatch",
        "Type your username to confirm deletion.",
      );
    }

    const userId = session.identity.id;
    const ended = endedSessions(
      userId,
      await purgeUserSessions(context.env, userId),
    );
    const deliveries = await prepareBackchannelLogout(context.env, ended);
    if (deliveries.length > 0) {
      deliverBackchannelLogout(context.env, context.executionCtx, deliveries);
    }
    await createAccountLifecycle(context.env).delete({ userId });

    context.header("Set-Cookie", clearSessionCookie());
    return context.json({ ok: true });
  });

  app.post("/api/account/password", requireConfirmed(), async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }

    if (
      !(await checkVerification(
        context.env,
        readCookie(context.req.raw, VERIFICATION_COOKIE),
        "fresh",
      ))
    ) {
      return apiError(
        context,
        403,
        "challenge_failed",
        "Security challenge failed.",
      );
    }

    const body = accountPasswordSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }

    const result = await createAccountLifecycle(context.env).setCredential({
      userId: session.identity.id,
      credential: body.data.credential,
      request: context.req.raw,
    });
    if (result.kind === "exists") {
      return apiError(
        context,
        409,
        "password_exists",
        "This account already has a password. Use the reset flow to change it.",
      );
    }

    return context.json({ ok: true });
  });

  app.post("/api/password/forgot", async (context) => {
    const body = emailActionSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }

    const ip = clientIp(context.req.raw);
    const limit = await rateLimit(
      context.env,
      "password-forgot",
      `${ip}:${body.data.email}`,
      5,
      3600,
    );
    if (!limit.allowed) return rateLimitError(context, limit.retryAfter);

    if (
      !(await checkVerification(
        context.env,
        readCookie(context.req.raw, VERIFICATION_COOKIE),
        "fresh",
      ))
    ) {
      return apiError(
        context,
        400,
        "challenge_failed",
        "Security challenge failed.",
      );
    }

    const user = await findUserByEmail(context.env, body.data.email);
    const canReset =
      user?.email_verified_at &&
      (user.identity_id || (await findPassword(context.env, user.id)));
    if (user && canReset) {
      const reset = await createVerificationToken(
        "PASSWORD_RESET",
        PASSWORD_RESET_TTL_MS,
      );
      await context.env.DB.batch([
        context.env.DB.prepare(
          `DELETE FROM verification_tokens
         WHERE user_id = ? AND purpose = 'PASSWORD_RESET'
           AND consumed_at IS NULL`,
        ).bind(user.id),
        context.env.DB.prepare(
          `INSERT INTO verification_tokens (
           id, user_id, purpose, token_hash, expires_at
         ) VALUES (?, ?, 'PASSWORD_RESET', ?, ?)`,
        ).bind(reset.id, user.id, reset.hash, reset.expiresAt),
      ]);
      await sendPasswordResetEmail(
        context.env,
        user.email,
        user.username ?? "there",
        reset.raw,
      );
      await safeAudit(context.env, {
        userId: user.id,
        type: "password_reset_requested",
        request: context.req.raw,
      });
    }

    return genericEmailResponse(context);
  });

  app.post("/api/password/reset", async (context) => {
    const body = resetPasswordSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }

    const limit = await rateLimit(
      context.env,
      "password-reset",
      clientIp(context.req.raw),
      10,
      3600,
    );
    if (!limit.allowed) return rateLimitError(context, limit.retryAfter);

    const tokenHash = await hashToken(body.data.token);
    const result = await createAccountLifecycle(context.env).resetCredential({
      tokenHash,
      credential: body.data.credential,
      request: context.req.raw,
    });
    if (result.kind === "invalid_token") {
      return apiError(
        context,
        400,
        "invalid_token",
        "Password reset link is invalid or expired.",
      );
    }

    notifyEnded(context, result.ended);
    context.header("Set-Cookie", clearSessionCookie());
    return context.json({ ok: true });
  });
}
