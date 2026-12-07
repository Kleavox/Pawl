import { timingSafeEqual } from "@pawl/crypto";
import type { Identity } from "@pawl/protocol";
import {
  renderConsentPage,
  renderErrorPage,
  renderLogoutPage,
} from "@pawl/ui/pages";
import type { Context } from "hono";

import type { Env } from "../env";
import { clearSessionCookie } from "../lib/cookies";
import { hashToken } from "../lib/crypto";
import {
  deleteSession,
  readSessionToken,
  sessionOpen,
  sessionStartedAt,
} from "../lib/session";
import {
  claimsFor,
  findClaimsUser,
  firstPartyClaims,
  sessionSid,
  type ClaimsUser,
} from "../oidc/claims";
import {
  findClient,
  postLogoutUriAllowed,
  redirectUriAllowed,
  SUPPORTED_SCOPES,
  verifyClientSecret,
  type OidcClient,
} from "../oidc/clients";
import { consumeCode, issueCode } from "../oidc/codes";
import { pkceS256 } from "../oidc/jose";
import {
  findGrant,
  findGrantBySubject,
  grantIdForRefreshToken,
  issueRefreshToken,
  recordGrant,
  recordSessionClient,
  revokeGrant,
  revokeGrantFor,
  rotateRefreshToken,
} from "../oidc/grants";
import { hasSigningKey, publicJwks } from "../oidc/keys";
import { readIdTokenHint, type IdTokenHint } from "../oidc/logout";
import {
  deriveSub,
  mintAccessToken,
  mintIdToken,
  TOKEN_TTL_SECONDS,
  verifyAccessToken,
} from "../oidc/tokens";
import {
  apiError,
  clientIp,
  currentSession,
  notifyEnded,
  rateLimitError,
  safeAudit,
  type AppEnv,
  type PassApp,
} from "./shared";

type OidcContext = Context<AppEnv>;

const SITE_NAME = "Pawl";
const CODE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/u;
const CODE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/u;
const encoder = new TextEncoder();

const SCOPE_WORDS: Record<string, string> = {
  openid: "That it is you, by an identifier made for this site alone",
  email: "Your verified email address",
  profile: "Your username",
};

interface AuthorizeRequest {
  client: OidcClient;
  redirectUri: string;
  state: string | null;
  codeChallenge: string;
  nonce: string | null;
  scopes: string[];
  prompt: string[];
  maxAge: number | null;
  query: string;
}

type ReadAuthorize =
  | { kind: "untrusted" }
  | { kind: "refused"; redirect: string }
  | { kind: "ok"; request: AuthorizeRequest };

function backToClient(
  env: Env,
  base: string,
  params: Record<string, string | null>,
): string {
  const target = new URL(base);
  for (const [name, value] of Object.entries({
    ...params,
    iss: env.PUBLIC_ORIGIN,
  })) {
    if (value !== null) target.searchParams.set(name, value);
  }
  return target.toString();
}

function refusal(env: Env, request: AuthorizeRequest, error: string): string {
  return backToClient(env, request.redirectUri, {
    error,
    state: request.state,
  });
}

async function readAuthorize(
  env: Env,
  query: URLSearchParams,
): Promise<ReadAuthorize> {
  const client = await findClient(env, query.get("client_id") ?? "");
  const redirectUri = query.get("redirect_uri") ?? "";
  if (!client || !redirectUriAllowed(client, redirectUri)) {
    return { kind: "untrusted" };
  }

  const state = query.get("state");
  const refuse = (error: string): ReadAuthorize => ({
    kind: "refused",
    redirect: backToClient(env, redirectUri, { error, state }),
  });

  if (query.get("response_type") !== "code") {
    return refuse("unsupported_response_type");
  }
  const codeChallenge = query.get("code_challenge") ?? "";
  if (
    query.get("code_challenge_method") !== "S256" ||
    !CODE_CHALLENGE.test(codeChallenge)
  ) {
    return refuse("invalid_request");
  }
  const scopes = [
    ...new Set((query.get("scope") ?? "").split(" ").filter(Boolean)),
  ];
  if (
    !scopes.includes("openid") ||
    scopes.some(
      (scope) =>
        !SUPPORTED_SCOPES.includes(scope) ||
        !client.allowedScopes.includes(scope),
    )
  ) {
    return refuse("invalid_scope");
  }
  const prompt = (query.get("prompt") ?? "").split(" ").filter(Boolean);
  const maxAge = query.get("max_age");
  if (
    (prompt.includes("none") && prompt.length > 1) ||
    (maxAge !== null && !/^\d+$/u.test(maxAge))
  ) {
    return refuse("invalid_request");
  }

  return {
    kind: "ok",
    request: {
      client,
      redirectUri,
      state,
      codeChallenge,
      nonce: query.get("nonce"),
      scopes,
      prompt,
      maxAge: maxAge === null ? null : Number(maxAge),
      query: query.toString(),
    },
  };
}

const LOGOUT_FIELDS = [
  "client_id",
  "id_token_hint",
  "post_logout_redirect_uri",
  "state",
] as const;

const STATIC_PAGE_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

const OWN_FORM_POLICY =
  "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

function publicToAnyOrigin(context: OidcContext): void {
  context.header("Access-Control-Allow-Origin", "*");
  context.header("Cross-Origin-Resource-Policy", "cross-origin");
}

function untrusted(context: OidcContext) {
  return context.html(renderErrorPage({ code: "400" }), 400, {
    "Content-Security-Policy": STATIC_PAGE_POLICY,
  });
}

async function consented(
  env: Env,
  request: AuthorizeRequest,
  userId: string,
): Promise<boolean> {
  if (request.client.firstParty) return true;
  const grant = await findGrant(env, userId, request.client.id);
  return (
    grant !== null &&
    request.scopes.every((scope) => grant.scopes.includes(scope))
  );
}

async function redirectWithCode(
  context: OidcContext,
  request: AuthorizeRequest,
  userId: string,
  sessionId: string,
) {
  const code = await issueCode(context.env, {
    clientId: request.client.id,
    userId,
    redirectUri: request.redirectUri,
    codeChallenge: request.codeChallenge,
    nonce: request.nonce,
    scopes: request.scopes,
    sessionId,
  });
  return context.redirect(
    backToClient(context.env, request.redirectUri, {
      code,
      state: request.state,
    }),
    302,
  );
}

async function withinMaxAge(
  env: Env,
  sessionId: string,
  maxAge: number,
): Promise<boolean> {
  const started = await sessionStartedAt(env, sessionId);
  return started !== null && Date.now() - started <= maxAge * 1000;
}

function rootOrigin(env: Env): string {
  return `https://${env.ROOT_DOMAIN}`;
}

function consentPolicy(destination: string): Record<string, string> {
  const target = new URL(destination);
  const source =
    target.protocol === "https:"
      ? "https:"
      : target.protocol === "http:"
        ? target.origin
        : target.protocol;
  return {
    "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self' ${source}; frame-ancestors 'none'`,
  };
}

function consentPage(
  request: AuthorizeRequest,
  identity: Identity,
  rootOrigin: string,
  siteName: string,
): string {
  return renderConsentPage({
    clientName: request.client.name,
    sector: request.client.sector,
    holder: identity.username ?? identity.email,
    scopes: request.scopes.map((scope) => SCOPE_WORDS[scope] ?? scope),
    query: request.query,
    rootOrigin,
    siteName,
  });
}

function trustedOrigin(context: OidcContext): boolean {
  const origin = context.req.header("origin");
  return (
    origin !== undefined &&
    (origin === context.env.PUBLIC_ORIGIN ||
      origin === new URL(context.req.url).origin)
  );
}

function tokenError(context: OidcContext, status: 400 | 401, error: string) {
  if (status === 401) context.header("WWW-Authenticate", "Basic");
  return context.json({ error }, status);
}

function parseBasic(
  header: string | undefined,
): { id: string; secret: string } | null {
  if (!header?.startsWith("Basic ")) return null;
  try {
    const decoded = atob(header.slice("Basic ".length));
    const colon = decoded.indexOf(":");
    if (colon < 0) return null;
    return {
      id: decodeURIComponent(decoded.slice(0, colon)),
      secret: decodeURIComponent(decoded.slice(colon + 1)),
    };
  } catch {
    return null;
  }
}

async function authenticateClient(
  context: OidcContext,
  form: URLSearchParams,
): Promise<OidcClient | null> {
  const basic = parseBasic(context.req.header("authorization"));
  const posted = form.get("client_secret");
  if (basic && posted !== null) return null;
  const named = form.get("client_id");
  if (basic && named !== null && named !== basic.id) return null;
  const client = await findClient(context.env, basic?.id ?? named ?? "");
  if (!client) return null;
  const secret = basic?.secret ?? posted;
  if (!client.confidential) return secret === null ? client : null;
  if (secret === null) return null;
  return (await verifyClientSecret(context.env, client.id, secret))
    ? client
    : null;
}

async function tokenSet(
  env: Env,
  client: OidcClient,
  user: ClaimsUser,
  sub: string,
  scopes: string[],
  nonce: string | null,
  sid: string,
  authTime: number,
): Promise<Record<string, string | number>> {
  return {
    access_token: await mintAccessToken(env, {
      audience: [client.id, env.PUBLIC_ORIGIN],
      sub,
      scopes,
      clientId: client.id,
      ...(client.firstParty
        ? { identity: firstPartyClaims(user, scopes, sid) }
        : {}),
    }),
    token_type: "Bearer",
    expires_in: TOKEN_TTL_SECONDS,
    scope: scopes.join(" "),
    id_token: await mintIdToken(env, {
      client,
      sub,
      nonce,
      claims: {
        ...claimsFor(user, scopes),
        sid,
        auth_time: Math.floor(authTime / 1000),
      },
    }),
  };
}

async function exchangeCode(
  context: OidcContext,
  client: OidcClient,
  form: URLSearchParams,
) {
  const env = context.env;
  const consumed = await consumeCode(env, form.get("code") ?? "");
  if (consumed.kind === "replayed") {
    await revokeGrantFor(env, consumed.code.user_id, consumed.code.client_id);
    return tokenError(context, 400, "invalid_grant");
  }
  if (consumed.kind !== "valid")
    return tokenError(context, 400, "invalid_grant");

  const { code } = consumed;
  const verifier = form.get("code_verifier") ?? "";
  if (
    code.client_id !== client.id ||
    code.redirect_uri !== form.get("redirect_uri") ||
    !CODE_VERIFIER.test(verifier) ||
    !timingSafeEqual(
      encoder.encode(await pkceS256(verifier)),
      encoder.encode(code.code_challenge),
    )
  ) {
    return tokenError(context, 400, "invalid_grant");
  }

  const sessionId = code.session_id;
  const user = await findClaimsUser(env, code.user_id);
  if (!user || sessionId === null || !(await sessionOpen(env, sessionId))) {
    return tokenError(context, 400, "invalid_grant");
  }
  const authTime = await sessionStartedAt(env, sessionId);
  if (authTime === null) return tokenError(context, 400, "invalid_grant");

  const scopes = JSON.parse(code.scopes) as string[];
  const sub = await deriveSub(env, client, user.id);
  const grant = await recordGrant(env, user.id, client.id, sub, scopes);
  await recordSessionClient(env, sessionId, client.id);
  const body = await tokenSet(
    env,
    client,
    user,
    sub,
    scopes,
    code.nonce,
    await sessionSid(sessionId, client.id),
    authTime,
  );
  if (!client.firstParty) {
    body.refresh_token = await issueRefreshToken(env, grant.id, sessionId);
  }
  return context.json(body);
}

async function exchangeRefresh(
  context: OidcContext,
  client: OidcClient,
  form: URLSearchParams,
) {
  if (client.firstParty) return tokenError(context, 400, "unauthorized_client");
  const env = context.env;
  const rotated = await rotateRefreshToken(
    env,
    form.get("refresh_token") ?? "",
    client.id,
  );
  if (rotated.kind !== "rotated")
    return tokenError(context, 400, "invalid_grant");

  const user = await findClaimsUser(env, rotated.grant.userId);
  if (!user) {
    await revokeGrant(env, rotated.grant.id);
    return tokenError(context, 400, "invalid_grant");
  }
  const authTime = await sessionStartedAt(env, rotated.sessionId);
  if (authTime === null) return tokenError(context, 400, "invalid_grant");
  const body = await tokenSet(
    env,
    client,
    user,
    rotated.grant.subject,
    rotated.grant.scopes,
    null,
    await sessionSid(rotated.sessionId, client.id),
    authTime,
  );
  body.refresh_token = rotated.raw;
  return context.json(body);
}

function bearer(header: string | undefined): string | null {
  return header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : null;
}

async function userinfo(context: OidcContext) {
  const env = context.env;
  const token = bearer(context.req.header("authorization"));
  const claims = token
    ? await verifyAccessToken(env, token, env.PUBLIC_ORIGIN)
    : null;
  const grant = claims?.client_id
    ? await findGrantBySubject(env, claims.client_id, claims.sub)
    : null;
  const user = grant ? await findClaimsUser(env, grant.userId) : null;
  if (!claims || !grant || !user) {
    context.header("WWW-Authenticate", 'Bearer error="invalid_token"');
    return context.json({ error: "invalid_token" }, 401);
  }
  const scopes = claims.scope
    .split(" ")
    .filter((scope) => grant.scopes.includes(scope));
  return context.json({ sub: claims.sub, ...claimsFor(user, scopes) });
}

async function revokeToken(
  env: Env,
  client: OidcClient,
  token: string,
): Promise<void> {
  const access = await verifyAccessToken(env, token, client.id);
  if (access) {
    const grant = await findGrantBySubject(env, client.id, access.sub);
    if (grant) await revokeGrant(env, grant.id);
    return;
  }
  const grantId = await grantIdForRefreshToken(env, token, client.id);
  if (grantId) await revokeGrant(env, grantId);
}

interface LogoutRequest {
  hint: string | null;
  clientId: string | null;
  redirect: string | null;
  state: string | null;
}

function logoutRequest(params: URLSearchParams): LogoutRequest {
  const read = (name: string) => params.get(name) || null;
  return {
    hint: read("id_token_hint"),
    clientId: read("client_id"),
    redirect: read("post_logout_redirect_uri"),
    state: read("state"),
  };
}

async function logoutClient(
  env: Env,
  request: LogoutRequest,
): Promise<{ client: OidcClient | null; hint: IdTokenHint | null }> {
  const read = request.hint ? await readIdTokenHint(env, request.hint) : null;
  const agrees =
    read !== null &&
    (request.clientId === null || request.clientId === read.clientId);
  const named = request.clientId ?? read?.clientId ?? null;
  const client = named === null ? null : await findClient(env, named);
  return { client, hint: agrees && client !== null ? read : null };
}

function returnAddress(
  client: OidcClient | null,
  request: LogoutRequest,
): string | null {
  if (
    client === null ||
    request.redirect === null ||
    !postLogoutUriAllowed(client, request.redirect)
  ) {
    return null;
  }
  if (request.state === null) return request.redirect;
  const target = new URL(request.redirect);
  target.searchParams.set("state", request.state);
  return target.toString();
}

async function hintIsForSession(
  hint: IdTokenHint | null,
  client: OidcClient | null,
  sessionId: string,
): Promise<boolean> {
  return (
    hint !== null &&
    hint.sid !== null &&
    client !== null &&
    hint.sid === (await sessionSid(sessionId, client.id))
  );
}

export function registerOidcRoutes(app: PassApp): void {
  app.use("/oauth/*", async (context, next) => {
    if (
      context.env.ENVIRONMENT === "production" &&
      !hasSigningKey(context.env)
    ) {
      return apiError(
        context,
        503,
        "signing_key_unavailable",
        "Pawl has no signing key.",
      );
    }
    const path = new URL(context.req.url).pathname;
    const limiter =
      path === "/oauth/authorize"
        ? context.env.AUTHORIZE_RATE_LIMIT
        : path === "/oauth/token"
          ? context.env.TOKEN_RATE_LIMIT
          : undefined;
    if (
      limiter &&
      !(await limiter.limit({ key: clientIp(context.req.raw) })).success
    ) {
      if (path === "/oauth/authorize") {
        const read = await readAuthorize(
          context.env,
          new URL(context.req.url).searchParams,
        );
        if (read.kind === "ok") {
          return context.redirect(
            refusal(context.env, read.request, "temporarily_unavailable"),
            302,
          );
        }
      }
      return rateLimitError(context, 60);
    }
    return next();
  });

  app.get("/.well-known/openid-configuration", (context) => {
    const issuer = context.env.PUBLIC_ORIGIN;
    publicToAnyOrigin(context);
    context.header("Cache-Control", "public, max-age=3600");
    return context.json({
      issuer,
      authorization_endpoint: `${issuer}/oauth/authorize`,
      token_endpoint: `${issuer}/oauth/token`,
      userinfo_endpoint: `${issuer}/oauth/userinfo`,
      jwks_uri: `${issuer}/oauth/jwks.json`,
      revocation_endpoint: `${issuer}/oauth/revoke`,
      end_session_endpoint: `${issuer}/oauth/logout`,
      authorization_response_iss_parameter_supported: true,
      backchannel_logout_supported: true,
      backchannel_logout_session_supported: true,
      response_types_supported: ["code"],
      response_modes_supported: ["query"],
      request_uri_parameter_supported: false,
      grant_types_supported: ["authorization_code", "refresh_token"],
      subject_types_supported: ["public", "pairwise"],
      id_token_signing_alg_values_supported: ["ES256"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: SUPPORTED_SCOPES,
      claims_supported: [
        "sub",
        "email",
        "email_verified",
        "preferred_username",
      ],
      token_endpoint_auth_methods_supported: [
        "client_secret_basic",
        "client_secret_post",
        "none",
      ],
    });
  });

  app.get("/oauth/jwks.json", async (context) => {
    publicToAnyOrigin(context);
    try {
      const jwks = await publicJwks(context.env);
      context.header("Cache-Control", "public, max-age=3600");
      return context.json(jwks);
    } catch (cause) {
      console.error("[pawl jwks]", cause);
      return apiError(
        context,
        503,
        "signing_key_unavailable",
        "Pawl has no signing key.",
      );
    }
  });

  app.get("/oauth/authorize", async (context) => {
    const read = await readAuthorize(
      context.env,
      new URL(context.req.url).searchParams,
    );
    if (read.kind === "untrusted") return untrusted(context);
    if (read.kind === "refused") return context.redirect(read.redirect, 302);
    const { request } = read;

    const session = await currentSession(context);
    if (!session) {
      if (request.prompt.includes("none")) {
        return context.redirect(
          refusal(context.env, request, "login_required"),
          302,
        );
      }
      const replay = new URLSearchParams(request.query);
      const prompt = request.prompt.filter((word) => word !== "login");
      if (prompt.length > 0) replay.set("prompt", prompt.join(" "));
      else replay.delete("prompt");
      replay.delete("max_age");
      const signIn = new URL("/", context.env.PUBLIC_ORIGIN);
      signIn.searchParams.set(
        "returnTo",
        new URL(
          `/oauth/authorize?${replay}`,
          context.env.PUBLIC_ORIGIN,
        ).toString(),
      );
      return context.redirect(signIn.toString(), 302);
    }

    if (
      request.prompt.includes("login") ||
      (request.maxAge !== null &&
        !(await withinMaxAge(context.env, session.sessionId, request.maxAge)))
    ) {
      return context.redirect(
        refusal(context.env, request, "login_required"),
        302,
      );
    }

    const userId = session.identity.id;
    if (!(await consented(context.env, request, userId))) {
      if (request.prompt.includes("none")) {
        return context.redirect(
          refusal(context.env, request, "consent_required"),
          302,
        );
      }
      return context.html(
        consentPage(
          request,
          session.identity,
          rootOrigin(context.env),
          SITE_NAME,
        ),
        200,
        consentPolicy(request.redirectUri),
      );
    }
    return redirectWithCode(context, request, userId, session.sessionId);
  });

  app.post("/oauth/consent", async (context) => {
    if (!trustedOrigin(context)) {
      return apiError(
        context,
        403,
        "invalid_origin",
        "Consent must come from Pawl's own page.",
      );
    }
    const session = await currentSession(context);
    if (!session) {
      return apiError(context, 401, "login_required", "Sign in to continue.");
    }
    const form = new URLSearchParams(await context.req.text());
    const read = await readAuthorize(
      context.env,
      new URLSearchParams(form.get("request") ?? ""),
    );
    if (read.kind === "untrusted") return untrusted(context);
    if (read.kind === "refused") return context.redirect(read.redirect, 302);
    const { request } = read;

    if (form.get("decision") !== "allow") {
      return context.redirect(
        refusal(context.env, request, "access_denied"),
        302,
      );
    }
    const userId = session.identity.id;
    await recordGrant(
      context.env,
      userId,
      request.client.id,
      await deriveSub(context.env, request.client, userId),
      request.scopes,
    );
    return redirectWithCode(context, request, userId, session.sessionId);
  });

  app.post("/oauth/token", async (context) => {
    context.header("Cache-Control", "no-store");
    context.header("Pragma", "no-cache");
    const form = new URLSearchParams(await context.req.text());
    const client = await authenticateClient(context, form);
    if (!client) return tokenError(context, 401, "invalid_client");
    const grantType = form.get("grant_type");
    if (grantType === "authorization_code") {
      return exchangeCode(context, client, form);
    }
    if (grantType === "refresh_token") {
      return exchangeRefresh(context, client, form);
    }
    return tokenError(context, 400, "unsupported_grant_type");
  });

  app.on(["GET", "POST"], "/oauth/userinfo", userinfo);

  app.post("/oauth/revoke", async (context) => {
    const form = new URLSearchParams(await context.req.text());
    const client = await authenticateClient(context, form);
    if (!client) return tokenError(context, 401, "invalid_client");
    await revokeToken(context.env, client, form.get("token") ?? "");
    return context.body(null, 200);
  });

  async function endSession(
    context: OidcContext,
    token: string | null,
  ): Promise<void> {
    const ended = token ? await deleteSession(context.env, token) : [];
    for (const { userId } of ended) {
      await safeAudit(context.env, {
        userId,
        type: "logout",
        request: context.req.raw,
      });
    }
    notifyEnded(context, ended);
    context.header("Set-Cookie", clearSessionCookie());
  }

  app.get("/oauth/logout", async (context) => {
    context.header("Cache-Control", "no-store");
    const env = context.env;
    const request = logoutRequest(new URL(context.req.url).searchParams);
    const { client, hint } = await logoutClient(env, request);
    const target = returnAddress(client, request);
    const token = readSessionToken(context.req.raw);
    const sessionId = token ? await hashToken(token) : null;
    const open = sessionId !== null && (await sessionOpen(env, sessionId));

    if (open && !(await hintIsForSession(hint, client, sessionId))) {
      const fields: Record<string, string> = {};
      if (client) fields.client_id = client.id;
      if (target && request.redirect) {
        fields.post_logout_redirect_uri = request.redirect;
        if (request.state) fields.state = request.state;
      }
      return context.html(
        renderLogoutPage({
          home: env.PUBLIC_ORIGIN,
          siteName: SITE_NAME,
          ask: { fields },
        }),
        200,
        target
          ? consentPolicy(target)
          : { "Content-Security-Policy": OWN_FORM_POLICY },
      );
    }

    await endSession(context, token);
    return target
      ? context.redirect(target, 302)
      : context.html(
          renderLogoutPage({ home: env.PUBLIC_ORIGIN, siteName: SITE_NAME }),
          200,
          { "Content-Security-Policy": STATIC_PAGE_POLICY },
        );
  });

  app.post("/oauth/logout", async (context) => {
    context.header("Cache-Control", "no-store");
    const body = new URLSearchParams(await context.req.text());
    if (!trustedOrigin(context)) {
      const target = new URL("/oauth/logout", context.env.PUBLIC_ORIGIN);
      for (const name of LOGOUT_FIELDS) {
        const value = body.get(name);
        if (value !== null) target.searchParams.set(name, value);
      }
      return context.redirect(target.toString(), 303);
    }
    const request = logoutRequest(body);
    const { client } = await logoutClient(context.env, request);
    await endSession(context, readSessionToken(context.req.raw));
    return context.redirect(
      returnAddress(client, request) ??
        new URL("/", context.env.PUBLIC_ORIGIN).toString(),
      303,
    );
  });
}
