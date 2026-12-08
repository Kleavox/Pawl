import { claimUnverified } from "../account/lifecycle";
import { sendEmail } from "../lib/http";

import { otpEmail } from "../lib/mail";
import { issueOtp, secondsResting, verifyOtp } from "../lib/otp";
import { rateLimit } from "../lib/rate-limit";
import {
  apiError,
  findUserByEmail,
  firstIssue,
  notifyEnded,
  otpRefusal,
  otpStartSchema,
  otpVerifySchema,
  rateLimitError,
  restedRefusal,
  safeAudit,
  startSession,
  trackDevice,
  type PassApp,
} from "./shared";
import { guardSignIn, noteFailedSignIn, rememberDevice } from "./guard";

export function registerOtpRoutes(app: PassApp): void {
  app.post("/api/auth/otp/start", async (context) => {
    const body = otpStartSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }

    const held = await guardSignIn(context, "otp-start", body.data.email);
    if (held) return held;
    const resting = await secondsResting(context.env, body.data.email);
    if (resting !== null) return restedRefusal(context, resting);
    const mailbox = await rateLimit(
      context.env,
      "otp-email",
      body.data.email,
      5,
      900,
    );
    if (!mailbox.allowed) return rateLimitError(context, mailbox.retryAfter);

    const code = await issueOtp(context.env, body.data.email);
    try {
      await sendEmail(context.env, "[pass otp]", {
        to: body.data.email,
        subject: "Your Pawl sign-in code",
        html: otpEmail(code, "Your sign-in code"),
      });
    } catch (cause) {
      console.error("[pass otp email]", cause);
      return apiError(
        context,
        503,
        "email_delivery_failed",
        "The code could not be emailed. Try again in a moment.",
      );
    }

    return context.json({ ok: true });
  });

  app.post("/api/auth/otp/verify", async (context) => {
    const body = otpVerifySchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }

    const held = await guardSignIn(context, "otp-verify", body.data.email);
    if (held) return held;

    const result = await verifyOtp(
      context.env,
      body.data.email,
      body.data.code,
    );
    if (result.status !== "ok") {
      await noteFailedSignIn(context, body.data.email);
    }
    const refused = otpRefusal(context, result);
    if (refused) return refused;

    let user = await findUserByEmail(context.env, body.data.email);
    if (user?.disabled_at) {
      return apiError(
        context,
        403,
        "account_disabled",
        "This account has been disabled.",
      );
    }

    if (!user) {
      const userId = crypto.randomUUID();
      await context.env.DB.prepare(
        `INSERT INTO users (id, email, email_verified_at)
         VALUES (?, ?, datetime('now'))`,
      )
        .bind(userId, body.data.email)
        .run();
      user = {
        id: userId,
        email: body.data.email,
        username: null,
        role: "USER",
        email_verified_at: new Date().toISOString(),
        auth_version: 1,
        disabled_at: null,
        identity_id: null,
        password_hash: null,
      };
    } else if (!user.email_verified_at) {
      const ended = await claimUnverified(context.env, user.id, user.email);
      if (ended === null) {
        return apiError(
          context,
          409,
          "account_changed",
          "This account changed while you were signing in. Try again.",
        );
      }
      notifyEnded(context, ended);
      user = {
        ...user,
        email_verified_at: new Date().toISOString(),
        username: null,
        auth_version: user.auth_version + 1,
        identity_id: null,
        password_hash: null,
      };
    }

    const identity = await startSession(context, user, "code");
    await context.env.DB.prepare(
      `UPDATE users
       SET last_login_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`,
    )
      .bind(user.id)
      .run();
    await safeAudit(context.env, {
      userId: user.id,
      type: "otp_login_succeeded",
      request: context.req.raw,
    });
    await rememberDevice(context, body.data.email);
    await trackDevice(context, user.id, "code");

    return context.json({
      authenticated: true,
      user: identity,
      needsSetup: user.username === null,
    });
  });
}
