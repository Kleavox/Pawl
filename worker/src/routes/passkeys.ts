import { decodeBase64Url } from "@pawl/crypto";
import type { SessionIdentity } from "@pawl/protocol";
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
} from "@simplewebauthn/server";
import { z } from "zod";

import {
  aaguidName,
  counterAllows,
  deletePasskey,
  findPasskey,
  findWebauthnUserId,
  listPasskeys,
  savePasskey,
  storeChallenge,
  takeChallenge,
  touchPasskey,
  webauthnUserId,
  type ChallengePurpose,
  type StoredPasskey,
} from "../account/passkeys";
import type { Env } from "../env";
import { makeSessionCookie } from "../lib/cookies";
import { requireConfirmed, unconfirmed } from "../lib/guard-confirmed";
import { confirmSession, createSession } from "../lib/session";
import { guardSignIn, noteFailedSignIn, rememberDevice } from "./guard";
import {
  apiError,
  currentSession,
  findUserById,
  firstIssue,
  safeAudit,
  sessionClient,
  toIdentity,
  trackDevice,
  type AppContext,
  type PassApp,
} from "./shared";

const ALGORITHMS = [-7, -8];
const TIMEOUT_MS = 60000;
const RP_NAME = "Pawl";
const TRANSPORTS = new Set([
  "usb",
  "nfc",
  "ble",
  "internal",
  "hybrid",
  "smart-card",
]);
const COUNTER_CHECKED_HERE = 0;

const base64url = (max: number) =>
  z
    .string()
    .min(1)
    .max(max)
    .regex(/^[A-Za-z0-9_-]+$/u);

const assertionSchema = z
  .object({
    response: z.object({
      id: base64url(1024),
      rawId: base64url(1024),
      type: z.literal("public-key"),
      response: z.object({
        clientDataJSON: base64url(4096),
        authenticatorData: base64url(4096),
        signature: base64url(1024),
        userHandle: base64url(256).nullish(),
      }),
    }),
  })
  .strict();

const attestationSchema = z
  .object({
    response: z.object({
      id: base64url(1024),
      rawId: base64url(1024),
      type: z.literal("public-key"),
      response: z.object({
        clientDataJSON: base64url(4096),
        attestationObject: base64url(16384),
        transports: z.array(z.string().max(32)).max(8).optional(),
      }),
    }),
  })
  .strict();

type Assertion = z.infer<typeof assertionSchema>["response"];

function relyingParty(env: Env): { rpID: string; origin: string } {
  return {
    rpID: new URL(env.PUBLIC_ORIGIN).hostname,
    origin: env.PUBLIC_ORIGIN,
  };
}

function invalidPasskey(context: AppContext, status: 400 | 401) {
  return apiError(
    context,
    status,
    "invalid_passkey",
    "That passkey could not be verified.",
  );
}

function counterRefused(context: AppContext) {
  return apiError(
    context,
    401,
    "passkey_counter",
    "This passkey's counter went backwards. Remove it and add it again.",
  );
}

function toAssertion(assertion: Assertion): AuthenticationResponseJSON {
  return {
    ...assertion,
    clientExtensionResults: {},
    response: {
      ...assertion.response,
      userHandle: assertion.response.userHandle ?? undefined,
    },
  };
}

function refusalOf(cause: unknown): string {
  if (!(cause instanceof Error)) return "unknown";
  const { code } = cause as { code?: unknown };
  return typeof code === "string" ? `${cause.name} ${code}` : cause.name;
}

interface Verified {
  passkey: StoredPasskey;
  reported: number;
}

async function verifyAssertion(
  context: AppContext,
  purpose: Extract<ChallengePurpose, "authenticate" | "confirm">,
  assertion: Assertion,
  session: SessionIdentity | null,
): Promise<Verified | Response> {
  const { env } = context;
  const address = addressOf(session);
  const refuse = async () => {
    await noteFailedSignIn(context, address);
    return invalidPasskey(context, 401);
  };

  const passkey = await findPasskey(env, assertion.id);
  if (!passkey) return refuse();
  if (session && passkey.userId !== session.identity.id) return refuse();

  const handle = await findWebauthnUserId(env, passkey.userId);
  const given = assertion.response.userHandle;
  if (given === undefined || given === null) {
    if (purpose === "authenticate") return refuse();
  } else if (given !== handle) {
    return refuse();
  }

  const { rpID, origin } = relyingParty(env);
  let result;
  try {
    result = await verifyAuthenticationResponse({
      response: toAssertion(assertion),
      expectedChallenge: (challenge) =>
        takeChallenge(env, challenge, purpose, session?.sessionId ?? null),
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: passkey.id,
        publicKey: passkey.publicKey,
        counter: COUNTER_CHECKED_HERE,
        transports: passkey.transports,
      },
      requireUserVerification: true,
    });
  } catch (cause) {
    console.warn("[passkey]", refusalOf(cause));
    return refuse();
  }
  if (!result.verified || !result.authenticationInfo.userVerified) {
    return refuse();
  }
  return { passkey, reported: result.authenticationInfo.newCounter };
}

async function recordUse(
  context: AppContext,
  { passkey, reported }: Verified,
  session: SessionIdentity | null,
): Promise<Response | null> {
  const { env } = context;
  const advanced =
    counterAllows(passkey.signCount, reported) &&
    (await touchPasskey(env, passkey.id, reported, new Date().toISOString()));
  if (advanced) return null;
  await safeAudit(env, {
    userId: passkey.userId,
    type: "passkey_counter_refused",
    request: context.req.raw,
    metadata: { stored: passkey.signCount, reported },
  });
  await noteFailedSignIn(context, addressOf(session));
  return counterRefused(context);
}

function addressOf(session: SessionIdentity | null): string | null {
  return session?.identity.email.trim().toLowerCase() ?? null;
}

export function registerPasskeyRoutes(app: PassApp): void {
  app.post("/api/passkeys/authenticate/options", async (context) => {
    const held = await guardSignIn(context, "passkey-options", null);
    if (held) return held;

    const options = await generateAuthenticationOptions({
      rpID: relyingParty(context.env).rpID,
      userVerification: "required",
      timeout: TIMEOUT_MS,
    });
    await storeChallenge(
      context.env,
      options.challenge,
      "authenticate",
      null,
      null,
    );
    return context.json(options);
  });

  app.post("/api/passkeys/authenticate/verify", async (context) => {
    const body = assertionSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }
    const held = await guardSignIn(context, "passkey-verify", null);
    if (held) return held;

    const checked = await verifyAssertion(
      context,
      "authenticate",
      body.data.response,
      null,
    );
    if (checked instanceof Response) return checked;

    const user = await findUserById(context.env, checked.passkey.userId);
    if (!user) return invalidPasskey(context, 401);
    if (user.disabled_at) {
      return apiError(
        context,
        403,
        "account_disabled",
        "This account has been disabled.",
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
    const counted = await recordUse(context, checked, null);
    if (counted) return counted;

    const identity = toIdentity(user);
    const created = await createSession(
      context.env,
      identity,
      user.auth_version,
      sessionClient(context.req.raw),
      "passkey",
    );
    await context.env.DB.prepare(
      `UPDATE users
       SET last_login_at = datetime('now'), updated_at = datetime('now')
       WHERE id = ?`,
    )
      .bind(user.id)
      .run();
    await safeAudit(context.env, {
      userId: user.id,
      type: "passkey_sign_in",
      request: context.req.raw,
    });
    context.header("Set-Cookie", makeSessionCookie(created.token));
    await rememberDevice(context, user.email);
    await trackDevice(context, user.id, "passkey");

    return context.json({
      authenticated: true,
      user: identity,
      needsSetup: user.username === null,
    });
  });

  app.post(
    "/api/passkeys/register/options",
    requireConfirmed(),
    async (context) => {
      const session = await currentSession(context);
      if (!session) {
        return apiError(context, 401, "unauthorized", "Sign in first.");
      }
      const { identity } = session;

      const existing = await listPasskeys(context.env, identity.id);
      const options = await generateRegistrationOptions({
        rpName: RP_NAME,
        rpID: relyingParty(context.env).rpID,
        userName: identity.email,
        userDisplayName: identity.username ?? identity.email,
        userID: decodeBase64Url(await webauthnUserId(context.env, identity.id)),
        attestationType: "none",
        timeout: TIMEOUT_MS,
        supportedAlgorithmIDs: ALGORITHMS,
        authenticatorSelection: {
          residentKey: "required",
          userVerification: "required",
        },
        excludeCredentials: existing.map((each) => ({
          id: each.id,
          transports: each.transports,
        })),
      });
      await storeChallenge(
        context.env,
        options.challenge,
        "register",
        identity.id,
        session.sessionId,
      );
      return context.json(options);
    },
  );

  app.post(
    "/api/passkeys/register/verify",
    requireConfirmed(),
    async (context) => {
      const session = await currentSession(context);
      if (!session) {
        return apiError(context, 401, "unauthorized", "Sign in first.");
      }
      const body = attestationSchema.safeParse(await context.req.json());
      if (!body.success) {
        return apiError(context, 400, "invalid_input", firstIssue(body.error));
      }

      const { env } = context;
      const { rpID, origin } = relyingParty(env);
      const attestation = body.data.response;
      let result;
      try {
        result = await verifyRegistrationResponse({
          response: { ...attestation, clientExtensionResults: {} },
          expectedChallenge: (challenge) =>
            takeChallenge(env, challenge, "register", session.sessionId),
          expectedOrigin: origin,
          expectedRPID: rpID,
          requireUserVerification: true,
          supportedAlgorithmIDs: ALGORITHMS,
        });
      } catch (cause) {
        console.warn("[passkey]", refusalOf(cause));
        return invalidPasskey(context, 400);
      }
      if (!result.verified || !result.registrationInfo.userVerified) {
        return invalidPasskey(context, 400);
      }

      const { credential, aaguid } = result.registrationInfo;
      if (credential.id !== attestation.id) {
        return invalidPasskey(context, 400);
      }
      const name = aaguidName(aaguid);
      const saved = await savePasskey(env, {
        id: credential.id,
        userId: session.identity.id,
        publicKey: credential.publicKey,
        signCount: credential.counter,
        transports: (attestation.response.transports ?? []).filter((each) =>
          TRANSPORTS.has(each),
        ),
        aaguid,
        name,
      });
      if (!saved) {
        return apiError(
          context,
          409,
          "passkey_exists",
          "This passkey is already registered.",
        );
      }
      await safeAudit(env, {
        userId: session.identity.id,
        type: "passkey_added",
        request: context.req.raw,
        metadata: { name },
      });
      return context.json({ ok: true, passkey: { id: credential.id, name } });
    },
  );

  app.get("/api/passkeys", async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }
    const passkeys = await listPasskeys(context.env, session.identity.id);
    return context.json({
      passkeys: passkeys.map((each) => ({
        id: each.id,
        name: each.name,
        createdAt: each.createdAt,
        lastUsedAt: each.lastUsedAt,
      })),
    });
  });

  app.delete("/api/passkeys/:id", async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }
    const refused = unconfirmed(context, session);
    if (refused) return refused;

    const userId = session.identity.id;
    const id = context.req.param("id");
    const passkey = await findPasskey(context.env, id);
    if (!passkey || passkey.userId !== userId) {
      return apiError(context, 404, "not_found", "Unknown passkey.");
    }
    await deletePasskey(context.env, userId, id);
    await safeAudit(context.env, {
      userId,
      type: "passkey_removed",
      request: context.req.raw,
      metadata: { name: passkey.name },
    });
    return context.json({ ok: true });
  });

  app.post("/api/confirm/passkey/options", async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }
    const { identity } = session;
    const held = await guardSignIn(
      context,
      "passkey-options",
      identity.email.trim().toLowerCase(),
    );
    if (held) return held;

    const passkeys = await listPasskeys(context.env, identity.id);
    if (passkeys.length === 0) {
      return apiError(
        context,
        409,
        "no_passkey",
        "There is no passkey to confirm with.",
      );
    }
    const options = await generateAuthenticationOptions({
      rpID: relyingParty(context.env).rpID,
      userVerification: "required",
      timeout: TIMEOUT_MS,
      allowCredentials: passkeys.map((each) => ({
        id: each.id,
        transports: each.transports,
      })),
    });
    await storeChallenge(
      context.env,
      options.challenge,
      "confirm",
      identity.id,
      session.sessionId,
    );
    return context.json(options);
  });

  app.post("/api/confirm/passkey/verify", async (context) => {
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "unauthorized", "Sign in first.");
    }
    const body = assertionSchema.safeParse(await context.req.json());
    if (!body.success) {
      return apiError(context, 400, "invalid_input", firstIssue(body.error));
    }
    const held = await guardSignIn(
      context,
      "passkey-verify",
      session.identity.email.trim().toLowerCase(),
    );
    if (held) return held;

    const checked = await verifyAssertion(
      context,
      "confirm",
      body.data.response,
      session,
    );
    if (checked instanceof Response) return checked;
    const counted = await recordUse(context, checked, session);
    if (counted) return counted;

    await confirmSession(context.env, session.sessionId, Date.now(), "passkey");
    await safeAudit(context.env, {
      userId: session.identity.id,
      type: "session_confirmed",
      request: context.req.raw,
      metadata: { method: "passkey" },
    });
    return context.json({ ok: true });
  });
}
