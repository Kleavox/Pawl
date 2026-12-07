import type { ConfirmMethod, SessionIdentity } from "@pawl/protocol";
import type { MiddlewareHandler } from "hono";

import {
  apiError,
  currentSession,
  type AppContext,
  type AppEnv,
} from "../routes/shared";
import { isConfirmedBy } from "./session";

const CONFIRMED_BY = ["passkey", "code"] as const;

export function unconfirmed(
  context: AppContext,
  session: SessionIdentity,
  by: readonly ConfirmMethod[] = CONFIRMED_BY,
): Response | null {
  if (isConfirmedBy(session, Date.now(), by)) return null;
  return apiError(
    context,
    409,
    "confirmation_required",
    "Confirm it is you to go on.",
    { needs: by },
  );
}

export function requireConfirmed(): MiddlewareHandler<AppEnv> {
  return async (context, next) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }
    const refused = unconfirmed(context, session);
    if (refused) return refused;
    await next();
  };
}
