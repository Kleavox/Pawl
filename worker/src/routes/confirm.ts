import { sendEmail } from "../lib/http";
import { logFailure } from "../lib/log";
import { otpEmail } from "../lib/mail";
import { issueOtp, secondsResting, verifyOtp } from "../lib/otp";
import { rateLimit } from "../lib/rate-limit";
import { confirmSession } from "../lib/session";
import { guardSignIn, noteFailedSignIn } from "./guard";
import {
  apiError,
  confirmVerifySchema,
  currentSession,
  firstIssue,
  otpRefusal,
  rateLimitError,
  restedRefusal,
  safeAudit,
  type PassApp,
} from "./shared";

export function registerConfirmRoutes(app: PassApp): void {
  app.post("/api/confirm/otp/start", async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }
    const address = session.identity.email.trim().toLowerCase();

    const held = await guardSignIn(context, "otp-start", address);
    if (held) return held;
    const resting = await secondsResting(context.env, address, "confirm");
    if (resting !== null) return restedRefusal(context, resting);
    const mailbox = await rateLimit(context.env, "otp-email", address, 5, 900);
    if (!mailbox.allowed) return rateLimitError(context, mailbox.retryAfter);

    const code = await issueOtp(context.env, address, "confirm");
    try {
      await sendEmail(context.env, "[otp]", {
        to: session.identity.email,
        subject: "Your Pawl confirmation code",
        html: otpEmail(code, "Confirm it is you"),
      });
    } catch (cause) {
      logFailure("[otp email]", cause);
      return apiError(
        context,
        503,
        "email_delivery_failed",
        "The code could not be emailed. Try again in a moment.",
      );
    }
    return context.json({ ok: true });
  });

  app.post("/api/confirm/otp/verify", async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }
    const body = confirmVerifySchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }
    const address = session.identity.email.trim().toLowerCase();

    const held = await guardSignIn(context, "otp-verify", address);
    if (held) return held;
    const result = await verifyOtp(
      context.env,
      address,
      body.data.code,
      "confirm",
    );
    if (result.status !== "ok") await noteFailedSignIn(context, address);
    const refused = otpRefusal(context, result);
    if (refused) return refused;

    await confirmSession(context.env, session.sessionId, Date.now(), "code");
    await safeAudit(context.env, {
      userId: session.identity.id,
      type: "session_confirmed",
      request: context.req.raw,
      metadata: { method: "email_code" },
    });
    return context.json({ ok: true });
  });
}
