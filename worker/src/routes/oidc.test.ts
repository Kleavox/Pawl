import { MACHINE_PARTS } from "@pawl/ui/pages";
import { SESSION_COOKIE } from "../lib/config";
import { decodeBase64Url } from "@pawl/crypto";
import { Hono } from "hono";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import type { Env } from "../env";
import { hashToken } from "../lib/crypto";
import {
  migratedDb,
  seedClient,
  seedUser,
  type TestDb,
} from "../oidc/db.testkit";
import { sessionSid } from "../oidc/claims";
import { findGrant } from "../oidc/grants";
import { importSigningKey, signJwt, type SigningKey } from "../oidc/jose";
import { loadSigningKey } from "../oidc/keys";
import { mintAccessToken } from "../oidc/tokens";
import { createSession, getSession } from "../lib/session";
import { registerOidcRoutes } from "./oidc";
import type { AppEnv } from "./shared";

const ISSUER = "https://pawl.product.test";
const DES_CB = "https://des.product.test/callback";
const ACCESS_CB = "https://team.cloudflareaccess.com/cdn-cgi/access/callback";
const SPA_CB = "https://spa.product.test/cb";
const DES_BYE = "https://des.product.test/";
const ACCESS_BYE = "https://team.cloudflareaccess.com/goodbye";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const SECRETS = { notes: "notes-secret", "docs-access": "access-secret" };

type ClientId = "notes" | "docs-access" | "spa";

let signingKey: string;
let challenge: string;
let db: TestDb;
let env: Env;
let app: Hono<AppEnv>;
let pending: Promise<unknown>[];
let ctx: ExecutionContext;

function payloadOf(token: string): Record<string, unknown> {
  return JSON.parse(
    new TextDecoder().decode(decodeBase64Url(token.split(".")[1] ?? "")),
  ) as Record<string, unknown>;
}

beforeAll(async () => {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  signingKey = btoa(
    String.fromCharCode(...new Uint8Array(pkcs8 as ArrayBuffer)),
  );
  challenge = await hashToken(VERIFIER);
});

beforeEach(async () => {
  db = migratedDb();
  seedUser(db, {
    id: "user-1",
    email: "owner@product.test",
    username: "owner",
  });
  seedUser(db, { id: "user-2", email: "new@product.test", verified: false });
  seedClient(db, {
    id: "notes",
    name: "Notes",
    redirectUris: [DES_CB],
    postLogoutRedirectUris: [DES_BYE],
    firstParty: true,
    secretHash: await hashToken(SECRETS.notes),
  });
  seedClient(db, {
    id: "docs-access",
    name: "Docs",
    redirectUris: [ACCESS_CB],
    postLogoutRedirectUris: [ACCESS_BYE],
    firstParty: false,
    secretHash: await hashToken(SECRETS["docs-access"]),
    sector: "cloudflareaccess.com",
  });
  seedClient(db, {
    id: "spa",
    redirectUris: [SPA_CB],
    firstParty: true,
    confidential: false,
  });
  env = {
    ENVIRONMENT: "production",
    PUBLIC_ORIGIN: ISSUER,
    ROOT_DOMAIN: "product.test",
    DB: db.DB,
    OIDC_KEY_A: signingKey,
    OIDC_SUB_SECRET: "pairwise-secret",
  } as unknown as Env;
  app = new Hono<AppEnv>();
  registerOidcRoutes(app);
  pending = [];
  ctx = {
    waitUntil: (promise: Promise<unknown>) => {
      pending.push(promise);
    },
    passThroughOnException: () => undefined,
  } as unknown as ExecutionContext;
});

function call(path: string, init?: RequestInit, override?: Partial<Env>) {
  return app.request(
    new URL(path, ISSUER).toString(),
    init,
    {
      ...env,
      ...override,
    } as Env,
    ctx,
  );
}

const callbacks: Record<ClientId, string> = {
  notes: DES_CB,
  "docs-access": ACCESS_CB,
  spa: SPA_CB,
};

function authorizeQuery(
  client: ClientId,
  params: Record<string, string> = {},
): string {
  return new URLSearchParams({
    client_id: client,
    redirect_uri: callbacks[client],
    response_type: "code",
    scope: "openid email profile",
    state: "s-1",
    nonce: "n-1",
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...params,
  }).toString();
}

async function cookieFor(userId = "user-1"): Promise<string> {
  const row = db.sqlite
    .prepare("SELECT email, username, role FROM users WHERE id = ?")
    .get(userId) as { email: string; username: string | null; role: "USER" };
  const { token } = await createSession(
    env,
    { id: userId, email: row.email, username: row.username, role: row.role },
    1,
  );
  return `${SESSION_COOKIE}=${token}`;
}

async function signedInAuthorize(
  client: ClientId,
  params: Record<string, string> = {},
  userId = "user-1",
  override?: Partial<Env>,
) {
  return call(
    `/oauth/authorize?${authorizeQuery(client, params)}`,
    { headers: { cookie: await cookieFor(userId) } },
    override,
  );
}

function location(response: Response): URL {
  return new URL(response.headers.get("location") ?? "about:blank");
}

async function codeFor(
  client: ClientId,
  userId = "user-1",
  params: Record<string, string> = {},
): Promise<string> {
  if (client === "docs-access") {
    await consent(client, "allow", userId, params);
  }
  const response = await signedInAuthorize(client, params, userId);
  const code = location(response).searchParams.get("code");
  if (!code) throw new Error(`no code: ${response.status}`);
  return code;
}

async function consent(
  client: ClientId,
  decision: "allow" | "deny",
  userId = "user-1",
  params: Record<string, string> = {},
  origin = ISSUER,
) {
  return call("/oauth/consent", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      origin,
      cookie: await cookieFor(userId),
    },
    body: new URLSearchParams({
      request: authorizeQuery(client, params),
      decision,
    }).toString(),
  });
}

function basic(client: string, secret: string): string {
  return `Basic ${btoa(`${encodeURIComponent(client)}:${encodeURIComponent(secret)}`)}`;
}

async function exchange(options: {
  client?: ClientId;
  code?: string;
  verifier?: string;
  redirectUri?: string;
  secret?: string | null;
}) {
  const client = options.client ?? "notes";
  const code = options.code ?? (await codeFor(client));
  const secret =
    options.secret === undefined
      ? (SECRETS as Record<string, string>)[client]
      : options.secret;
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: options.redirectUri ?? callbacks[client],
    code_verifier: options.verifier ?? VERIFIER,
  });
  const headers: Record<string, string> = {
    "content-type": "application/x-www-form-urlencoded",
  };
  if (secret) headers.authorization = basic(client, secret);
  else form.set("client_id", client);
  return call("/oauth/token", {
    method: "POST",
    headers,
    body: form.toString(),
  });
}

async function refreshResponse(
  token: string,
  client: ClientId = "docs-access",
) {
  return call("/oauth/token", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: basic(
        client,
        (SECRETS as Record<string, string>)[client] ?? "",
      ),
    },
    body: new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: token,
    }).toString(),
  });
}

function postLogout(
  cookie: string,
  form: Record<string, string> = {},
  origin: string | null = ISSUER,
) {
  return call("/oauth/logout", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      cookie,
      ...(origin === null ? {} : { origin }),
    },
    body: new URLSearchParams(form).toString(),
  });
}

async function grantRevoked(client = "docs-access"): Promise<boolean> {
  return (await findGrant(env, "user-1", client)) === null;
}

describe("discovery", () => {
  it("advertises the issuer and every endpoint a client needs", async () => {
    const response = await call("/.well-known/openid-configuration");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      issuer: ISSUER,
      authorization_endpoint: `${ISSUER}/oauth/authorize`,
      token_endpoint: `${ISSUER}/oauth/token`,
      userinfo_endpoint: `${ISSUER}/oauth/userinfo`,
      jwks_uri: `${ISSUER}/oauth/jwks.json`,
      revocation_endpoint: `${ISSUER}/oauth/revoke`,
      end_session_endpoint: `${ISSUER}/oauth/logout`,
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
      scopes_supported: ["openid", "email", "profile"],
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

  it("serves no connect or subjects endpoint, so consent is authorize's alone", async () => {
    const query = new URLSearchParams({ client_id: "docs-access" });
    expect((await call(`/oauth/connect?${query}`)).status).toBe(404);
    expect(
      (await call("/oauth/connect", { method: "POST", body: query })).status,
    ).toBe(404);
    const subjects = await call("/oauth/subjects", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ subjects: ["a"] }),
    });
    expect(subjects.status).toBe(404);
  });
});

describe("jwks", () => {
  it("publishes public keys only, cacheably", async () => {
    const response = await call("/oauth/jwks.json");
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("max-age");
    const { keys } = (await response.json()) as { keys: object[] };
    expect(keys).toHaveLength(1);
    expect(keys[0]).not.toHaveProperty("d");
  });

  it("answers a named 503 rather than an empty key set when no key exists", async () => {
    const response = await call("/oauth/jwks.json", undefined, {
      ENVIRONMENT: "development",
      OIDC_KEY_A: undefined,
    });
    expect(response.status).toBe(503);
    expect(((await response.json()) as { code: string }).code).toBe(
      "signing_key_unavailable",
    );
  });
});

async function expectBadRequestPage(response: Response, label: string) {
  expect(response.status, label).toBe(400);
  expect(response.headers.get("location"), label).toBeNull();
  expect(response.headers.get("content-type"), label).toContain("text/html");
  expect(await response.text(), label).toContain("Bad request");
}

const NEAR_MISSES: Record<string, string> = {
  "a trailing slash": `${DES_CB}/`,
  "another case": "https://des.product.test/CALLBACK",
  "an added query": `${DES_CB}?a=1`,
  "an added fragment": `${DES_CB}#x`,
  "another host case": "https://DES.product.test/callback",
  "a different port": "https://des.product.test:8443/callback",
  "an encoded path": "https://des.product.test/%63allback",
  "a different scheme": "http://des.product.test/callback",
};

describe("/oauth/authorize", () => {
  it("refuses to redirect to an unregistered uri, with a page", async () => {
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes", { redirect_uri: "https://evil.test/cb" })}`,
    );
    await expectBadRequestPage(response, "evil");
  });

  it("refuses an unknown client without redirecting anywhere, with a page", async () => {
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes", { client_id: "nobody" })}`,
    );
    await expectBadRequestPage(response, "nobody");
  });

  it("matches the redirect uri exactly: no near miss reaches a redirect, even for a person signed in", async () => {
    for (const [label, uri] of Object.entries(NEAR_MISSES)) {
      await expectBadRequestPage(
        await signedInAuthorize("notes", { redirect_uri: uri }),
        label,
      );
      await expectBadRequestPage(
        await call(
          `/oauth/authorize?${authorizeQuery("notes", { redirect_uri: uri, prompt: "none" })}`,
        ),
        label,
      );
    }
  });

  it("wears a strict policy on the bad-request page", async () => {
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes", { client_id: "nobody" })}`,
    );
    expect(response.headers.get("content-security-policy")).toContain(
      "default-src 'none'",
    );
    expect(response.headers.get("content-security-policy")).toContain(
      "form-action 'none'",
    );
  });

  it("rejects plain PKCE", async () => {
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes", { code_challenge_method: "plain", code_challenge: VERIFIER })}`,
    );
    expect(response.status).toBe(302);
    expect(location(response).searchParams.get("error")).toBe(
      "invalid_request",
    );
  });

  it("rejects a request with no PKCE at all", async () => {
    const query = new URLSearchParams(authorizeQuery("notes"));
    query.delete("code_challenge");
    query.delete("code_challenge_method");
    const response = await call(`/oauth/authorize?${query}`);
    expect(location(response).searchParams.get("error")).toBe(
      "invalid_request",
    );
  });

  it("requires the openid scope", async () => {
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes", { scope: "email" })}`,
    );
    expect(location(response).searchParams.get("error")).toBe("invalid_scope");
  });

  it("refuses a scope the client was not allowed", async () => {
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes", { scope: "openid admin" })}`,
    );
    expect(location(response).searchParams.get("error")).toBe("invalid_scope");
  });

  it("answers login_required on the redirect uri when prompt=none and no session exists", async () => {
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes", { prompt: "none" })}`,
    );
    expect(response.status).toBe(302);
    const target = location(response);
    expect(target.origin + target.pathname).toBe(DES_CB);
    expect(target.searchParams.get("error")).toBe("login_required");
    expect(target.searchParams.get("state")).toBe("s-1");
  });

  it("sends a signed-out person to sign in, and back to this request afterwards", async () => {
    const response = await call(`/oauth/authorize?${authorizeQuery("notes")}`);
    expect(response.status).toBe(302);
    const target = location(response);
    expect(target.origin).toBe(ISSUER);
    const back = new URL(target.searchParams.get("returnTo") ?? "");
    expect(back.origin + back.pathname).toBe(`${ISSUER}/oauth/authorize`);
    expect(back.searchParams.get("client_id")).toBe("notes");
  });

  it("passes state through untouched", async () => {
    const state = "a b&c=d";
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes", { prompt: "none", state })}`,
    );
    expect(location(response).searchParams.get("state")).toBe(state);
  });

  it("hands a signed-in person's first-party client a code without asking", async () => {
    const response = await signedInAuthorize("notes");
    expect(response.status).toBe(302);
    const target = location(response);
    expect(target.origin + target.pathname).toBe(DES_CB);
    expect(target.searchParams.get("code")).toBeTruthy();
    expect(target.searchParams.get("state")).toBe("s-1");
  });
});

describe("consent", () => {
  it("is shown for a third-party client with no grant", async () => {
    const response = await signedInAuthorize("docs-access");
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toContain("cloudflareaccess.com");
    expect(body).toContain("Docs");
    expect(body).not.toContain("code=");
  });

  it("guards the page with a CSP whose form reaches Pawl and secure hops only, so an app's callback can send the person on, as Cloudflare Access does", async () => {
    const response = await signedInAuthorize("docs-access");
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'self' https:; frame-ancestors 'none'",
    );
  });

  it("asks on the machine's screen, with one Allow, one Deny, and the keypad answering too", async () => {
    const body = await (await signedInAuthorize("docs-access")).text();
    expect(body).toContain("NOTHING SHARED YET");
    expect(body.match(/>Allow</g)).toHaveLength(1);
    expect(body.match(/>Deny</g)).toHaveLength(1);
    for (const [label, key, value] of [
      ["GO", "key--go", "allow"],
      ["CLR", "key--fn", "deny"],
    ] as const) {
      const button =
        new RegExp(
          `<button[^>]*>${label}(?:<(?:span|svg)[^>]*data-tactile[\\s\\S]*?)?</button>`,
        ).exec(body)?.[0] ?? "";
      expect(button, label).toContain(key);
      expect(button, label).toContain('type="submit"');
      expect(button, label).toContain('form="consent"');
      expect(button, label).toContain('name="decision"');
      expect(button, label).toContain(`value="${value}"`);
      expect(button, label).toContain('aria-describedby="keys-caption"');
    }
    expect(body).toMatch(/data-screen[^>]*>CONSENT</);
    expect(body).toMatch(/data-page-bar[^>]*><span[^>]*>CONSENT</);
    expect(body).toMatch(/<div[^>]*data-camera[^>]*data-framing="screen"/);
    for (const part of MACHINE_PARTS) {
      expect(
        body.match(new RegExp(`data-part="${part}"`, "g")),
        part,
      ).toHaveLength(1);
    }
    expect(body).not.toMatch(/<header\b|<footer\b|<script\b/);
  });

  it("wears the site's own name on the marquee", async () => {
    const body = await (await signedInAuthorize("docs-access")).text();
    expect(body).toContain(">PAWL</p>");
    expect(body).toContain(`© ${new Date().getFullYear()} Pawl`);
  });

  it("names the client's registered domain, not a value from the query", async () => {
    const response = await signedInAuthorize("docs-access", {
      client_name: "Totally Safe",
    });
    expect(await response.text()).not.toContain("Totally Safe");
  });

  it("answers consent_required instead of a page when prompt=none", async () => {
    const response = await signedInAuthorize("docs-access", {
      prompt: "none",
    });
    expect(location(response).searchParams.get("error")).toBe(
      "consent_required",
    );
  });

  it("records the grant and issues a code when allowed", async () => {
    const response = await consent("docs-access", "allow");
    expect(response.status).toBe(302);
    expect(location(response).searchParams.get("code")).toBeTruthy();
    expect(await grantRevoked()).toBe(false);
  });

  it("is skipped on a later sign-in once the grant exists", async () => {
    await consent("docs-access", "allow");
    const response = await signedInAuthorize("docs-access");
    expect(location(response).searchParams.get("code")).toBeTruthy();
  });

  it("is asked again when the client wants more than was granted", async () => {
    await consent("docs-access", "allow", "user-1", { scope: "openid" });
    const response = await signedInAuthorize("docs-access");
    expect(response.status).toBe(200);
  });

  it("tells the client access_denied when refused, and grants nothing", async () => {
    const response = await consent("docs-access", "deny");
    expect(location(response).searchParams.get("error")).toBe("access_denied");
    expect(location(response).searchParams.get("code")).toBeNull();
    expect(await grantRevoked()).toBe(true);
  });

  it("refuses a consent posted from another site", async () => {
    const response = await consent(
      "docs-access",
      "allow",
      "user-1",
      {},
      "https://evil.test",
    );
    expect(response.status).toBe(403);
    expect(await grantRevoked()).toBe(true);
  });

  it("validates the request it carries from scratch", async () => {
    await expectBadRequestPage(
      await consent("docs-access", "allow", "user-1", {
        redirect_uri: "https://evil.test/cb",
      }),
      "evil",
    );
  });

  it("matches the carried redirect uri exactly too, whether allowed or denied", async () => {
    for (const decision of ["allow", "deny"] as const) {
      for (const [label, uri] of [
        ["a trailing slash", `${ACCESS_CB}/`],
        ["an added query", `${ACCESS_CB}?a=1`],
        ["an added fragment", `${ACCESS_CB}#x`],
        ["another case", ACCESS_CB.replace("callback", "CALLBACK")],
      ] as const) {
        expect(uri, label).not.toBe(ACCESS_CB);
        await expectBadRequestPage(
          await consent("docs-access", decision, "user-1", {
            redirect_uri: uri,
          }),
          `${decision} ${label}`,
        );
      }
    }
    expect(await grantRevoked()).toBe(true);
  });

  it("refuses a consent without a live session", async () => {
    const response = await call("/oauth/consent", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: ISSUER,
      },
      body: new URLSearchParams({
        request: authorizeQuery("docs-access"),
        decision: "allow",
      }).toString(),
    });
    expect(response.status).toBe(401);
  });
});

describe("the iss parameter on every answer to the client", () => {
  function issOf(response: Response): string | null {
    return location(response).searchParams.get("iss");
  }

  it("is on the code redirect, as the exact issuer", async () => {
    const response = await signedInAuthorize("notes");
    expect(response.status).toBe(302);
    expect(issOf(response)).toBe(ISSUER);
    expect(location(response).searchParams.get("code")).toBeTruthy();
    expect(response.headers.get("location")).toContain(
      `iss=${encodeURIComponent(ISSUER)}`,
    );
  });

  it("is on the code redirect after consent", async () => {
    const response = await consent("docs-access", "allow");
    expect(location(response).searchParams.get("code")).toBeTruthy();
    expect(issOf(response)).toBe(ISSUER);
  });

  it("is on access_denied", async () => {
    const response = await consent("docs-access", "deny");
    expect(location(response).searchParams.get("error")).toBe("access_denied");
    expect(issOf(response)).toBe(ISSUER);
  });

  it("is on login_required and consent_required for prompt=none", async () => {
    const signedOut = await call(
      `/oauth/authorize?${authorizeQuery("notes", { prompt: "none" })}`,
    );
    expect(location(signedOut).searchParams.get("error")).toBe(
      "login_required",
    );
    expect(issOf(signedOut)).toBe(ISSUER);
    const unasked = await signedInAuthorize("docs-access", { prompt: "none" });
    expect(location(unasked).searchParams.get("error")).toBe(
      "consent_required",
    );
    expect(issOf(unasked)).toBe(ISSUER);
  });

  it("is on every refusal the request earns, with the state kept", async () => {
    const noChallenge = new URLSearchParams(authorizeQuery("notes"));
    noChallenge.delete("code_challenge");
    const noMethod = new URLSearchParams(authorizeQuery("notes"));
    noMethod.delete("code_challenge_method");
    const cases: [string, string, string][] = [
      [
        "plain PKCE",
        authorizeQuery("notes", {
          code_challenge_method: "plain",
          code_challenge: VERIFIER,
        }),
        "invalid_request",
      ],
      ["no challenge", noChallenge.toString(), "invalid_request"],
      ["no method", noMethod.toString(), "invalid_request"],
      [
        "a short challenge",
        authorizeQuery("notes", { code_challenge: "short" }),
        "invalid_request",
      ],
      [
        "response_type token",
        authorizeQuery("notes", { response_type: "token" }),
        "unsupported_response_type",
      ],
      [
        "no openid",
        authorizeQuery("notes", { scope: "email" }),
        "invalid_scope",
      ],
      [
        "a scope not allowed",
        authorizeQuery("notes", { scope: "openid admin" }),
        "invalid_scope",
      ],
    ];
    for (const [label, query, error] of cases) {
      const response = await call(`/oauth/authorize?${query}`);
      expect(response.status, label).toBe(302);
      const target = location(response);
      expect(target.origin + target.pathname, label).toBe(DES_CB);
      expect(target.searchParams.get("error"), label).toBe(error);
      expect(target.searchParams.get("iss"), label).toBe(ISSUER);
      expect(target.searchParams.get("state"), label).toBe("s-1");
    }
  });

  it("is on a rate-limited sign-in sent back to the app", async () => {
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes", { prompt: "none" })}`,
      undefined,
      {
        AUTHORIZE_RATE_LIMIT: { limit: async () => ({ success: false }) },
      } as unknown as Partial<Env>,
    );
    expect(location(response).searchParams.get("error")).toBe(
      "temporarily_unavailable",
    );
    expect(issOf(response)).toBe(ISSUER);
  });

  it("is kept beside a query the registered uri already carries", async () => {
    db.sqlite
      .prepare("UPDATE oauth_clients SET redirect_uris = ? WHERE id = 'notes'")
      .run(JSON.stringify([`${DES_CB}?tenant=a`]));
    const response = await signedInAuthorize("notes", {
      redirect_uri: `${DES_CB}?tenant=a`,
    });
    const target = location(response);
    expect(target.searchParams.get("tenant")).toBe("a");
    expect(target.searchParams.get("iss")).toBe(ISSUER);
    expect(target.searchParams.get("code")).toBeTruthy();
  });

  it("replaces an iss the registered uri carries itself, and says it once", async () => {
    const registered = `${DES_CB}?iss=evil`;
    db.sqlite
      .prepare("UPDATE oauth_clients SET redirect_uris = ? WHERE id = 'notes'")
      .run(JSON.stringify([registered]));
    for (const response of [
      await signedInAuthorize("notes", { redirect_uri: registered }),
      await signedInAuthorize("notes", {
        redirect_uri: registered,
        scope: "openid admin",
      }),
    ]) {
      expect(location(response).searchParams.getAll("iss")).toEqual([ISSUER]);
      expect(response.headers.get("location")?.match(/iss=/g)).toHaveLength(1);
    }
  });

  it("is on a code and on a refusal even when the request carries no state", async () => {
    const without = (params: Record<string, string> = {}) => {
      const query = new URLSearchParams(authorizeQuery("notes", params));
      query.delete("state");
      return `/oauth/authorize?${query}`;
    };
    const cookie = await cookieFor();
    const code = await call(without(), { headers: { cookie } });
    expect(location(code).searchParams.get("code")).toBeTruthy();
    expect(location(code).searchParams.has("state")).toBe(false);
    expect(issOf(code)).toBe(ISSUER);

    const refused = await call(without({ prompt: "none" }));
    expect(location(refused).searchParams.get("error")).toBe("login_required");
    expect(location(refused).searchParams.has("state")).toBe(false);
    expect(issOf(refused)).toBe(ISSUER);

    const denied = await call(without({ scope: "email" }));
    expect(location(denied).searchParams.get("error")).toBe("invalid_scope");
    expect(location(denied).searchParams.has("state")).toBe(false);
    expect(issOf(denied)).toBe(ISSUER);
  });

  it("is never taken from the request", async () => {
    const response = await signedInAuthorize("notes", {
      iss: "https://evil.test",
    });
    expect(issOf(response)).toBe(ISSUER);
  });
});

describe("/oauth/token", () => {
  it("exchanges a code for tokens a first-party client can trust", async () => {
    const response = await exchange({});
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    const body = (await response.json()) as Record<string, string>;
    expect(body).toMatchObject({ token_type: "Bearer", expires_in: 600 });
    expect(payloadOf(body.id_token ?? "")).toMatchObject({
      iss: ISSUER,
      aud: "notes",
      sub: "user-1",
      nonce: "n-1",
      email: "owner@product.test",
      email_verified: true,
      preferred_username: "owner",
    });
    expect(payloadOf(body.access_token ?? "")).toMatchObject({
      aud: ["notes", ISSUER],
      sub: "user-1",
      client_id: "notes",
    });
  });

  it("rejects a code whose verifier does not match the challenge", async () => {
    const response = await exchange({
      verifier: "wrong-verifier-wrong-verifier-wrong-verifier",
    });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toBe(
      "invalid_grant",
    );
  });

  it("rejects a code presented for a different redirect uri", async () => {
    const response = await exchange({
      redirectUri: "https://des.product.test/other",
    });
    expect(response.status).toBe(400);
  });

  it("revokes the grant when a code is replayed", async () => {
    const code = await codeFor("docs-access");
    expect((await exchange({ client: "docs-access", code })).status).toBe(200);
    const second = await exchange({ client: "docs-access", code });
    expect(second.status).toBe(400);
    expect(await grantRevoked()).toBe(true);
  });

  it("requires a secret from a confidential client", async () => {
    const response = await exchange({ secret: null });
    expect(response.status).toBe(401);
    expect(((await response.json()) as { error: string }).error).toBe(
      "invalid_client",
    );
  });

  it("accepts a confidential client's secret in the form body too", async () => {
    const code = await codeFor("notes");
    const response = await call("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: DES_CB,
        code_verifier: VERIFIER,
        client_id: "notes",
        client_secret: SECRETS.notes,
      }).toString(),
    });
    expect(response.status).toBe(200);
  });

  it("refuses a client that authenticates two ways at once", async () => {
    const code = await codeFor("notes");
    const response = await call("/oauth/token", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: basic("notes", SECRETS.notes),
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: DES_CB,
        code_verifier: VERIFIER,
        client_secret: SECRETS.notes,
      }).toString(),
    });
    expect(response.status).toBe(401);
  });

  it("rejects a wrong secret in the form body", async () => {
    const code = await codeFor("notes");
    const response = await call("/oauth/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: DES_CB,
        code_verifier: VERIFIER,
        client_id: "notes",
        client_secret: "guess",
      }).toString(),
    });
    expect(response.status).toBe(401);
  });

  it("rejects a wrong secret", async () => {
    expect((await exchange({ secret: "guess" })).status).toBe(401);
  });

  it("refuses a code issued to another client", async () => {
    const code = await codeFor("spa");
    expect(
      (await exchange({ client: "notes", code, redirectUri: SPA_CB })).status,
    ).toBe(400);
  });

  it("lets a public client exchange with PKCE alone", async () => {
    const response = await exchange({ client: "spa", secret: null });
    expect(response.status).toBe(200);
  });

  it("gives a third-party client a pairwise sub and a refresh token", async () => {
    const response = await exchange({ client: "docs-access" });
    const body = (await response.json()) as Record<string, string>;
    expect(payloadOf(body.id_token ?? "").sub).not.toBe("user-1");
    expect(typeof body.refresh_token).toBe("string");
  });

  it("never hands a first-party client a refresh token", async () => {
    const body = (await (await exchange({})).json()) as Record<string, unknown>;
    expect(body).not.toHaveProperty("refresh_token");
  });

  it("lets no unverified email leave the provider", async () => {
    const code = await codeFor("notes", "user-2");
    const body = (await (await exchange({ code })).json()) as Record<
      string,
      string
    >;
    const claims = payloadOf(body.id_token ?? "");
    expect(claims).not.toHaveProperty("email");
    expect(claims).not.toHaveProperty("email_verified");
  });

  it("logs no secret material when an exchange fails", async () => {
    const lines: unknown[][] = [];
    const spies = (["error", "warn", "log", "info"] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => {
        lines.push(args);
      }),
    );
    const code = await codeFor("notes");
    await exchange({
      code,
      verifier: "wrong-verifier-wrong-verifier-wrong-verifier",
    });
    await exchange({ code, secret: "s3cret-client-secret" });
    for (const spy of spies) spy.mockRestore();
    const logged = JSON.stringify(lines);
    expect(logged).not.toContain("s3cret-client-secret");
    expect(logged).not.toContain(code);
  });
});

describe("refresh", () => {
  async function firstRefresh(): Promise<string> {
    const body = (await (await exchange({ client: "docs-access" })).json()) as {
      refresh_token: string;
    };
    return body.refresh_token;
  }

  async function signedInExchange(cookie: string) {
    await consent("docs-access", "allow");
    const response = await call(
      `/oauth/authorize?${authorizeQuery("docs-access")}`,
      { headers: { cookie } },
    );
    const code = location(response).searchParams.get("code") ?? "";
    return (await (await exchange({ client: "docs-access", code })).json()) as {
      id_token: string;
      refresh_token: string;
    };
  }

  it("gives the ID token of a refresh the same sid as the one the code gave, through every rotation", async () => {
    const first = await signedInExchange(await cookieFor());
    const sid = payloadOf(first.id_token).sid;
    expect(typeof sid).toBe("string");
    const second = (await (
      await refreshResponse(first.refresh_token)
    ).json()) as {
      id_token: string;
      refresh_token: string;
    };
    expect(payloadOf(second.id_token).sid).toBe(sid);
    const third = (await (
      await refreshResponse(second.refresh_token)
    ).json()) as {
      id_token: string;
    };
    expect(payloadOf(third.id_token).sid).toBe(sid);
    expect(payloadOf(third.id_token)).not.toHaveProperty("nonce");
  });

  it("is refused once the person has signed out, and the grant stays", async () => {
    const cookie = await cookieFor();
    const { refresh_token } = await signedInExchange(cookie);
    await postLogout(cookie);
    const response = await refreshResponse(refresh_token);
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toBe(
      "invalid_grant",
    );
    expect(await grantRevoked()).toBe(false);
  });

  it("keeps working, with the same sid, when the session only ran out of idle time", async () => {
    const first = await signedInExchange(await cookieFor());
    db.sqlite
      .prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'")
      .run();
    const response = await refreshResponse(first.refresh_token);
    expect(response.status).toBe(200);
    const body = (await response.json()) as { id_token: string };
    expect(payloadOf(body.id_token).sid).toBe(payloadOf(first.id_token).sid);
    expect(db.sqlite.prepare("SELECT expires_at FROM sessions").get()).toEqual({
      expires_at: "2000-01-01T00:00:00.000Z",
    });
  });

  it("is refused when the session's absolute end has passed", async () => {
    const { refresh_token } = await signedInExchange(await cookieFor());
    db.sqlite
      .prepare("UPDATE sessions SET ends_at = '2000-01-01T00:00:00.000Z'")
      .run();
    expect((await refreshResponse(refresh_token)).status).toBe(400);
  });

  it("is refused after every session is revoked at once, or the password was reset", async () => {
    const { refresh_token } = await signedInExchange(await cookieFor());
    db.sqlite.prepare("UPDATE users SET auth_version = 2").run();
    expect((await refreshResponse(refresh_token)).status).toBe(400);
  });

  it("is refused when the person has been disabled", async () => {
    const { refresh_token } = await signedInExchange(await cookieFor());
    db.sqlite.prepare("UPDATE users SET disabled_at = datetime('now')").run();
    expect((await refreshResponse(refresh_token)).status).toBe(400);
  });

  it("is refused once the person signs out with a cookie whose session had run out of idle time", async () => {
    const cookie = await cookieFor();
    const { refresh_token } = await signedInExchange(cookie);
    db.sqlite
      .prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'")
      .run();
    await postLogout(cookie);
    expect(
      db.sqlite
        .prepare("SELECT COUNT(*) AS n FROM sessions WHERE revoked_at IS NULL")
        .get(),
    ).toEqual({ n: 1 });
    expect((await refreshResponse(refresh_token)).status).toBe(400);
  });

  it("keeps working in a session that is still live, whatever other sessions do", async () => {
    const here = await cookieFor();
    const elsewhere = await cookieFor();
    const { refresh_token } = await signedInExchange(here);
    await postLogout(elsewhere);
    expect((await refreshResponse(refresh_token)).status).toBe(200);
  });

  it("rotates on use, and the old token stops working", async () => {
    const first = await firstRefresh();
    const response = await refreshResponse(first);
    expect(response.status).toBe(200);
    const second = ((await response.json()) as { refresh_token: string })
      .refresh_token;
    expect(second).not.toBe(first);
    expect((await refreshResponse(first)).status).toBe(400);
  });

  it("revokes the whole grant when a retired token is replayed", async () => {
    const first = await firstRefresh();
    const second = (
      (await (await refreshResponse(first)).json()) as {
        refresh_token: string;
      }
    ).refresh_token;
    await refreshResponse(first);
    expect((await refreshResponse(second)).status).toBe(400);
    expect(await grantRevoked()).toBe(true);
  });

  it("is refused to a first-party client", async () => {
    const response = await refreshResponse("anything", "notes");
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toBe(
      "unauthorized_client",
    );
  });
});

describe("/oauth/userinfo", () => {
  async function accessToken(client: ClientId = "notes"): Promise<string> {
    const body = (await (await exchange({ client })).json()) as {
      access_token: string;
    };
    return body.access_token;
  }

  it("answers the claims the token's scopes allow", async () => {
    const response = await call("/oauth/userinfo", {
      headers: { authorization: `Bearer ${await accessToken()}` },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      sub: "user-1",
      email: "owner@product.test",
      email_verified: true,
      preferred_username: "owner",
    });
  });

  it("rejects an access token whose aud is another resource", async () => {
    const token = await mintAccessToken(env, {
      audience: "https://somewhere.else.test",
      sub: "user-1",
      scopes: ["openid", "email"],
      clientId: "notes",
    });
    const response = await call("/oauth/userinfo", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(401);
  });

  it("rejects a token shaped like an access token but typed as an ID token", async () => {
    await accessToken();
    const iat = Math.floor(Date.now() / 1000);
    const token = await signJwt(await loadSigningKey(env), {
      iss: ISSUER,
      aud: ISSUER,
      sub: "user-1",
      scope: "openid email",
      client_id: "notes",
      iat,
      exp: iat + 600,
    });
    const response = await call("/oauth/userinfo", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(401);
  });

  it("stops answering once the grant is revoked", async () => {
    const token = await accessToken("docs-access");
    const grant = await findGrant(env, "user-1", "docs-access");
    db.sqlite
      .prepare(
        "UPDATE oauth_grants SET revoked_at = datetime('now') WHERE id = ?",
      )
      .run(grant?.id ?? "");
    const response = await call("/oauth/userinfo", {
      headers: { authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(401);
  });

  it("answers 401 with a named reason when no token is sent", async () => {
    const response = await call("/oauth/userinfo");
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("invalid_token");
  });
});

describe("revocation", () => {
  async function revoke(token: string) {
    return call("/oauth/revoke", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: basic("docs-access", SECRETS["docs-access"]),
      },
      body: new URLSearchParams({ token }).toString(),
    });
  }

  it("revokes the grant behind a refresh token", async () => {
    const body = (await (await exchange({ client: "docs-access" })).json()) as {
      refresh_token: string;
    };
    expect((await revoke(body.refresh_token)).status).toBe(200);
    expect(await grantRevoked()).toBe(true);
  });

  it("revokes the grant behind an access token", async () => {
    const body = (await (await exchange({ client: "docs-access" })).json()) as {
      access_token: string;
    };
    expect((await revoke(body.access_token)).status).toBe(200);
    expect(await grantRevoked()).toBe(true);
  });

  it("does not take an ID token for an access token", async () => {
    const body = (await (await exchange({ client: "docs-access" })).json()) as {
      id_token: string;
    };
    expect((await revoke(body.id_token)).status).toBe(200);
    expect(await grantRevoked()).toBe(false);
  });

  it("answers 200 for an unknown token, to leak nothing", async () => {
    expect((await revoke("not-a-token")).status).toBe(200);
  });
});

describe("the provider's own guards", () => {
  it("refuses to serve Pawl in production without a signing key", async () => {
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes")}`,
      undefined,
      { OIDC_KEY_A: undefined },
    );
    expect(response.status).toBe(503);
    expect(((await response.json()) as { code: string }).code).toBe(
      "signing_key_unavailable",
    );
  });

  it("sends a rate-limited sign-in back to the app that asked, so nobody is stranded on an error", async () => {
    const spent = {
      AUTHORIZE_RATE_LIMIT: { limit: async () => ({ success: false }) },
    } as unknown as Partial<Env>;
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes", { prompt: "none" })}`,
      undefined,
      spent,
    );
    expect(response.status).toBe(302);
    const back = location(response);
    expect(`${back.origin}${back.pathname}`).toBe(DES_CB);
    expect(back.searchParams.get("error")).toBe("temporarily_unavailable");
    expect(back.searchParams.get("state")).toBe("s-1");
  });

  it("answers 429 itself when the rate-limited request names no client it trusts", async () => {
    const response = await call(
      "/oauth/authorize?client_id=nobody&redirect_uri=https%3A%2F%2Fevil.test%2F",
      undefined,
      {
        AUTHORIZE_RATE_LIMIT: { limit: async () => ({ success: false }) },
      } as unknown as Partial<Env>,
    );
    expect(response.status).toBe(429);
  });

  it("answers 429 when the token rate limit is spent", async () => {
    const response = await call(
      "/oauth/token",
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "grant_type=authorization_code",
      },
      {
        TOKEN_RATE_LIMIT: { limit: async () => ({ success: false }) },
      } as unknown as Partial<Env>,
    );
    expect(response.status).toBe(429);
  });
});

async function sessionSids(client: string): Promise<string[]> {
  const rows = db.sqlite.prepare("SELECT id FROM sessions").all() as {
    id: string;
  }[];
  return Promise.all(rows.map((row) => sessionSid(row.id, client)));
}

describe("the sid in an ID token", () => {
  async function idClaims(client: ClientId) {
    const body = (await (await exchange({ client })).json()) as {
      id_token: string;
      access_token: string;
    };
    return {
      id: payloadOf(body.id_token),
      access: payloadOf(body.access_token),
    };
  }

  it("is in every ID token, a third-party client's too", async () => {
    for (const client of ["notes", "docs-access", "spa"] as const) {
      const { id } = await idClaims(client);
      expect(typeof id.sid, client).toBe("string");
      expect(await sessionSids(client), client).toContain(id.sid);
    }
  });

  it("is one value per session and client, never the session's own id", async () => {
    const notes = (await idClaims("notes")).id.sid;
    const docs = (await idClaims("docs-access")).id.sid;
    expect(notes).not.toBe(docs);
    const rows = db.sqlite.prepare("SELECT id FROM sessions").all() as {
      id: string;
    }[];
    expect(rows.map((row) => row.id)).not.toContain(notes);
    expect(rows.map((row) => row.id)).not.toContain(docs);
  });

  it("is the same in a first-party client's access token", async () => {
    const { id, access } = await idClaims("notes");
    expect(access.sid).toBe(id.sid);
  });

  it("is not added to a third-party client's access token", async () => {
    expect((await idClaims("docs-access")).access).not.toHaveProperty("sid");
  });
});

describe("when the person last signed in", () => {
  const START = Date.parse("2026-12-06T00:00:00.000Z");
  const SECOND = 1000;

  beforeEach(() => {
    vi.useFakeTimers({ now: START, toFake: ["Date"] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function at(ms: number): void {
    vi.setSystemTime(START + ms);
  }

  async function authorizeAt(
    cookie: string,
    ms: number,
    params: Record<string, string>,
    client: ClientId = "notes",
  ) {
    at(ms);
    return call(`/oauth/authorize?${authorizeQuery(client, params)}`, {
      headers: { cookie },
    });
  }

  async function idTokenOf(response: Response, client: ClientId = "notes") {
    const code = location(response).searchParams.get("code") ?? "";
    const body = (await (await exchange({ client, code })).json()) as {
      id_token: string;
      refresh_token?: string;
    };
    return body;
  }

  it("is auth_time in the ID token of a code, in whole seconds, as the session began", async () => {
    at(1500);
    const cookie = await cookieFor();
    const response = await authorizeAt(cookie, 30 * SECOND, {});
    at(45 * SECOND);
    const { id_token } = await idTokenOf(response);
    expect(payloadOf(id_token).auth_time).toBe(START / SECOND + 1);
    expect(payloadOf(id_token).iat).toBe(START / SECOND + 45);
  });

  it("is auth_time in a third-party client's ID token too", async () => {
    await consent("docs-access", "allow");
    const cookie = await cookieFor();
    const { id_token } = await idTokenOf(
      await authorizeAt(cookie, 5 * SECOND, {}, "docs-access"),
      "docs-access",
    );
    expect(payloadOf(id_token).auth_time).toBe(START / SECOND);
  });

  it("is the same auth_time in the ID token a refresh gives, through every rotation", async () => {
    await consent("docs-access", "allow");
    at(2500);
    const cookie = await cookieFor();
    const first = await idTokenOf(
      await authorizeAt(cookie, 3 * SECOND, {}, "docs-access"),
      "docs-access",
    );
    expect(payloadOf(first.id_token).auth_time).toBe(START / SECOND + 2);

    at(24 * 3600 * SECOND);
    const second = (await (
      await refreshResponse(first.refresh_token ?? "")
    ).json()) as { id_token: string; refresh_token: string };
    expect(payloadOf(second.id_token).auth_time).toBe(START / SECOND + 2);
    expect(payloadOf(second.id_token).iat).toBe(START / SECOND + 24 * 3600);

    at(48 * 3600 * SECOND);
    const third = (await (
      await refreshResponse(second.refresh_token)
    ).json()) as { id_token: string };
    expect(payloadOf(third.id_token).auth_time).toBe(START / SECOND + 2);
  });

  it("is not on an access token", async () => {
    const body = (await (await exchange({ client: "notes" })).json()) as {
      access_token: string;
    };
    expect(payloadOf(body.access_token)).not.toHaveProperty("auth_time");
  });

  describe("prompt=login", () => {
    it("answers login_required to the client, with iss and state, and no code", async () => {
      const cookie = await cookieFor();
      const response = await authorizeAt(cookie, SECOND, { prompt: "login" });
      expect(response.status).toBe(302);
      const target = location(response);
      expect(target.origin + target.pathname).toBe(DES_CB);
      expect(target.searchParams.get("error")).toBe("login_required");
      expect(target.searchParams.get("iss")).toBe(ISSUER);
      expect(target.searchParams.get("state")).toBe("s-1");
      expect(target.searchParams.has("code")).toBe(false);
    });

    it("is read as a word of the list, so another word beside it changes nothing", async () => {
      const cookie = await cookieFor();
      const response = await authorizeAt(cookie, SECOND, {
        prompt: "consent login",
      });
      expect(location(response).searchParams.get("error")).toBe(
        "login_required",
      );
    });

    it("answers a third-party client before it asks for consent", async () => {
      const cookie = await cookieFor();
      const response = await authorizeAt(
        cookie,
        SECOND,
        { prompt: "login" },
        "docs-access",
      );
      expect(response.status).toBe(302);
      expect(location(response).searchParams.get("error")).toBe(
        "login_required",
      );
    });

    it("still sends a signed-out person to sign in", async () => {
      const response = await call(
        `/oauth/authorize?${authorizeQuery("notes", { prompt: "login" })}`,
      );
      expect(location(response).origin).toBe(ISSUER);
      expect(location(response).searchParams.get("returnTo")).toContain(
        "/oauth/authorize",
      );
    });

    it.each([
      [{ prompt: "login" }, null],
      [{ prompt: "consent login" }, "consent"],
      [{ max_age: "0" }, null],
    ])(
      "replays %j without asking again, so the fresh sign-in gets a code",
      async (extra, prompt) => {
        const response = await call(
          `/oauth/authorize?${authorizeQuery("notes", extra)}`,
        );
        const replay = new URL(
          location(response).searchParams.get("returnTo") ?? "",
        );
        expect(replay.origin).toBe(ISSUER);
        expect(replay.searchParams.get("prompt")).toBe(prompt);
        expect(replay.searchParams.has("max_age")).toBe(false);
        expect(replay.searchParams.get("state")).toBe("s-1");
        const cookie = await cookieFor();
        const signedIn = await call(replay.pathname + replay.search, {
          headers: { cookie },
        });
        expect(location(signedIn).searchParams.has("code")).toBe(true);
      },
    );
  });

  describe("max_age", () => {
    it("lets a session within it through, up to the very second it runs out", async () => {
      const cookie = await cookieFor();
      const within = await authorizeAt(cookie, 30 * SECOND, { max_age: "30" });
      expect(location(within).searchParams.get("code")).toBeTruthy();
      const generous = await authorizeAt(cookie, 30 * SECOND, {
        max_age: "3600",
      });
      expect(location(generous).searchParams.get("code")).toBeTruthy();
    });

    it("answers login_required, with iss and state, once the session is older", async () => {
      const cookie = await cookieFor();
      const response = await authorizeAt(cookie, 30 * SECOND + 1, {
        max_age: "30",
      });
      const target = location(response);
      expect(target.origin + target.pathname).toBe(DES_CB);
      expect(target.searchParams.get("error")).toBe("login_required");
      expect(target.searchParams.get("iss")).toBe(ISSUER);
      expect(target.searchParams.get("state")).toBe("s-1");
      expect(target.searchParams.has("code")).toBe(false);
    });

    it("means a fresh sign-in for max_age=0", async () => {
      const cookie = await cookieFor();
      const response = await authorizeAt(cookie, 1, { max_age: "0" });
      expect(location(response).searchParams.get("error")).toBe(
        "login_required",
      );
    });

    it("counts from when the session began, not from its last use", async () => {
      const cookie = await cookieFor();
      const used = await authorizeAt(cookie, 20 * SECOND, { max_age: "60" });
      expect(location(used).searchParams.get("code")).toBeTruthy();
      const later = await authorizeAt(cookie, 70 * SECOND, { max_age: "60" });
      expect(location(later).searchParams.get("error")).toBe("login_required");
    });

    it.each(["-1", "abc", "1.5", "", "10s", "1e3", " 5", "+5"])(
      "refuses %j as invalid_request, with iss and state, signed in or not",
      async (value) => {
        const cookie = await cookieFor();
        const signedIn = await authorizeAt(cookie, SECOND, { max_age: value });
        const signedOut = await call(
          `/oauth/authorize?${authorizeQuery("notes", { max_age: value })}`,
        );
        for (const response of [signedIn, signedOut]) {
          expect(response.status).toBe(302);
          const target = location(response);
          expect(target.origin + target.pathname).toBe(DES_CB);
          expect(target.searchParams.get("error")).toBe("invalid_request");
          expect(target.searchParams.get("iss")).toBe(ISSUER);
          expect(target.searchParams.get("state")).toBe("s-1");
          expect(target.searchParams.has("code")).toBe(false);
        }
      },
    );
  });

  describe("prompt=none beside another prompt", () => {
    it.each([
      "none login",
      "login none",
      "none consent",
      "none select_account",
    ])("is invalid_request for %j, with iss and state", async (prompt) => {
      const cookie = await cookieFor();
      const signedIn = await authorizeAt(cookie, SECOND, { prompt });
      const signedOut = await call(
        `/oauth/authorize?${authorizeQuery("notes", { prompt })}`,
      );
      for (const response of [signedIn, signedOut]) {
        const target = location(response);
        expect(target.origin + target.pathname).toBe(DES_CB);
        expect(target.searchParams.get("error")).toBe("invalid_request");
        expect(target.searchParams.get("iss")).toBe(ISSUER);
        expect(target.searchParams.get("state")).toBe("s-1");
      }
    });

    it("leaves prompt=none alone, and a prompt it does not know", async () => {
      const cookie = await cookieFor();
      const alone = await authorizeAt(cookie, SECOND, { prompt: "none" });
      expect(location(alone).searchParams.get("code")).toBeTruthy();
      const other = await authorizeAt(cookie, SECOND, {
        prompt: "select_account",
      });
      expect(location(other).searchParams.get("code")).toBeTruthy();
    });
  });
});

describe("the clients a session signed in to", () => {
  function recorded() {
    return db.sqlite
      .prepare(
        "SELECT session_id, client_id FROM session_clients ORDER BY client_id",
      )
      .all();
  }

  function codeSession(): string {
    return (
      db.sqlite.prepare("SELECT session_id FROM oauth_codes").get() as {
        session_id: string;
      }
    ).session_id;
  }

  it("are recorded when a code is exchanged, not when it is only issued", async () => {
    const code = await codeFor("notes");
    expect(recorded()).toEqual([]);
    await exchange({ client: "notes", code });
    expect(recorded()).toEqual([
      { session_id: codeSession(), client_id: "notes" },
    ]);
  });

  it("are not recorded for a code that failed to exchange", async () => {
    const code = await codeFor("notes");
    await exchange({
      client: "notes",
      code,
      verifier: "wrong-verifier-wrong-verifier-wrong-verifier",
    });
    expect(recorded()).toEqual([]);
  });

  it("are not recorded, and no tokens are given, for a code whose session ended before the exchange", async () => {
    const cookie = await cookieFor();
    const code = location(
      await call(`/oauth/authorize?${authorizeQuery("notes")}`, {
        headers: { cookie },
      }),
    ).searchParams.get("code");
    await postLogout(cookie);
    const response = await exchange({ client: "notes", code: code ?? "" });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: string }).error).toBe(
      "invalid_grant",
    );
    expect(recorded()).toEqual([]);
  });

  it("are recorded for a code whose session only ran out of idle time inside its minute", async () => {
    const cookie = await cookieFor();
    const code = location(
      await call(`/oauth/authorize?${authorizeQuery("notes")}`, {
        headers: { cookie },
      }),
    ).searchParams.get("code");
    db.sqlite
      .prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'")
      .run();
    const response = await exchange({ client: "notes", code: code ?? "" });
    expect(response.status).toBe(200);
    expect(recorded()).toHaveLength(1);
  });

  it("are not recorded, and no tokens are given, for a code whose session reached its absolute end", async () => {
    const cookie = await cookieFor();
    const code = location(
      await call(`/oauth/authorize?${authorizeQuery("notes")}`, {
        headers: { cookie },
      }),
    ).searchParams.get("code");
    db.sqlite
      .prepare("UPDATE sessions SET ends_at = '2000-01-01T00:00:00.000Z'")
      .run();
    expect((await exchange({ client: "notes", code: code ?? "" })).status).toBe(
      400,
    );
    expect(recorded()).toEqual([]);
  });

  it("keep one row per client however often it signs in, and stay after a refresh", async () => {
    const cookie = await cookieFor();
    await consent("docs-access", "allow");
    for (let round = 0; round < 2; round += 1) {
      const code = location(
        await call(`/oauth/authorize?${authorizeQuery("docs-access")}`, {
          headers: { cookie },
        }),
      ).searchParams.get("code");
      const body = (await (
        await exchange({ client: "docs-access", code: code ?? "" })
      ).json()) as { refresh_token: string };
      expect((await refreshResponse(body.refresh_token)).status).toBe(200);
    }
    expect(recorded()).toHaveLength(1);
  });
});

describe("what an access token says about the person", () => {
  async function accessClaims(client: ClientId, userId = "user-1") {
    const code = await codeFor(client, userId);
    const body = (await (await exchange({ client, code })).json()) as {
      access_token: string;
    };
    return payloadOf(body.access_token);
  }

  it("tells a first-party client who the person is and what they may do", async () => {
    expect(await accessClaims("notes")).toMatchObject({
      sub: "user-1",
      role: "USER",
      preferred_username: "owner",
      email: "owner@product.test",
      email_verified: true,
    });
  });

  it("tells a first-party client when the person is an admin", async () => {
    db.sqlite
      .prepare("UPDATE users SET role = 'ADMIN' WHERE id = ?")
      .run("user-1");
    expect((await accessClaims("notes")).role).toBe("ADMIN");
  });

  it("tells a third-party client nothing beyond its pairwise subject", async () => {
    const claims = await accessClaims("docs-access");
    expect(claims).not.toHaveProperty("role");
    expect(claims).not.toHaveProperty("email");
    expect(claims).not.toHaveProperty("preferred_username");
    expect(claims).not.toHaveProperty("sid");
  });

  it("names the Pawl session a first-party token was made in, as that client alone sees it", async () => {
    const { sid } = await accessClaims("notes");
    expect(typeof sid).toBe("string");
    expect(
      db.sqlite.prepare("SELECT 1 FROM sessions WHERE id = ?").get(String(sid)),
    ).toBeUndefined();
    expect(await sessionSids("notes")).toContain(sid);
  });

  it("never puts an unverified address in a first-party access token", async () => {
    const claims = await accessClaims("notes", "user-2");
    expect(claims.sub).toBe("user-2");
    expect(claims).not.toHaveProperty("email");
    expect(claims).not.toHaveProperty("email_verified");
  });
});

describe("signing out through Pawl", () => {
  const HOOK = "https://team.cloudflareaccess.com/logout/back";

  function tokenOf(cookie: string): string {
    return cookie.slice(`${SESSION_COOKIE}=`.length);
  }

  async function alive(cookie: string): Promise<boolean> {
    return (await getSession(env, tokenOf(cookie))) !== null;
  }

  function logoutGet(cookie: string | null, query: Record<string, string>) {
    return call(
      `/oauth/logout?${new URLSearchParams(query)}`,
      cookie ? { headers: { cookie } } : undefined,
    );
  }

  async function idTokenFor(client: ClientId, cookie: string): Promise<string> {
    if (client === "docs-access") await consent(client, "allow");
    const response = await call(`/oauth/authorize?${authorizeQuery(client)}`, {
      headers: { cookie },
    });
    const code = location(response).searchParams.get("code") ?? "";
    const body = (await (await exchange({ client, code })).json()) as {
      id_token: string;
    };
    return body.id_token;
  }

  async function sidOf(cookie: string, client: string): Promise<string> {
    const row = db.sqlite
      .prepare("SELECT id FROM sessions WHERE id = ?")
      .get(await hashToken(tokenOf(cookie))) as { id: string };
    return sessionSid(row.id, client);
  }

  async function mintedHint(
    cookie: string,
    claims: Record<string, unknown>,
    typ?: string,
    key?: SigningKey,
  ): Promise<string> {
    const iat = Math.floor(Date.now() / 1000) - 7 * 24 * 3600;
    return signJwt(
      key ?? (await loadSigningKey(env)),
      {
        iss: ISSUER,
        aud: "notes",
        sub: "user-1",
        sid: await sidOf(cookie, "notes"),
        iat,
        exp: iat + 600,
        ...claims,
      },
      typ,
    );
  }

  async function strangerKey(): Promise<SigningKey> {
    const pair = (await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
    return importSigningKey(
      btoa(String.fromCharCode(...new Uint8Array(pkcs8 as ArrayBuffer))),
    );
  }

  async function expectAsksFirst(response: Response, cookie: string) {
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(await alive(cookie)).toBe(true);
    const body = await response.text();
    const form = /<form[^>]*>/.exec(body)?.[0] ?? "";
    expect(form).toContain('method="post"');
    expect(form).toContain('action="/oauth/logout"');
    return body;
  }

  describe("by POST", () => {
    it.each([
      ["another site", "https://des.product.test"],
      ["a sibling host", "https://evil.product.test"],
      ["no Origin at all", null],
      ["an opaque Origin", "null"],
    ])(
      "from %s is sent on as the GET, ending nothing and clearing nothing",
      async (_label, origin) => {
        const cookie = await cookieFor();
        const response = await postLogout(
          cookie,
          { client_id: "notes", post_logout_redirect_uri: DES_BYE },
          origin,
        );
        expect(response.status).toBe(303);
        const target = location(response);
        expect(target.origin + target.pathname).toBe(`${ISSUER}/oauth/logout`);
        expect(target.searchParams.get("client_id")).toBe("notes");
        expect(target.searchParams.get("post_logout_redirect_uri")).toBe(
          DES_BYE,
        );
        expect(response.headers.get("set-cookie")).toBeNull();
        expect(await alive(cookie)).toBe(true);
      },
    );

    it("carries only the logout fields across, and the GET then asks first", async () => {
      const cookie = await cookieFor();
      const response = await postLogout(
        cookie,
        {
          client_id: "notes",
          post_logout_redirect_uri: "https://evil.test/#x",
          state: "a&b=c",
          prompt: "none",
          padding: "x".repeat(4096),
        },
        "https://des.product.test",
      );
      const target = location(response);
      expect(target.origin + target.pathname).toBe(`${ISSUER}/oauth/logout`);
      expect([...target.searchParams.keys()].sort()).toEqual([
        "client_id",
        "post_logout_redirect_uri",
        "state",
      ]);
      expect(target.searchParams.get("state")).toBe("a&b=c");
      const followed = await call(target.pathname + target.search, {
        headers: { cookie },
      });
      expect(await expectAsksFirst(followed, cookie)).not.toContain(
        "evil.test",
      );
    });

    it("is accepted from Pawl's own origin", async () => {
      const cookie = await cookieFor();
      const response = await postLogout(cookie, { client_id: "notes" });
      expect(response.status).toBe(303);
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
      expect(await alive(cookie)).toBe(false);
    });

    it("ends this browser's Pawl session and returns to the address the client registered", async () => {
      const cookie = await cookieFor();
      const response = await postLogout(cookie, {
        client_id: "notes",
        post_logout_redirect_uri: DES_BYE,
      });
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe(DES_BYE);
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
      expect(await getSession(env, tokenOf(cookie))).toBeNull();
    });

    it("hands the state back on the return address", async () => {
      const response = await postLogout(await cookieFor(), {
        client_id: "notes",
        post_logout_redirect_uri: DES_BYE,
        state: "a b&c=d",
      });
      const target = location(response);
      expect(`${target.origin}${target.pathname}`).toBe(DES_BYE);
      expect(target.searchParams.get("state")).toBe("a b&c=d");
    });

    it("returns to Pawl, still signing out, rather than to an address the client never registered", async () => {
      for (const uri of [
        "https://evil.test/",
        "https://des.product.test.evil.test/",
        "https://des.product.test@evil.test/",
        "https://des.product.test/other",
        "https://des.product.test",
        "https://des.product.test/?x=1",
        "http://des.product.test/",
        DES_CB,
        ACCESS_BYE,
        "not a url",
        "",
      ]) {
        const cookie = await cookieFor();
        const response = await postLogout(cookie, {
          client_id: "notes",
          post_logout_redirect_uri: uri,
        });
        expect(response.status, uri).toBe(303);
        expect(response.headers.get("location"), uri).toBe(`${ISSUER}/`);
        expect(await alive(cookie), uri).toBe(false);
      }
    });

    it("returns to Pawl when the client is unknown or none is named", async () => {
      for (const form of [
        { client_id: "nobody", post_logout_redirect_uri: DES_BYE } as Record<
          string,
          string
        >,
        { post_logout_redirect_uri: DES_BYE },
      ]) {
        const response = await postLogout(await cookieFor(), form);
        expect(response.headers.get("location")).toBe(`${ISSUER}/`);
      }
    });

    it("finds the client in a valid id_token_hint when client_id is left out", async () => {
      const cookie = await cookieFor();
      const hint = await idTokenFor("notes", cookie);
      const response = await postLogout(cookie, {
        id_token_hint: hint,
        post_logout_redirect_uri: DES_BYE,
      });
      expect(response.headers.get("location")).toBe(DES_BYE);
    });

    it("leaves the person's other browsers signed in", async () => {
      const here = await cookieFor();
      const elsewhere = await cookieFor();
      await postLogout(here, { client_id: "notes" });
      expect(await alive(elsewhere)).toBe(true);
    });

    it("signs out and goes home for someone with no session, clearing the stale cookie", async () => {
      const response = await postLogout(`${SESSION_COOKIE}=stale`, {
        client_id: "notes",
      });
      expect(response.status).toBe(303);
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    });
  });

  describe("by GET", () => {
    it("ends the session and answers 302 with no page, for a valid id_token_hint and a registered address", async () => {
      const cookie = await cookieFor();
      const hint = await idTokenFor("notes", cookie);
      const response = await logoutGet(cookie, {
        id_token_hint: hint,
        post_logout_redirect_uri: DES_BYE,
      });
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(DES_BYE);
      expect(await response.text()).toBe("");
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
      expect(await getSession(env, tokenOf(cookie))).toBeNull();
    });

    it("hands the state back", async () => {
      const cookie = await cookieFor();
      const response = await logoutGet(cookie, {
        id_token_hint: await idTokenFor("notes", cookie),
        post_logout_redirect_uri: DES_BYE,
        state: "xyz",
      });
      expect(location(response).searchParams.get("state")).toBe("xyz");
    });

    it("never redirects to an address the client did not register, and shows the signed-out page", async () => {
      for (const uri of [
        "https://evil.test/",
        "https://des.product.test/other",
        ACCESS_BYE,
      ]) {
        const cookie = await cookieFor();
        const response = await logoutGet(cookie, {
          id_token_hint: await idTokenFor("notes", cookie),
          post_logout_redirect_uri: uri,
        });
        expect(response.status, uri).toBe(200);
        expect(response.headers.get("location"), uri).toBeNull();
        expect(response.headers.get("content-type"), uri).toContain(
          "text/html",
        );
        expect(await response.text(), uri).toContain("signed out");
        expect(await alive(cookie), uri).toBe(false);
      }
    });

    it("accepts an expired hint when it was made in this very session", async () => {
      const cookie = await cookieFor();
      const response = await logoutGet(cookie, {
        id_token_hint: await mintedHint(cookie, {}),
        post_logout_redirect_uri: DES_BYE,
      });
      expect(response.status).toBe(302);
      expect(await alive(cookie)).toBe(false);
    });

    it("asks first, and signs nobody out, when the hint was made in another session", async () => {
      const older = await cookieFor();
      const current = await cookieFor();
      const response = await logoutGet(current, {
        id_token_hint: await idTokenFor("notes", older),
        client_id: "notes",
        post_logout_redirect_uri: DES_BYE,
      });
      await expectAsksFirst(response, current);
      expect(await alive(older)).toBe(true);
    });

    it("asks first when the hint is not a valid ID token from Pawl", async () => {
      const cookie = await cookieFor();
      const good = await idTokenFor("notes", cookie);
      const [head = "", body = "", signature = ""] = good.split(".");
      const forged = JSON.parse(
        new TextDecoder().decode(decodeBase64Url(body)),
      ) as Record<string, unknown>;
      forged.sub = "user-2";
      const tampered = `${head}.${btoa(JSON.stringify(forged))
        .replaceAll("+", "-")
        .replaceAll("/", "_")
        .replaceAll("=", "")}.${signature}`;
      const hints = [
        "garbage",
        "a.b.c",
        tampered,
        await mintedHint(cookie, {}, "at+jwt"),
        await mintedHint(cookie, {}, "logout+jwt"),
        await mintedHint(cookie, { iss: "https://evil.test" }),
        await mintedHint(cookie, { aud: "nobody" }),
        await mintedHint(cookie, { sid: "not-this-session" }),
        await mintedHint(cookie, { sid: undefined }),
        await mintedHint(cookie, {}, undefined, await strangerKey()),
        good.slice(0, -4),
      ];
      for (const hint of hints) {
        const response = await logoutGet(cookie, {
          id_token_hint: hint,
          client_id: "notes",
          post_logout_redirect_uri: DES_BYE,
        });
        await expectAsksFirst(response, cookie);
      }
    });

    it("asks first when client_id disagrees with the hint", async () => {
      const cookie = await cookieFor();
      const response = await logoutGet(cookie, {
        id_token_hint: await idTokenFor("notes", cookie),
        client_id: "docs-access",
        post_logout_redirect_uri: ACCESS_BYE,
      });
      await expectAsksFirst(response, cookie);
    });

    it("asks first, and signs nobody out, on a bare GET", async () => {
      const cookie = await cookieFor();
      const body = await expectAsksFirst(
        await logoutGet(cookie, {
          client_id: "notes",
          post_logout_redirect_uri: DES_BYE,
          state: "s-9",
        }),
        cookie,
      );
      expect(body).toContain('name="client_id"');
      expect(body).toContain('value="notes"');
      expect(body).toContain(`value="${DES_BYE}"`);
      expect(body).toContain('value="s-9"');
      expect(await alive(cookie)).toBe(true);
    });

    it("asks first with no script, and cannot be made to run one by what the request carries", async () => {
      const cookie = await cookieFor();
      const attack = '"><script>alert(1)</script>';
      const response = await logoutGet(cookie, {
        client_id: "notes",
        post_logout_redirect_uri: DES_BYE,
        state: attack,
      });
      const body = await expectAsksFirst(response, cookie);
      expect(body).not.toContain("<script");
      expect(body).toContain("&quot;&gt;&lt;script&gt;alert(1)");
      expect(response.headers.get("content-security-policy")).toContain(
        "default-src 'none'",
      );
    });

    it("carries nothing from an address or client that is not registered, and lets its form reach Pawl alone", async () => {
      const cookie = await cookieFor();
      const response = await logoutGet(cookie, {
        state: "keep-me-out",
        post_logout_redirect_uri: "https://evil.test/",
        client_id: "nobody",
      });
      const body = await expectAsksFirst(response, cookie);
      expect(body).not.toContain("evil.test");
      expect(body).not.toContain("keep-me-out");
      expect(body).not.toContain("nobody");
      const policy = response.headers.get("content-security-policy") ?? "";
      expect(policy).toContain("form-action 'self';");
      expect(policy).not.toContain("evil.test");
    });

    it("lets the form on the asking page follow the registered address the client named", async () => {
      const cookie = await cookieFor();
      const response = await logoutGet(cookie, {
        client_id: "notes",
        post_logout_redirect_uri: DES_BYE,
      });
      expect(response.headers.get("content-security-policy")).toContain(
        "form-action 'self' https:",
      );
    });

    it("is never cached", async () => {
      const cookie = await cookieFor();
      const hint = await idTokenFor("notes", cookie);
      for (const response of [
        await logoutGet(await cookieFor(), {}),
        await logoutGet(cookie, {
          id_token_hint: hint,
          post_logout_redirect_uri: DES_BYE,
        }),
        await logoutGet(null, {}),
      ]) {
        expect(response.headers.get("cache-control")).toContain("no-store");
      }
    });

    it("has nothing to end for someone with no session, and says so, or returns to a registered address", async () => {
      const page = await logoutGet(null, {});
      expect(page.status).toBe(200);
      expect(await page.text()).toContain("signed out");
      const back = await logoutGet(null, {
        client_id: "notes",
        post_logout_redirect_uri: DES_BYE,
      });
      expect(back.status).toBe(302);
      expect(back.headers.get("location")).toBe(DES_BYE);
      const refused = await logoutGet(null, {
        client_id: "notes",
        post_logout_redirect_uri: "https://evil.test/",
      });
      expect(refused.status).toBe(200);
      expect(refused.headers.get("location")).toBeNull();
    });

    it("is named in discovery, with the other things a client may rely on", async () => {
      const config = (await (
        await call("/.well-known/openid-configuration")
      ).json()) as Record<string, unknown>;
      expect(config.end_session_endpoint).toBe(`${ISSUER}/oauth/logout`);
      expect(config.response_modes_supported).toEqual(["query"]);
      expect(config.request_uri_parameter_supported).toBe(false);
    });
  });

  describe("telling the clients", () => {
    let calls: Array<{ url: string; body: string }>;

    beforeEach(() => {
      calls = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: unknown, init?: RequestInit) => {
          calls.push({ url: String(input), body: String(init?.body) });
          return new Response(null, { status: 200 });
        }),
      );
      db.sqlite
        .prepare(
          "UPDATE oauth_clients SET backchannel_logout_uri = ? WHERE id = 'docs-access'",
        )
        .run(HOOK);
    });

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    async function sentClaims() {
      await Promise.allSettled(pending);
      return calls.map((call) =>
        payloadOf(new URLSearchParams(call.body).get("logout_token") ?? ""),
      );
    }

    it("sends the client the sid and sub its ID token carried, after a POST", async () => {
      const cookie = await cookieFor();
      const id = payloadOf(await idTokenFor("docs-access", cookie));
      const response = await postLogout(cookie, { client_id: "docs-access" });
      expect(response.status).toBe(303);
      const [claims] = await sentClaims();
      expect(calls.map((call) => call.url)).toEqual([HOOK]);
      expect(claims).toMatchObject({
        aud: "docs-access",
        sid: id.sid,
        sub: id.sub,
        iss: ISSUER,
      });
    });

    it("sends it after a GET with a valid hint, and not while it only asks", async () => {
      const cookie = await cookieFor();
      const hint = await idTokenFor("notes", cookie);
      await idTokenFor("docs-access", cookie);
      await logoutGet(cookie, { client_id: "docs-access" });
      expect(await sentClaims()).toEqual([]);

      await logoutGet(cookie, { id_token_hint: hint });
      expect(await sentClaims()).toHaveLength(1);
    });

    it("asks first for a session that only ran out of idle time, then ends it on the POST and tells the client", async () => {
      const cookie = await cookieFor();
      const id = payloadOf(await idTokenFor("docs-access", cookie));
      db.sqlite
        .prepare(
          "UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z' WHERE id = ?",
        )
        .run(await hashToken(tokenOf(cookie)));
      const asked = await logoutGet(cookie, { client_id: "docs-access" });
      expect(asked.status).toBe(200);
      expect(await asked.text()).toContain('action="/oauth/logout"');
      expect(await sentClaims()).toEqual([]);
      expect(
        db.sqlite
          .prepare("SELECT revoked_at FROM sessions WHERE id = ?")
          .get(await hashToken(tokenOf(cookie))),
      ).toEqual({ revoked_at: null });

      await postLogout(cookie, { client_id: "docs-access" });
      const [claims] = await sentClaims();
      expect(claims).toMatchObject({ sid: id.sid, sub: id.sub });
      expect(
        db.sqlite
          .prepare("SELECT revoked_at FROM sessions WHERE id = ?")
          .get(await hashToken(tokenOf(cookie))),
      ).toEqual({ revoked_at: expect.any(String) as string });
    });

    it("signs out at once on a valid hint though the session only ran out of idle time", async () => {
      const cookie = await cookieFor();
      const hint = await idTokenFor("docs-access", cookie);
      db.sqlite
        .prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'")
        .run();
      const response = await logoutGet(cookie, {
        id_token_hint: hint,
        client_id: "docs-access",
        post_logout_redirect_uri: ACCESS_BYE,
      });
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toBe(ACCESS_BYE);
      expect(await sentClaims()).toHaveLength(1);
    });

    it("sends nothing to a client the ended session never signed in to", async () => {
      await consent("docs-access", "allow");
      const cookie = await cookieFor();
      await postLogout(cookie, { client_id: "docs-access" });
      expect(await sentClaims()).toEqual([]);
    });

    it("sends nothing when there was no session to end", async () => {
      await consent("docs-access", "allow");
      await postLogout(`${SESSION_COOKIE}=stale`, { client_id: "docs-access" });
      expect(await sentClaims()).toEqual([]);
    });
  });
});
