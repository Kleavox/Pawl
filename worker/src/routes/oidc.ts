import { timingSafeEqual } from "@pawl/crypto";
import type { SessionIdentity } from "@pawl/protocol";
import {
  CONSENT_SCRIPT_HASH,
  COPY_SCRIPT_HASH,
  RELEASE_SCRIPT_HASH,
  renderBadRequestPage,
  renderConsentPage,
  renderLogoutAskPage,
  renderRefusedPage,
  renderReleasedPage,
} from "@pawl/ui/pages";
import type { Context } from "hono";

import type { Env } from "../env";
import { clearSessionCookie } from "../lib/cookies";
import { hashToken } from "../lib/crypto";
import { logFailure } from "../lib/log";
import { pagePolicy, STATIC_PAGE_POLICY } from "../lib/page-policy";
import { siteOf } from "../lib/site";
import {
  readSessionToken,
  sessionHeld,
  sessionOpen,
  sessionProvedBy,
  sessionStartedAt,
} from "../lib/session";
import {
  CLAIMS_SUPPORTED,
  claimsFor,
  findClaimsUser,
  firstPartyClaims,
  sessionSid,
  type ClaimsUser,
} from "../oidc/claims";
import {
  accessAllows,
  crossOriginAllowed,
  passkeyMet,
  crossOriginRegistered,
  findClient,
  pkceExempt,
  postLogoutUriAllowed,
  redirectUriAllowed,
  SUPPORTED_SCOPES,
  verifyClientSecret,
  type OidcClient,
  type Who,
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
  markerSpent,
  mintMarker,
  readMarker,
  spendMarker,
} from "../oidc/reauth";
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
  endSessionOf,
  rateLimitError,
  type AppEnv,
  type PassApp,
} from "./shared";

type OidcContext = Context<AppEnv>;

const MARKER_PARAM = "pawl_reauth";
const CODE_CHALLENGE = /^[A-Za-z0-9_-]{43}$/u;
const CODE_VERIFIER = /^[A-Za-z0-9._~-]{43,128}$/u;
const encoder = new TextEncoder();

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
  marker: string | null;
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
  const once = (name: string) => query.getAll(name).length <= 1;
  const client =
    once("client_id") && once("redirect_uri")
      ? await findClient(env, query.get("client_id") ?? "")
      : null;
  const redirectUri = query.get("redirect_uri") ?? "";
  if (!client || !redirectUriAllowed(client, redirectUri)) {
    return { kind: "untrusted" };
  }

  const state = query.get("state");
  const refuse = (error: string): ReadAuthorize => ({
    kind: "refused",
    redirect: backToClient(env, redirectUri, { error, state }),
  });

  const names = [...query.keys()];
  if (new Set(names).size !== names.length) return refuse("invalid_request");
  if (query.has("request")) return refuse("request_not_supported");
  if (query.has("request_uri")) return refuse("request_uri_not_supported");
  if (query.get("response_type") !== "code") {
    return refuse("unsupported_response_type");
  }
  const codeChallenge = query.get("code_challenge") ?? "";
  const withoutPkce =
    !query.has("code_challenge") &&
    !query.has("code_challenge_method") &&
    pkceExempt(client, Date.now());
  if (
    !withoutPkce &&
    (query.get("code_challenge_method") !== "S256" ||
      !CODE_CHALLENGE.test(codeChallenge))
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
  const marker = query.get(MARKER_PARAM);
  const bare = new URLSearchParams(query);
  bare.delete(MARKER_PARAM);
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
      query: bare.toString(),
      marker,
    },
  };
}

const LOGOUT_FIELDS = [
  "client_id",
  "id_token_hint",
  "post_logout_redirect_uri",
  "state",
] as const;

const OWN_FORM_POLICY = pagePolicy("'self'");

const FORM_BODY = "application/x-www-form-urlencoded";
const MAX_FORM_BYTES = 16 * 1024;

const CROSS_ORIGIN_METHODS = {
  "/oauth/token": "POST",
  "/oauth/revoke": "POST",
  "/oauth/userinfo": "GET, POST",
};

async function formText(request: Request): Promise<string | null> {
  if (request.body === null) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return new Blob(chunks).text();
    size += value.byteLength;
    if (size > MAX_FORM_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
}

async function formOf(context: OidcContext): Promise<URLSearchParams> {
  return new URLSearchParams((await formText(context.req.raw)) ?? "");
}

async function authorizeParams(context: OidcContext): Promise<URLSearchParams> {
  if (context.req.method !== "POST") {
    return new URL(context.req.url).searchParams;
  }
  const type = (context.req.header("content-type") ?? "")
    .toLowerCase()
    .split(";", 1)[0]
    ?.trim();
  return new URLSearchParams(
    type === FORM_BODY ? ((await formText(context.req.raw)) ?? "") : "",
  );
}

function allowOrigin(context: OidcContext, client: OidcClient | null): void {
  const origin = context.req.header("origin");
  if (
    origin !== undefined &&
    client !== null &&
    crossOriginAllowed(client, origin)
  ) {
    context.header("Access-Control-Allow-Origin", origin);
  }
}

function publicToAnyOrigin(context: OidcContext): void {
  context.header("Access-Control-Allow-Origin", "*");
  context.header("Cross-Origin-Resource-Policy", "cross-origin");
}

function untrusted(context: OidcContext, asked: URLSearchParams) {
  return context.html(
    renderBadRequestPage({
      ...siteOf(context.env),
      clientId: asked.get("client_id") || null,
      address: asked.get("redirect_uri") || null,
    }),
    400,
    { "Content-Security-Policy": pagePolicy("'none'", COPY_SCRIPT_HASH) },
  );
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

function whoOf(user: ClaimsUser): Who {
  return {
    email: user.email,
    verified: user.email_verified_at !== null,
    role: user.role,
  };
}

async function admitted(
  env: Env,
  client: OidcClient,
  userId: string,
): Promise<boolean> {
  if (client.access === "everyone") return true;
  const user = await findClaimsUser(env, userId);
  return user !== null && accessAllows(client, whoOf(user));
}

async function redirectWithCode(
  context: OidcContext,
  request: AuthorizeRequest,
  userId: string,
  sessionId: string,
  status: 302 | 303,
) {
  if (
    wantsFresh(request) &&
    request.marker !== null &&
    !(await spendMarker(context.env, request.marker, request.query))
  ) {
    return signInAgain(context, request, status);
  }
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

function wantsFresh(request: AuthorizeRequest): boolean {
  return request.prompt.includes("login") || request.maxAge !== null;
}

async function freshEnough(
  env: Env,
  request: AuthorizeRequest,
  sessionId: string,
): Promise<boolean> {
  if (!wantsFresh(request)) return true;
  const proved = await sessionStartedAt(env, sessionId);
  if (proved === null) return false;
  const always = request.prompt.includes("login") || request.maxAge === 0;
  if (
    !always &&
    request.maxAge !== null &&
    Date.now() - proved <= request.maxAge * 1000
  ) {
    return true;
  }
  if (request.marker === null) return false;
  const after = await readMarker(env, request.marker, request.query);
  return (
    after !== null &&
    proved >= after &&
    !(await markerSpent(env, request.marker))
  );
}

async function signInAddress(
  env: Env,
  request: AuthorizeRequest,
  fresh: boolean,
): Promise<string> {
  const replay = new URLSearchParams(request.query);
  if (fresh) {
    replay.set(MARKER_PARAM, await mintMarker(env, Date.now(), request.query));
  }
  const signIn = new URL("/", env.PUBLIC_ORIGIN);
  signIn.searchParams.set(
    "returnTo",
    new URL(`/oauth/authorize?${replay}`, env.PUBLIC_ORIGIN).toString(),
  );
  if (fresh) signIn.searchParams.set("reauth", "1");
  if (request.client.requirePasskey) signIn.searchParams.set("passkey", "1");
  return signIn.toString();
}

async function signInAgain(
  context: OidcContext,
  request: AuthorizeRequest,
  status: 302 | 303,
) {
  return context.redirect(
    request.prompt.includes("none")
      ? refusal(context.env, request, "login_required")
      : await signInAddress(context.env, request, true),
    status,
  );
}

function carried(request: AuthorizeRequest): string {
  if (request.marker === null) return request.query;
  const full = new URLSearchParams(request.query);
  full.set(MARKER_PARAM, request.marker);
  return full.toString();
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
    "Content-Security-Policy": pagePolicy(
      `'self' ${source}`,
      CONSENT_SCRIPT_HASH,
    ),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function daysLeft(session: SessionIdentity): number | undefined {
  const left = Date.parse(session.expiresAt) - Date.now();
  return Number.isFinite(left) && left > 0
    ? Math.ceil(left / DAY_MS)
    : undefined;
}

function consentPage(
  request: AuthorizeRequest,
  session: SessionIdentity,
  site: ReturnType<typeof siteOf>,
): string {
  return renderConsentPage({
    ...site,
    client: request.client.name,
    host: request.client.sector,
    holder: session.identity.username ?? session.identity.email,
    email: session.identity.email,
    scopes: request.scopes,
    query: carried(request),
    days: daysLeft(session),
  });
}

function notOpen(
  context: OidcContext,
  request: AuthorizeRequest,
  session: SessionIdentity,
) {
  return context.html(
    renderRefusedPage({
      ...siteOf(context.env),
      client: request.client.name,
      host: request.client.sector,
      username: session.identity.username,
      email: session.identity.email,
      rule: request.client.access === "owner" ? "owner" : "listed",
      query: carried(request),
      back: refusal(context.env, request, "access_denied"),
      days: daysLeft(session),
    }),
    403,
    consentPolicy(request.redirectUri),
  );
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
  const proved =
    code.code_challenge === ""
      ? !form.has("code_verifier") && pkceExempt(client, Date.now())
      : CODE_VERIFIER.test(verifier) &&
        timingSafeEqual(
          encoder.encode(await pkceS256(verifier)),
          encoder.encode(code.code_challenge),
        );
  if (
    code.client_id !== client.id ||
    code.redirect_uri !== form.get("redirect_uri") ||
    !proved
  ) {
    return tokenError(context, 400, "invalid_grant");
  }

  const sessionId = code.session_id;
  const user = await findClaimsUser(env, code.user_id);
  if (!user || sessionId === null || !(await sessionOpen(env, sessionId))) {
    return tokenError(context, 400, "invalid_grant");
  }
  if (!accessAllows(client, whoOf(user))) {
    await revokeGrantFor(env, user.id, client.id);
    return tokenError(context, 400, "invalid_grant");
  }
  if (!passkeyMet(client, await sessionProvedBy(env, sessionId))) {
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
    client.allowedScopes,
    (form.get("scope") ?? "").split(" ").filter(Boolean),
  );
  if (rotated.kind === "scope_refused") {
    return tokenError(context, 400, "invalid_scope");
  }
  if (rotated.kind !== "rotated")
    return tokenError(context, 400, "invalid_grant");

  const user = await findClaimsUser(env, rotated.grant.userId);
  if (!user || !accessAllows(client, whoOf(user))) {
    await revokeGrant(env, rotated.grant.id);
    return tokenError(context, 400, "invalid_grant");
  }
  if (!passkeyMet(client, await sessionProvedBy(env, rotated.sessionId))) {
    return tokenError(context, 400, "invalid_grant");
  }
  const authTime = await sessionStartedAt(env, rotated.sessionId);
  if (authTime === null) return tokenError(context, 400, "invalid_grant");
  const body = await tokenSet(
    env,
    client,
    user,
    rotated.grant.subject,
    rotated.scopes,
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
  const client = claims?.client_id
    ? await findClient(env, claims.client_id)
    : null;
  allowOrigin(context, client);
  const grant = claims?.client_id
    ? await findGrantBySubject(env, claims.client_id, claims.sub)
    : null;
  const user = grant ? await findClaimsUser(env, grant.userId) : null;
  if (
    !claims ||
    !grant ||
    !user ||
    !client ||
    !accessAllows(client, whoOf(user))
  ) {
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
    const path = new URL(context.req.url).pathname;
    if (Object.hasOwn(CROSS_ORIGIN_METHODS, path)) {
      context.header("Vary", "Origin");
    }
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
          await authorizeParams(context),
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
      request_parameter_supported: false,
      request_uri_parameter_supported: false,
      grant_types_supported: ["authorization_code", "refresh_token"],
      subject_types_supported: ["public", "pairwise"],
      id_token_signing_alg_values_supported: ["RS256", "ES256"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: SUPPORTED_SCOPES,
      claims_supported: CLAIMS_SUPPORTED,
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
      logFailure("[jwks]", cause);
      return apiError(
        context,
        503,
        "signing_key_unavailable",
        "Pawl has no signing key.",
      );
    }
  });

  app.on(["GET", "POST"], "/oauth/authorize", async (context) => {
    const asked = await authorizeParams(context);
    const read = await readAuthorize(context.env, asked);
    if (read.kind === "untrusted") return untrusted(context, asked);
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
      return context.redirect(
        await signInAddress(context.env, request, wantsFresh(request)),
        302,
      );
    }

    if (
      !(await freshEnough(context.env, request, session.sessionId)) ||
      !passkeyMet(request.client, session.confirmedBy)
    ) {
      return signInAgain(context, request, 302);
    }

    const userId = session.identity.id;
    if (!(await admitted(context.env, request.client, userId))) {
      return request.prompt.includes("none")
        ? context.redirect(refusal(context.env, request, "access_denied"), 302)
        : notOpen(context, request, session);
    }
    if (!(await consented(context.env, request, userId))) {
      if (request.prompt.includes("none")) {
        return context.redirect(
          refusal(context.env, request, "consent_required"),
          302,
        );
      }
      return context.html(
        consentPage(request, session, siteOf(context.env)),
        200,
        consentPolicy(request.redirectUri),
      );
    }
    return redirectWithCode(context, request, userId, session.sessionId, 302);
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
    const form = await formOf(context);
    const asked = new URLSearchParams(form.get("request") ?? "");
    const read = await readAuthorize(context.env, asked);
    if (read.kind === "untrusted") return untrusted(context, asked);
    if (read.kind === "refused") return context.redirect(read.redirect, 302);
    const { request } = read;

    if (form.get("decision") === "switch") return switchKey(context, request);
    if (form.get("decision") !== "allow") {
      return context.redirect(
        refusal(context.env, request, "access_denied"),
        302,
      );
    }
    if (
      !(await freshEnough(context.env, request, session.sessionId)) ||
      !passkeyMet(request.client, session.confirmedBy)
    ) {
      return signInAgain(context, request, 303);
    }
    const userId = session.identity.id;
    if (!(await admitted(context.env, request.client, userId))) {
      return notOpen(context, request, session);
    }
    await recordGrant(
      context.env,
      userId,
      request.client.id,
      await deriveSub(context.env, request.client, userId),
      request.scopes,
    );
    return redirectWithCode(context, request, userId, session.sessionId, 303);
  });

  app.post("/oauth/switch", async (context) => {
    if (!trustedOrigin(context)) {
      return apiError(
        context,
        403,
        "invalid_origin",
        "Switching keys must come from Pawl's own page.",
      );
    }
    const asked = new URLSearchParams(
      (await formOf(context)).get("request") ?? "",
    );
    const read = await readAuthorize(context.env, asked);
    if (read.kind === "untrusted") return untrusted(context, asked);
    if (read.kind === "refused") return context.redirect(read.redirect, 302);
    return switchKey(context, read.request);
  });

  app.post("/oauth/token", async (context) => {
    context.header("Cache-Control", "no-store");
    context.header("Pragma", "no-cache");
    const text = await formText(context.req.raw);
    if (text === null) return tokenError(context, 400, "invalid_request");
    const form = new URLSearchParams(text);
    const client = await authenticateClient(context, form);
    allowOrigin(context, client);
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

  for (const [path, methods] of Object.entries(CROSS_ORIGIN_METHODS)) {
    app.options(path, async (context) => {
      const origin = context.req.header("origin");
      if (
        origin !== undefined &&
        (await crossOriginRegistered(context.env, origin))
      ) {
        context.header("Access-Control-Allow-Origin", origin);
        context.header("Access-Control-Allow-Methods", methods);
        context.header(
          "Access-Control-Allow-Headers",
          "Authorization, Content-Type",
        );
        context.header("Access-Control-Max-Age", "600");
      }
      return context.body(null, 204);
    });
  }

  app.post("/oauth/revoke", async (context) => {
    const form = await formOf(context);
    const client = await authenticateClient(context, form);
    allowOrigin(context, client);
    if (!client) return tokenError(context, 401, "invalid_client");
    await revokeToken(context.env, client, form.get("token") ?? "");
    return context.body(null, 200);
  });

  async function endSession(
    context: OidcContext,
    token: string | null,
  ): Promise<void> {
    await endSessionOf(context, token);
    context.header("Set-Cookie", clearSessionCookie());
  }

  async function switchKey(context: OidcContext, request: AuthorizeRequest) {
    await endSession(context, readSessionToken(context.req.raw));
    return context.redirect(
      await signInAddress(context.env, request, wantsFresh(request)),
      303,
    );
  }

  function released(
    context: OidcContext,
    client: OidcClient | null,
    next: string | null,
  ) {
    return context.html(
      renderReleasedPage({
        ...siteOf(context.env),
        client: client?.name ?? null,
        next,
        signIn: new URL("/", context.env.PUBLIC_ORIGIN).toString(),
      }),
      200,
      {
        "Content-Security-Policy":
          next === null
            ? STATIC_PAGE_POLICY
            : pagePolicy("'none'", RELEASE_SCRIPT_HASH),
      },
    );
  }

  app.get("/oauth/logout", async (context) => {
    context.header("Cache-Control", "no-store");
    const env = context.env;
    const request = logoutRequest(new URL(context.req.url).searchParams);
    const { client, hint } = await logoutClient(env, request);
    const target = returnAddress(client, request);
    const token = readSessionToken(context.req.raw);
    const sessionId = token ? await hashToken(token) : null;
    const held = sessionId === null ? null : await sessionHeld(env, sessionId);

    if (held && !(await hintIsForSession(hint, client, held.sessionId))) {
      const fields: Record<string, string> = {};
      if (client) fields.client_id = client.id;
      if (target && request.redirect) {
        fields.post_logout_redirect_uri = request.redirect;
        if (request.state) fields.state = request.state;
      }
      return context.html(
        renderLogoutAskPage({
          ...siteOf(env),
          client: client?.name ?? null,
          holder: held.identity.username ?? held.identity.email,
          days: daysLeft(held),
          stay: target ?? new URL("/", env.PUBLIC_ORIGIN).toString(),
          fields,
        }),
        200,
        { "Content-Security-Policy": OWN_FORM_POLICY },
      );
    }

    await endSession(context, token);
    return target
      ? context.redirect(target, 302)
      : released(context, client, null);
  });

  app.post("/oauth/logout", async (context) => {
    context.header("Cache-Control", "no-store");
    const body = await formOf(context);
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
    return released(context, client, returnAddress(client, request));
  });
}
