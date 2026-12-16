import { FIT_SCRIPT_HASH } from "@pawl/ui/fit-script";
import {
  CONSENT_SCRIPT_HASH,
  COPY_SCRIPT_HASH,
  RELEASE_SCRIPT_HASH,
} from "@pawl/ui/pages";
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
import { expectScriptsHashed } from "../lib/hashed-scripts.testkit";
import {
  migratedDb,
  seedClient,
  seedUser,
  type TestDb,
} from "../oidc/db.testkit";
import { sessionSid } from "../oidc/claims";
import { findGrant, revokeGrantFor } from "../oidc/grants";
import { importSigningKey, signJwt, type SigningKey } from "../oidc/jose";
import { loadSigningKey } from "../oidc/keys";
import { mintAccessToken } from "../oidc/tokens";
import { createSession, getSession, reauthenticate } from "../lib/session";
import { registerOidcRoutes } from "./oidc";
import type { AppEnv } from "./shared";

const ISSUER = "https://pawl.product.test";
const DES_CB = "https://des.product.test/callback";
const ACCESS_CB = "https://team.cloudflareaccess.com/cdn-cgi/access/callback";
const SPA_CB = "https://spa.product.test/cb";
const SUITE_CB = "https://suite.product.test/cb";
const DES_BYE = "https://des.product.test/";
const ACCESS_BYE = "https://team.cloudflareaccess.com/goodbye";
const VERIFIER = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk";
const SECRETS = {
  notes: "notes-secret",
  "docs-access": "access-secret",
  suite: "suite-secret",
};

type ClientId = "notes" | "docs-access" | "spa" | "suite";
type Params = Record<string, string | undefined>;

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
    IP_HASH_SECRET: "marker-secret",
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
  suite: SUITE_CB,
};

function authorizeQuery(client: ClientId, params: Params = {}): string {
  const query = new URLSearchParams({
    client_id: client,
    redirect_uri: callbacks[client],
    response_type: "code",
    scope: "openid email profile",
    state: "s-1",
    nonce: "n-1",
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  for (const [name, value] of Object.entries(params)) {
    if (value === undefined) query.delete(name);
    else query.set(name, value);
  }
  return query.toString();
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
  params: Params = {},
  userId = "user-1",
  override?: Partial<Env>,
) {
  return call(
    `/oauth/authorize?${authorizeQuery(client, params)}`,
    { headers: { cookie: await cookieFor(userId) } },
    override,
  );
}

const FORM = "application/x-www-form-urlencoded";

function postAuthorize(
  body: string,
  options: {
    cookie?: string;
    contentType?: string;
    query?: string;
    override?: Partial<Env>;
  } = {},
) {
  return call(
    `/oauth/authorize${options.query ?? ""}`,
    {
      method: "POST",
      headers: {
        "content-type": options.contentType ?? FORM,
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      body,
    },
    options.override,
  );
}

function authorizeBy(way: "GET" | "POST", query: string, cookie?: string) {
  return way === "GET"
    ? call(
        `/oauth/authorize?${query}`,
        cookie ? { headers: { cookie } } : undefined,
      )
    : postAuthorize(query, { cookie });
}

function codeCount(): number {
  return (
    db.sqlite.prepare("SELECT COUNT(*) AS n FROM oauth_codes").get() as {
      n: number;
    }
  ).n;
}

function location(response: Response): URL {
  return new URL(response.headers.get("location") ?? "about:blank");
}

async function codeFor(
  client: ClientId,
  userId = "user-1",
  params: Params = {},
): Promise<string> {
  if (client === "docs-access" || client === "suite") {
    await consent(client, "allow", userId, params);
  }
  const response = await signedInAuthorize(client, params, userId);
  const code = location(response).searchParams.get("code");
  if (!code) throw new Error(`no code: ${response.status}`);
  return code;
}

async function consent(
  client: ClientId,
  decision: "allow" | "deny" | "switch",
  userId = "user-1",
  params: Params = {},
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
  verifier?: string | null;
  redirectUri?: string;
  secret?: string | null;
  origin?: string;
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
  });
  if (options.verifier !== null) {
    form.set("code_verifier", options.verifier ?? VERIFIER);
  }
  const headers: Record<string, string> = {
    "content-type": "application/x-www-form-urlencoded",
  };
  if (secret) headers.authorization = basic(client, secret);
  else form.set("client_id", client);
  if (options.origin !== undefined) headers.origin = options.origin;
  return call("/oauth/token", {
    method: "POST",
    headers,
    body: form.toString(),
  });
}

async function refreshResponse(
  token: string,
  client: ClientId = "docs-access",
  scope?: string,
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
      ...(scope === undefined ? {} : { scope }),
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

function plain(escaped: string): string {
  return escaped
    .replaceAll("&amp;", "&")
    .replaceAll("&quot;", '"')
    .replaceAll("&#x27;", "'");
}

function refreshOf(body: string): string | null {
  const found = /<meta http-equiv="refresh" content="1;url=([^"]*)"/u.exec(
    body,
  )?.[1];
  return found === undefined ? null : plain(found);
}

async function expectReleased(response: Response, to: string | null) {
  expect(response.status).toBe(200);
  expect(response.headers.get("location")).toBeNull();
  expect(response.headers.get("content-type")).toContain("text/html");
  const body = await response.text();
  expect(body).toContain('data-page="released"');
  expect(body).toContain("Signed out.");
  expect(refreshOf(body)).toBe(to);
  expect(
    (response.headers.get("content-security-policy") ?? "").includes(
      RELEASE_SCRIPT_HASH,
    ),
  ).toBe(to !== null);
  expect(body.includes("Sign in again")).toBe(to === null);
  await expectScriptsHashed(response, body);
  return body;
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
      request_parameter_supported: false,
      request_uri_parameter_supported: false,
      grant_types_supported: ["authorization_code", "refresh_token"],
      subject_types_supported: ["public", "pairwise"],
      id_token_signing_alg_values_supported: ["RS256", "ES256"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: ["openid", "email", "profile"],
      claims_supported: [
        "sub",
        "email",
        "email_verified",
        "preferred_username",
        "auth_time",
        "sid",
        "iss",
        "aud",
        "exp",
        "iat",
        "nonce",
      ],
      token_endpoint_auth_methods_supported: [
        "client_secret_basic",
        "client_secret_post",
        "none",
      ],
    });
  });

  it("lists RS256 and ES256 for ID tokens", async () => {
    const config = (await (
      await call("/.well-known/openid-configuration")
    ).json()) as Record<string, unknown>;
    expect(config.id_token_signing_alg_values_supported).toEqual([
      "RS256",
      "ES256",
    ]);
    expect(config.code_challenge_methods_supported).toEqual(["S256"]);
  });

  it("names every claim an ID token carries", async () => {
    const { claims_supported: named } = (await (
      await call("/.well-known/openid-configuration")
    ).json()) as { claims_supported: string[] };
    const body = (await (await exchange({ client: "docs-access" })).json()) as {
      id_token: string;
    };
    const carried = Object.keys(payloadOf(body.id_token));
    expect(carried).toEqual(
      expect.arrayContaining(["iss", "aud", "exp", "iat", "nonce", "sid"]),
    );
    expect(carried).toEqual(expect.arrayContaining(["auth_time", "sub"]));
    for (const claim of carried) expect(named, claim).toContain(claim);
  });

  it("does not take a request object or a request uri", async () => {
    const config = (await (
      await call("/.well-known/openid-configuration")
    ).json()) as Record<string, unknown>;
    expect(config.request_parameter_supported).toBe(false);
    expect(config.request_uri_parameter_supported).toBe(false);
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

  it("logs only the name of the failure when no key exists, never its message", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await call("/oauth/jwks.json", undefined, {
      ENVIRONMENT: "development",
      OIDC_KEY_A: undefined,
    });
    const lines = logged.mock.calls.filter(([tag]) => tag === "[jwks]");
    logged.mockRestore();
    expect(lines).toEqual([["[jwks]", "Error"]]);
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
    expect(response.headers.get("content-security-policy")).toContain(
      "font-src 'self'",
    );
    expect(response.headers.get("content-security-policy")).toContain(
      COPY_SCRIPT_HASH,
    );
    await expectScriptsHashed(response, await response.text());
  });

  it("shows the client_id and the address it asked for on the bad-request page, never the registered address", async () => {
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes", { redirect_uri: "https://evil.test/cb?a=1&b=2" })}`,
    );
    const body = await response.text();
    expect(body).toContain('data-page="bad"');
    expect(body).toContain(">notes<");
    expect(body).toContain("https://evil.test/cb?a=1&amp;b=2");
    expect(body).not.toContain(DES_CB);
    expect(body).toContain(
      'data-copy="client_id: notes\nasked to return to: https://evil.test/cb?a=1&amp;b=2"',
    );
  });

  it("escapes what the bad-request page repeats from the query", async () => {
    const attack = '"><script>alert(1)</script>';
    const response = await call(
      `/oauth/authorize?${authorizeQuery("notes", { client_id: attack, redirect_uri: attack })}`,
    );
    const body = await response.text();
    expect(body).not.toContain("<script>alert(1)");
    expect(body).toContain("&quot;&gt;&lt;script&gt;alert(1)");
    await expectScriptsHashed(response, body);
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

describe("/oauth/authorize by POST", () => {
  it("hands a signed-in person's first-party client a code, as GET does, and the code works", async () => {
    const cookie = await cookieFor();
    const got = await call(`/oauth/authorize?${authorizeQuery("notes")}`, {
      headers: { cookie },
    });
    const posted = await postAuthorize(authorizeQuery("notes"), { cookie });
    expect(posted.status).toBe(got.status);
    const target = location(posted);
    expect(target.origin + target.pathname).toBe(DES_CB);
    expect(target.searchParams.get("state")).toBe("s-1");
    expect(target.searchParams.get("iss")).toBe(ISSUER);
    const code = target.searchParams.get("code") ?? "";
    expect(code).toBeTruthy();
    expect((await exchange({ code })).status).toBe(200);
  });

  it("gives every other answer the very redirect GET gives", async () => {
    const cookie = await cookieFor();
    const cases: [string, ClientId, Record<string, string>, boolean][] = [
      ["a signed-out person", "notes", {}, false],
      ["prompt=none, signed out", "notes", { prompt: "none" }, false],
      ["prompt=none, no consent yet", "docs-access", { prompt: "none" }, true],
      [
        "plain PKCE",
        "notes",
        { code_challenge_method: "plain", code_challenge: VERIFIER },
        true,
      ],
      ["response_type token", "notes", { response_type: "token" }, true],
      ["a scope not allowed", "notes", { scope: "openid admin" }, true],
      ["a bad max_age", "notes", { max_age: "soon" }, true],
      ["prompt=none login", "notes", { prompt: "none login" }, true],
    ];
    for (const [label, client, params, signedIn] of cases) {
      const query = authorizeQuery(client, params);
      const who = signedIn ? cookie : undefined;
      const got = await authorizeBy("GET", query, who);
      const posted = await authorizeBy("POST", query, who);
      expect(posted.status, label).toBe(got.status);
      expect(posted.headers.get("location"), label).toBe(
        got.headers.get("location"),
      );
      expect(posted.headers.get("location"), label).not.toBeNull();
    }
  });

  it("shows a third-party client's consent page, the page GET shows", async () => {
    const cookie = await cookieFor();
    const got = await call(
      `/oauth/authorize?${authorizeQuery("docs-access")}`,
      {
        headers: { cookie },
      },
    );
    const posted = await postAuthorize(authorizeQuery("docs-access"), {
      cookie,
    });
    expect(posted.status).toBe(200);
    expect(posted.headers.get("content-security-policy")).toBe(
      got.headers.get("content-security-policy"),
    );
    expect(await posted.text()).toBe(await got.text());
  });

  it("sends an unregistered redirect and an unknown client to the bad-request page, never a redirect", async () => {
    const cookie = await cookieFor();
    await expectBadRequestPage(
      await postAuthorize(
        authorizeQuery("notes", { redirect_uri: "https://evil.test/cb" }),
        { cookie },
      ),
      "evil",
    );
    await expectBadRequestPage(
      await postAuthorize(authorizeQuery("notes", { client_id: "nobody" }), {
        cookie,
      }),
      "nobody",
    );
    for (const [label, uri] of Object.entries(NEAR_MISSES)) {
      await expectBadRequestPage(
        await postAuthorize(authorizeQuery("notes", { redirect_uri: uri }), {
          cookie,
        }),
        label,
      );
    }
  });

  it("reads the body and nothing in the query string", async () => {
    const cookie = await cookieFor();
    await expectBadRequestPage(
      await postAuthorize("", {
        cookie,
        query: `?${authorizeQuery("notes")}`,
      }),
      "query only",
    );
    const widened = await postAuthorize(authorizeQuery("notes"), {
      cookie,
      query: "?redirect_uri=https%3A%2F%2Fevil.test%2Fcb&prompt=login",
    });
    const target = location(widened);
    expect(target.origin + target.pathname).toBe(DES_CB);
    expect(target.searchParams.get("code")).toBeTruthy();
  });

  it("reads only a form-encoded body, whatever its charset", async () => {
    const cookie = await cookieFor();
    const query = authorizeQuery("notes");
    const json = JSON.stringify(Object.fromEntries(new URLSearchParams(query)));
    for (const [label, body, contentType] of [
      ["JSON", json, "application/json"],
      ["plain text", query, "text/plain"],
      ["multipart", query, "multipart/form-data; boundary=x"],
    ] as const) {
      await expectBadRequestPage(
        await postAuthorize(body, { cookie, contentType }),
        label,
      );
    }
    for (const contentType of [
      "application/x-www-form-urlencodedx",
      "application/x-www-form-urlencoded-extra",
      "text/application/x-www-form-urlencoded",
      "application/x-www-form-urlencoded, text/plain",
      "",
    ]) {
      await expectBadRequestPage(
        await postAuthorize(query, { cookie, contentType }),
        contentType,
      );
    }
    for (const contentType of [
      "Application/X-WWW-Form-Urlencoded; charset=UTF-8",
      " application/x-www-form-urlencoded ;charset=utf-8",
      "application/x-www-form-urlencoded",
    ]) {
      const response = await postAuthorize(query, { cookie, contentType });
      expect(
        location(response).searchParams.get("code"),
        contentType,
      ).toBeTruthy();
    }
  });

  it("reads a body of up to 16 KiB, and answers a larger one with the bad-request page", async () => {
    const cookie = await cookieFor();
    const base = `${authorizeQuery("notes")}&pad=`;
    const sized = (bytes: number) => base + "a".repeat(bytes - base.length);
    const full = await postAuthorize(sized(16 * 1024), { cookie });
    expect(location(full).searchParams.get("code")).toBeTruthy();
    await expectBadRequestPage(
      await postAuthorize(sized(16 * 1024 + 1), { cookie }),
      "one byte over",
    );
    await expectBadRequestPage(
      await postAuthorize(sized(2 * 1024 * 1024), { cookie }),
      "two megabytes",
    );
  });

  it("stops reading a streamed body as soon as it is past the limit", async () => {
    let pulled = 0;
    const chunk = new TextEncoder().encode("a".repeat(4096));
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        if (pulled > 1000) controller.close();
        else controller.enqueue(chunk);
      },
    });
    const response = await call("/oauth/authorize", {
      method: "POST",
      headers: { "content-type": FORM, cookie: await cookieFor() },
      body,
      duplex: "half",
    } as RequestInit);
    await expectBadRequestPage(response, "streamed");
    expect(pulled).toBeLessThan(20);
  });

  it("decodes a body as UTF-8", async () => {
    const response = await postAuthorize(
      authorizeQuery("notes", { state: "café ☕", prompt: "none" }),
    );
    expect(location(response).searchParams.get("state")).toBe("café ☕");
  });

  it("sends a rate-limited POST back to the app that asked, and answers 429 when it names none", async () => {
    const spent = {
      AUTHORIZE_RATE_LIMIT: { limit: async () => ({ success: false }) },
    } as unknown as Partial<Env>;
    const back = await postAuthorize(
      authorizeQuery("notes", { prompt: "none" }),
      { override: spent },
    );
    expect(back.status).toBe(302);
    const target = location(back);
    expect(target.origin + target.pathname).toBe(DES_CB);
    expect(target.searchParams.get("error")).toBe("temporarily_unavailable");
    expect(target.searchParams.get("state")).toBe("s-1");
    expect(target.searchParams.get("iss")).toBe(ISSUER);
    const stranger = await postAuthorize(
      authorizeQuery("notes", { client_id: "nobody" }),
      { override: spent },
    );
    expect(stranger.status).toBe(429);
  });
});

describe("a repeated parameter", () => {
  const WAYS = ["GET", "POST"] as const;

  function repeated(
    name: string,
    values: string[],
    client: ClientId = "notes",
  ) {
    const query = new URLSearchParams(authorizeQuery(client));
    query.delete(name);
    for (const value of values) query.append(name, value);
    return query.toString();
  }

  it("is refused to the client as invalid_request, with the state kept and no code given", async () => {
    const cookie = await cookieFor();
    const twice: Record<string, string> = {
      state: "s-1",
      scope: "openid email profile",
      nonce: "n-1",
      code_challenge: challenge,
      code_challenge_method: "S256",
      response_type: "code",
      prompt: "none",
      max_age: "60",
      pawl_reauth: "1.x",
      colour: "red",
    };
    for (const way of WAYS) {
      for (const [name, value] of Object.entries(twice)) {
        const label = `${way} ${name}`;
        for (const who of [cookie, undefined]) {
          const response = await authorizeBy(
            way,
            repeated(name, [value, value]),
            who,
          );
          expect(response.status, label).toBe(302);
          const target = location(response);
          expect(target.origin + target.pathname, label).toBe(DES_CB);
          expect(target.searchParams.get("error"), label).toBe(
            "invalid_request",
          );
          expect(target.searchParams.get("iss"), label).toBe(ISSUER);
          expect(target.searchParams.get("state"), label).toBe("s-1");
          expect(target.searchParams.has("code"), label).toBe(false);
        }
      }
    }
    expect(codeCount()).toBe(0);
  });

  it("is refused when the two values differ, whichever comes first", async () => {
    for (const way of WAYS) {
      for (const values of [
        ["openid", "openid email"],
        ["openid email", "openid"],
      ]) {
        const response = await authorizeBy(
          way,
          repeated("scope", values),
          await cookieFor(),
        );
        expect(location(response).searchParams.get("error"), way).toBe(
          "invalid_request",
        );
      }
    }
    expect(codeCount()).toBe(0);
  });

  it("is not trusted for the client or the redirect: the bad-request page, never a redirect", async () => {
    const cookie = await cookieFor();
    const cases: [string, string][] = [
      ["client_id twice", repeated("client_id", ["notes", "notes"])],
      [
        "another client second",
        repeated("client_id", ["notes", "docs-access"]),
      ],
      ["another client first", repeated("client_id", ["docs-access", "notes"])],
      ["an unknown client first", repeated("client_id", ["nobody", "notes"])],
      ["redirect_uri twice", repeated("redirect_uri", [DES_CB, DES_CB])],
      [
        "an evil redirect second",
        repeated("redirect_uri", [DES_CB, "https://evil.test/cb"]),
      ],
      [
        "an evil redirect first",
        repeated("redirect_uri", ["https://evil.test/cb", DES_CB]),
      ],
    ];
    for (const way of WAYS) {
      for (const [label, query] of cases) {
        await expectBadRequestPage(
          await authorizeBy(way, query, cookie),
          `${way} ${label}`,
        );
      }
    }
    expect(codeCount()).toBe(0);
  });

  it("is refused on the consent a page carries, and grants nothing", async () => {
    const response = await call("/oauth/consent", {
      method: "POST",
      headers: {
        "content-type": FORM,
        origin: ISSUER,
        cookie: await cookieFor(),
      },
      body: new URLSearchParams({
        request: repeated("scope", ["openid", "openid"], "docs-access"),
        decision: "allow",
      }).toString(),
    });
    expect(response.status).toBe(302);
    expect(location(response).searchParams.get("error")).toBe(
      "invalid_request",
    );
    expect(await findGrant(env, "user-1", "docs-access")).toBeNull();
    expect(codeCount()).toBe(0);
  });

  it("is not a repeat when the names only look alike", async () => {
    const query = new URLSearchParams(authorizeQuery("notes"));
    query.append("Scope", "email");
    query.append("scope ", "email");
    const response = await authorizeBy(
      "GET",
      query.toString(),
      await cookieFor(),
    );
    expect(location(response).searchParams.get("code")).toBeTruthy();
  });
});

describe("a request object", () => {
  const OBJECT = "eyJhbGciOiJub25lIn0.e30.";
  const ADDRESS = "https://des.product.test/request.jwt";

  it.each([
    ["request", OBJECT, "request_not_supported"],
    ["request", "", "request_not_supported"],
    ["request_uri", ADDRESS, "request_uri_not_supported"],
    ["request_uri", "", "request_uri_not_supported"],
  ])(
    "named by %s=%j is answered %s, by GET and by POST, signed in or not",
    async (name, value, error) => {
      const cookie = await cookieFor();
      for (const way of ["GET", "POST"] as const) {
        for (const who of [cookie, undefined]) {
          const response = await authorizeBy(
            way,
            authorizeQuery("notes", { [name]: value }),
            who,
          );
          expect(response.status, way).toBe(302);
          const target = location(response);
          expect(target.origin + target.pathname, way).toBe(DES_CB);
          expect(target.searchParams.get("error"), way).toBe(error);
          expect(target.searchParams.get("state"), way).toBe("s-1");
          expect(target.searchParams.get("iss"), way).toBe(ISSUER);
          expect(target.searchParams.has("code"), way).toBe(false);
        }
      }
      expect(codeCount()).toBe(0);
    },
  );

  it("is answered request_not_supported when a request uri comes with it", async () => {
    const response = await authorizeBy(
      "POST",
      authorizeQuery("notes", { request: OBJECT, request_uri: ADDRESS }),
      await cookieFor(),
    );
    expect(location(response).searchParams.get("error")).toBe(
      "request_not_supported",
    );
  });

  it("is never answered by a redirect to an address the client did not register", async () => {
    for (const name of ["request", "request_uri"]) {
      for (const way of ["GET", "POST"] as const) {
        await expectBadRequestPage(
          await authorizeBy(
            way,
            authorizeQuery("notes", {
              [name]: OBJECT,
              redirect_uri: "https://evil.test/cb",
            }),
            await cookieFor(),
          ),
          `${way} ${name}`,
        );
      }
    }
  });

  it("does not let a consent carry one", async () => {
    const response = await call("/oauth/consent", {
      method: "POST",
      headers: {
        "content-type": FORM,
        origin: ISSUER,
        cookie: await cookieFor(),
      },
      body: new URLSearchParams({
        request: authorizeQuery("docs-access", { request: OBJECT }),
        decision: "allow",
      }).toString(),
    });
    expect(location(response).searchParams.get("error")).toBe(
      "request_not_supported",
    );
    expect(await findGrant(env, "user-1", "docs-access")).toBeNull();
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
      `default-src 'none'; script-src ${FIT_SCRIPT_HASH} ${CONSENT_SCRIPT_HASH}; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self' https:; frame-ancestors 'none'; require-trusted-types-for 'script'`,
    );
  });

  it("asks on the drawing at section C, with one Allow, one Deny, one Switch and the three things that cross over", async () => {
    const response = await signedInAuthorize("docs-access");
    const body = await response.text();
    expect(body).toContain('data-framing="C"');
    expect(body).toContain("Docs wants to know you.");
    expect(body).toContain("OUTSIDE APP · ASKS ONCE · cloudflareaccess.com");
    expect(body).toContain(">Your username<");
    expect(body).toContain(">Your email<");
    expect(body).toContain(">A private ID, only for Docs<");
    expect(body).toContain(">owner<");
    expect(body).toContain(">owner@product.test<");
    const form = /<form[^>]*id="consent"[^>]*>/u.exec(body)?.[0] ?? "";
    expect(form).toContain('method="post"');
    expect(form).toContain('action="/oauth/consent"');
    expect(body).toContain('<input type="hidden" name="request"');
    for (const [label, value] of [
      ["Allow", "allow"],
      ["Deny", "deny"],
    ] as const) {
      expect(body.match(new RegExp(`>${label}<`, "g")), label).toHaveLength(1);
      const button =
        new RegExp(`<button[^>]*value="${value}"[^>]*>`).exec(body)?.[0] ?? "";
      expect(button, label).toContain('type="submit"');
      expect(button, label).toContain('name="decision"');
    }
    expect(body).toMatch(/<button[^>]*value="switch"/u);
    expect(body).not.toMatch(/<header\b|<footer\b/u);
    await expectScriptsHashed(response, body);
    expect(response.headers.get("content-security-policy")).toContain(
      CONSENT_SCRIPT_HASH,
    );
  });

  it("lists only what the app asked for", async () => {
    const body = await (
      await signedInAuthorize("docs-access", { scope: "openid" })
    ).text();
    expect(body).toContain(">A private ID, only for Docs<");
    expect(body).not.toContain(">Your username<");
    expect(body).not.toContain(">Your email<");
  });

  it("puts the person and the days left of the session in the title block", async () => {
    const body = await (await signedInAuthorize("docs-access")).text();
    expect(body).toContain("OPEN · 7 DAYS");
  });

  it("signs the browser out and sends the person to sign in again for the app when they press Switch", async () => {
    const cookie = await cookieFor();
    const response = await call("/oauth/consent", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: ISSUER,
        cookie,
      },
      body: new URLSearchParams({
        request: authorizeQuery("docs-access"),
        decision: "switch",
      }).toString(),
    });
    expect(response.status).toBe(303);
    const target = location(response);
    expect(target.origin + target.pathname).toBe(`${ISSUER}/`);
    const returnTo = new URL(target.searchParams.get("returnTo") ?? "");
    expect(returnTo.pathname).toBe("/oauth/authorize");
    expect(returnTo.searchParams.get("client_id")).toBe("docs-access");
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
    expect(
      await getSession(env, cookie.slice(`${SESSION_COOKIE}=`.length)),
    ).toBeNull();
    expect(await grantRevoked()).toBe(true);
  });

  it("keeps the fresh sign-in the app asked for when the person switches, so they sign in once", async () => {
    const response = await call("/oauth/consent", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: ISSUER,
        cookie: await cookieFor(),
      },
      body: new URLSearchParams({
        request: authorizeQuery("docs-access", { prompt: "login" }),
        decision: "switch",
      }).toString(),
    });
    expect(response.status).toBe(303);
    const target = location(response);
    expect(target.searchParams.get("reauth")).toBe("1");
    const returnTo = new URL(target.searchParams.get("returnTo") ?? "");
    expect(returnTo.searchParams.get("prompt")).toBe("login");
    expect(returnTo.searchParams.get("pawl_reauth")).toMatch(/\S{20,}/u);
  });

  it("does not let another site make the person switch", async () => {
    const cookie = await cookieFor();
    const response = await call("/oauth/consent", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        origin: "https://evil.test",
        cookie,
      },
      body: new URLSearchParams({
        request: authorizeQuery("docs-access"),
        decision: "switch",
      }).toString(),
    });
    expect(response.status).toBe(403);
    expect(
      await getSession(env, cookie.slice(`${SESSION_COOKIE}=`.length)),
    ).not.toBeNull();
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

describe("a test-suite client", () => {
  const NO_PKCE: Params = {
    code_challenge: undefined,
    code_challenge_method: undefined,
    nonce: undefined,
  };
  const DAY = 24 * 3600 * 1000;

  function exemptUntil(at: number | null, client = "suite"): void {
    db.sqlite
      .prepare("UPDATE oauth_clients SET pkce_exempt_until = ? WHERE id = ?")
      .run(at === null ? null : new Date(at).toISOString(), client);
  }

  function storedCode(): { code_challenge: string; nonce: string | null } {
    return db.sqlite
      .prepare("SELECT code_challenge, nonce FROM oauth_codes")
      .get() as { code_challenge: string; nonce: string | null };
  }

  function refusal(response: Response): string | null {
    expect(response.status).toBe(302);
    return location(response).searchParams.get("error");
  }

  beforeEach(async () => {
    seedClient(db, {
      id: "suite",
      name: "Suite",
      redirectUris: [SUITE_CB],
      firstParty: false,
      secretHash: await hashToken(SECRETS.suite),
    });
    exemptUntil(Date.now() + 7 * DAY);
  });

  it("lets a test-suite client sign in without PKCE or nonce inside its seven days", async () => {
    const signedOut = await call(
      `/oauth/authorize?${authorizeQuery("suite", NO_PKCE)}`,
    );
    expect(signedOut.status).toBe(302);
    expect(location(signedOut).origin).toBe(ISSUER);
    expect(location(signedOut).searchParams.has("error")).toBe(false);
    const asked = await signedInAuthorize("suite", NO_PKCE);
    expect(asked.status).toBe(200);
    expect(await asked.text()).toContain("Suite");
    expect(codeCount()).toBe(0);

    const code = await codeFor("suite", "user-1", NO_PKCE);
    expect(storedCode()).toEqual({ code_challenge: "", nonce: null });

    const response = await exchange({ client: "suite", code, verifier: null });
    expect(response.status).toBe(200);
    const body = (await response.json()) as Record<string, string>;
    const claims = payloadOf(body.id_token ?? "");
    expect(claims).toMatchObject({ aud: "suite", iss: ISSUER });
    expect(claims).not.toHaveProperty("nonce");
    expect(typeof body.access_token).toBe("string");
  });

  it("keeps the nonce it was given", async () => {
    const code = await codeFor("suite", "user-1", {
      ...NO_PKCE,
      nonce: "n-7",
    });
    const response = await exchange({ client: "suite", code, verifier: null });
    expect(
      payloadOf(((await response.json()) as { id_token: string }).id_token),
    ).toMatchObject({ nonce: "n-7" });
  });

  it("refuses an exempt request once the seven days are over", async () => {
    exemptUntil(Date.now() - 1);
    const query = `/oauth/authorize?${authorizeQuery("suite", NO_PKCE)}`;
    expect(refusal(await call(query))).toBe("invalid_request");
    expect(
      refusal(await call(query, { headers: { cookie: await cookieFor() } })),
    ).toBe("invalid_request");
    expect(codeCount()).toBe(0);
  });

  it("refuses a code without PKCE redeemed after the seven days", async () => {
    const early = await codeFor("suite", "user-1", NO_PKCE);
    const late = await codeFor("suite", "user-1", NO_PKCE);
    expect(
      (await exchange({ client: "suite", code: early, verifier: null })).status,
    ).toBe(200);

    exemptUntil(Date.now() - 1);
    const response = await exchange({
      client: "suite",
      code: late,
      verifier: null,
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_grant" });
  });

  it("refuses a code_verifier for a code made without PKCE", async () => {
    const code = await codeFor("suite", "user-1", NO_PKCE);
    const response = await exchange({ client: "suite", code });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_grant" });
  });

  it("refuses an empty code_verifier for a code made without PKCE", async () => {
    const code = await codeFor("suite", "user-1", NO_PKCE);
    const response = await exchange({ client: "suite", code, verifier: "" });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid_grant" });
  });

  it("refuses half a PKCE pair from an exempt client", async () => {
    for (const half of [
      { code_challenge_method: undefined, nonce: undefined },
      { code_challenge: undefined, nonce: undefined },
    ]) {
      const query = `/oauth/authorize?${authorizeQuery("suite", half)}`;
      expect(refusal(await call(query))).toBe("invalid_request");
      expect(
        refusal(await call(query, { headers: { cookie: await cookieFor() } })),
      ).toBe("invalid_request");
    }
    expect(codeCount()).toBe(0);
  });

  it("checks the PKCE it is given exactly as for any other client", async () => {
    expect(
      refusal(
        await call(
          `/oauth/authorize?${authorizeQuery("suite", { code_challenge_method: "plain", code_challenge: VERIFIER })}`,
        ),
      ),
    ).toBe("invalid_request");
    expect(
      refusal(
        await call(
          `/oauth/authorize?${authorizeQuery("suite", { code_challenge: "short" })}`,
        ),
      ),
    ).toBe("invalid_request");

    const code = await codeFor("suite");
    expect(storedCode().code_challenge).toBe(challenge);
    const bare = await exchange({ client: "suite", code, verifier: null });
    expect(bare.status).toBe(400);
    expect(await bare.json()).toMatchObject({ error: "invalid_grant" });
    const proved = await exchange({ client: "suite" });
    expect(proved.status).toBe(200);
  });

  it("never lets a first-party or a public client skip PKCE, whatever its row says", async () => {
    db.sqlite
      .prepare(
        "UPDATE oauth_clients SET pkce_exempt_until = ? WHERE id IN ('notes', 'spa')",
      )
      .run(new Date(Date.now() + 7 * DAY).toISOString());
    for (const client of ["notes", "spa"] as const) {
      const query = `/oauth/authorize?${authorizeQuery(client, NO_PKCE)}`;
      expect(refusal(await call(query)), client).toBe("invalid_request");
    }
    db.sqlite
      .prepare("UPDATE oauth_clients SET trust = 'outside' WHERE id = 'spa'")
      .run();
    const open = `/oauth/authorize?${authorizeQuery("spa", NO_PKCE)}`;
    expect(refusal(await call(open)), "spa outside").toBe("invalid_request");
    expect(
      refusal(await call(open, { headers: { cookie: await cookieFor() } })),
      "spa outside, signed in",
    ).toBe("invalid_request");
    expect(codeCount()).toBe(0);
  });

  it("still requires PKCE from every other client", async () => {
    exemptUntil(null);
    for (const client of ["notes", "spa", "docs-access", "suite"] as const) {
      const query = `/oauth/authorize?${authorizeQuery(client, NO_PKCE)}`;
      expect(refusal(await call(query)), client).toBe("invalid_request");
      expect(
        refusal(await call(query, { headers: { cookie: await cookieFor() } })),
        client,
      ).toBe("invalid_request");
    }
    expect(codeCount()).toBe(0);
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

  describe("once the client may have fewer scopes than the grant", () => {
    function allow(scopes: string[]): void {
      db.sqlite
        .prepare("UPDATE oauth_clients SET allowed_scopes = ? WHERE id = ?")
        .run(JSON.stringify(scopes), "docs-access");
    }

    it("gives the narrowed scopes in the answer, the ID token and the access token, and keeps the grant as it was", async () => {
      const first = await signedInExchange(await cookieFor());
      expect(payloadOf(first.id_token)).toHaveProperty("preferred_username");
      allow(["openid", "email"]);
      const response = await refreshResponse(first.refresh_token);
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        scope: string;
        id_token: string;
        access_token: string;
        refresh_token: string;
      };
      expect(body.scope).toBe("openid email");
      const idToken = payloadOf(body.id_token);
      expect(idToken.email).toBe("owner@product.test");
      expect(idToken).not.toHaveProperty("preferred_username");
      expect(payloadOf(body.access_token).scope).toBe("openid email");
      expect(await findGrant(env, "user-1", "docs-access")).toMatchObject({
        scopes: ["openid", "email", "profile"],
      });

      allow(["openid", "email", "profile"]);
      const wider = (await (
        await refreshResponse(body.refresh_token)
      ).json()) as { scope: string };
      expect(wider.scope).toBe("openid email profile");
    });

    it("answers invalid_scope, with no tokens and the refresh token still good, when openid is no longer allowed", async () => {
      const first = await signedInExchange(await cookieFor());
      allow(["email", "profile"]);
      const refused = await refreshResponse(first.refresh_token);
      expect(refused.status).toBe(400);
      const body = (await refused.json()) as Record<string, unknown>;
      expect(body).toEqual({ error: "invalid_scope" });
      expect(refused.headers.get("cache-control")).toBe("no-store");
      expect(await grantRevoked()).toBe(false);

      allow(["openid", "email", "profile"]);
      const again = await refreshResponse(first.refresh_token);
      expect(again.status).toBe(200);
    });

    it("answers a narrower scope asked for with exactly that set, in the ID token, the access token and userinfo, and leaves the grant and the next refresh whole", async () => {
      const first = await signedInExchange(await cookieFor());
      const response = await refreshResponse(
        first.refresh_token,
        "docs-access",
        "email openid email",
      );
      expect(response.status).toBe(200);
      const body = (await response.json()) as {
        scope: string;
        id_token: string;
        access_token: string;
        refresh_token: string;
      };
      expect(body.scope).toBe("openid email");
      const idToken = payloadOf(body.id_token);
      expect(idToken.email).toBe("owner@product.test");
      expect(idToken).not.toHaveProperty("preferred_username");
      expect(payloadOf(body.access_token).scope).toBe("openid email");
      const info = await call("/oauth/userinfo", {
        headers: { authorization: `Bearer ${body.access_token}` },
      });
      const claims = (await info.json()) as Record<string, unknown>;
      expect(claims.email).toBe("owner@product.test");
      expect(claims).not.toHaveProperty("preferred_username");
      expect(await findGrant(env, "user-1", "docs-access")).toMatchObject({
        scopes: ["openid", "email", "profile"],
      });
      const next = (await (
        await refreshResponse(body.refresh_token)
      ).json()) as { scope: string };
      expect(next.scope).toBe("openid email profile");
    });

    it("takes an empty scope for none asked", async () => {
      const first = await signedInExchange(await cookieFor());
      for (const asked of ["", "  "]) {
        const response = await refreshResponse(
          first.refresh_token,
          "docs-access",
          asked,
        );
        expect(response.status, asked).toBe(200);
        const body = (await response.json()) as {
          scope: string;
          refresh_token: string;
        };
        expect(body.scope, asked).toBe("openid email profile");
        first.refresh_token = body.refresh_token;
      }
    });

    it("answers invalid_scope, and keeps the token, for a scope the grant never had, one the client lost, or a set with no openid", async () => {
      const first = await signedInExchange(await cookieFor());
      for (const asked of [
        "openid admin",
        "admin",
        "email profile",
        "email",
        "openid email profile admin",
      ]) {
        const refused = await refreshResponse(
          first.refresh_token,
          "docs-access",
          asked,
        );
        expect(refused.status, asked).toBe(400);
        expect(await refused.json(), asked).toEqual({
          error: "invalid_scope",
        });
      }
      db.sqlite
        .prepare("UPDATE oauth_clients SET allowed_scopes = ? WHERE id = ?")
        .run(JSON.stringify(["openid", "email"]), "docs-access");
      const beyond = await refreshResponse(
        first.refresh_token,
        "docs-access",
        "openid profile",
      );
      expect(((await beyond.json()) as { error: string }).error).toBe(
        "invalid_scope",
      );
      const within = await refreshResponse(
        first.refresh_token,
        "docs-access",
        "openid",
      );
      expect(within.status).toBe(200);
      expect(((await within.json()) as { scope: string }).scope).toBe("openid");
      expect(await grantRevoked()).toBe(false);
    });

    it("is refused as a replay, not as a scope, for a retired token whatever scope it asks for", async () => {
      const first = await signedInExchange(await cookieFor());
      expect((await refreshResponse(first.refresh_token)).status).toBe(200);
      const replayed = await refreshResponse(
        first.refresh_token,
        "docs-access",
        "admin",
      );
      expect(((await replayed.json()) as { error: string }).error).toBe(
        "invalid_grant",
      );
      expect(await grantRevoked()).toBe(true);
    });

    it("is refused as a replay, not as a lost scope, for a retired token", async () => {
      const first = await signedInExchange(await cookieFor());
      expect((await refreshResponse(first.refresh_token)).status).toBe(200);
      allow(["email"]);
      const replayed = await refreshResponse(first.refresh_token);
      expect(replayed.status).toBe(400);
      expect(((await replayed.json()) as { error: string }).error).toBe(
        "invalid_grant",
      );
      expect(await grantRevoked()).toBe(true);
    });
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

describe("a browser app on another origin", () => {
  const SPA_ORIGIN = "https://spa.product.test";
  const DES_ORIGIN = "https://des.product.test";
  const ACCESS_ORIGIN = "https://team.cloudflareaccess.com";
  const OTHER_ORIGIN = "https://other.product.test";
  const LOOPBACK_ORIGIN = "http://127.0.0.1:8123";
  const PATHS = ["/oauth/token", "/oauth/revoke", "/oauth/userinfo"] as const;

  function expectNoCors(response: Response, label: string) {
    for (const [name] of response.headers) {
      expect(name.startsWith("access-control-"), `${label} ${name}`).toBe(
        false,
      );
    }
  }

  function expectOrigin(response: Response, origin: string, label: string) {
    expect(response.headers.get("access-control-allow-origin"), label).toBe(
      origin,
    );
    expect(
      response.headers.get("access-control-allow-credentials"),
      label,
    ).toBeNull();
    expect(response.headers.get("vary"), label).toBe("Origin");
  }

  beforeEach(() => {
    seedClient(db, {
      id: "other",
      redirectUris: [`${OTHER_ORIGIN}/cb`],
      firstParty: false,
      confidential: false,
    });
  });

  function preflight(path: string, origin: string | null, method = "POST") {
    return call(path, {
      method: "OPTIONS",
      headers: {
        ...(origin === null ? {} : { origin }),
        "access-control-request-method": method,
        "access-control-request-headers": "authorization,content-type",
      },
    });
  }

  function seedNative(): void {
    seedClient(db, {
      id: "native",
      redirectUris: ["com.product.native:/cb", `${LOOPBACK_ORIGIN}/cb`],
      firstParty: false,
      confidential: false,
    });
  }

  describe("calling /oauth/token", () => {
    it("is answered for the origin of the client's own redirect uri, and only by name, never with credentials", async () => {
      const response = await exchange({ client: "spa", origin: SPA_ORIGIN });
      expect(response.status).toBe(200);
      expectOrigin(response, SPA_ORIGIN, "spa");
      expect(response.headers.get("access-control-expose-headers")).toBeNull();
      expect(
        ((await response.json()) as { id_token: string }).id_token,
      ).toBeTruthy();
    });

    it("is answered the same when it fails, so the app can read why", async () => {
      const response = await exchange({
        client: "spa",
        origin: SPA_ORIGIN,
        verifier: `${VERIFIER}x`,
      });
      expect(response.status).toBe(400);
      expectOrigin(response, SPA_ORIGIN, "failure");
      expect(((await response.json()) as { error: string }).error).toBe(
        "invalid_grant",
      );
    });

    it("is given no CORS header by a confidential client, from its own origin, though the call itself works", async () => {
      for (const [client, origin] of [
        ["notes", DES_ORIGIN],
        ["docs-access", ACCESS_ORIGIN],
      ] as const) {
        const response = await exchange({ client, origin });
        expect(response.status, client).toBe(200);
        expectNoCors(response, client);
        expect(response.headers.get("vary"), client).toBe("Origin");
      }
    });

    it("is given no CORS header for any other origin, though Vary says the answer depends on it", async () => {
      const others: Record<string, string> = {
        "an unrelated site": "https://evil.test",
        "a confidential client's origin": DES_ORIGIN,
        "another public client's origin": OTHER_ORIGIN,
        "a lookalike host": "https://spa.product.test.evil.test",
        "a host that ends alike": "https://evilspa.product.test",
        "another scheme": "http://spa.product.test",
        "another port": "https://spa.product.test:8443",
        "an opaque origin": "null",
        "a trailing slash": `${SPA_ORIGIN}/`,
        "another case": "https://SPA.product.test",
      };
      for (const [label, origin] of Object.entries(others)) {
        const response = await exchange({ client: "spa", origin });
        expect(response.status, label).toBe(200);
        expectNoCors(response, label);
        expect(response.headers.get("vary"), label).toBe("Origin");
      }
    });

    it("is given no CORS header when no origin is sent", async () => {
      const response = await exchange({ client: "spa" });
      expectNoCors(response, "no origin");
    });

    it("is given no CORS header when the client could not be told who it is", async () => {
      const unknown = await call("/oauth/token", {
        method: "POST",
        headers: { "content-type": FORM, origin: SPA_ORIGIN },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id: "nobody",
        }).toString(),
      });
      expect(unknown.status).toBe(401);
      expectNoCors(unknown, "unknown client");
      const wrong = await call("/oauth/token", {
        method: "POST",
        headers: {
          "content-type": FORM,
          origin: DES_ORIGIN,
          authorization: basic("notes", "not-the-secret"),
        },
        body: "grant_type=authorization_code",
      });
      expect(wrong.status).toBe(401);
      expectNoCors(wrong, "wrong secret");
    });

    it("is given no CORS header for the origin of a client that was disabled or never approved", async () => {
      const dead: [string, string][] = [
        ["disabled", "disabled_at = datetime('now')"],
        ["unapproved", "approved_at = NULL"],
      ];
      for (const [label, set] of dead) {
        db.sqlite
          .prepare(`UPDATE oauth_clients SET ${set} WHERE id = 'spa'`)
          .run();
        const response = await call("/oauth/token", {
          method: "OPTIONS",
          headers: {
            origin: SPA_ORIGIN,
            "access-control-request-method": "POST",
          },
        });
        expectNoCors(response, label);
        db.sqlite
          .prepare(
            "UPDATE oauth_clients SET disabled_at = NULL, approved_at = '2026-10-08T00:00:00.000Z' WHERE id = 'spa'",
          )
          .run();
      }
    });
  });

  describe("a preflight", () => {
    it("is answered for POST with Authorization and Content-Type, for the origin of a registered redirect uri", async () => {
      for (const path of PATHS) {
        const response = await preflight(
          path,
          SPA_ORIGIN,
          path === "/oauth/userinfo" ? "GET" : "POST",
        );
        expect(response.status, path).toBe(204);
        expectOrigin(response, SPA_ORIGIN, path);
        const methods = response.headers.get("access-control-allow-methods");
        expect(methods, path).toBe(
          path === "/oauth/userinfo" ? "GET, POST" : "POST",
        );
        const headers = (
          response.headers.get("access-control-allow-headers") ?? ""
        ).toLowerCase();
        expect(headers, path).toContain("authorization");
        expect(headers, path).toContain("content-type");
        expect(headers, path).not.toContain("*");
        expect(
          Number(response.headers.get("access-control-max-age")),
          path,
        ).toBeGreaterThan(0);
        expect(await response.text(), path).toBe("");
      }
    });

    it("is answered for the loopback origin of a native client, and never for the opaque origin its custom scheme has", async () => {
      seedNative();
      for (const path of PATHS) {
        expectOrigin(
          await preflight(path, LOOPBACK_ORIGIN),
          LOOPBACK_ORIGIN,
          path,
        );
        expectNoCors(await preflight(path, "null"), `${path} null`);
      }
    });

    it("is given no permission by any other origin", async () => {
      for (const path of PATHS) {
        for (const origin of [
          "https://evil.test",
          "https://spa.product.test.evil.test",
          "http://spa.product.test",
          "https://spa.product.test:8443",
          "null",
          "",
        ]) {
          const response = await preflight(path, origin);
          expect(response.status, `${path} ${origin}`).toBe(204);
          expectNoCors(response, `${path} ${origin}`);
        }
        expectNoCors(await preflight(path, null), `${path} no origin`);
      }
    });

    it("is given no permission by the origin of a confidential client", async () => {
      for (const path of PATHS) {
        for (const origin of [DES_ORIGIN, ACCESS_ORIGIN]) {
          const response = await preflight(path, origin);
          expect(response.status, `${path} ${origin}`).toBe(204);
          expectNoCors(response, `${path} ${origin}`);
          expect(response.headers.get("vary"), `${path} ${origin}`).toBe(
            "Origin",
          );
        }
      }
    });

    it("is left to the public clients' origins, so a client's own check comes with the real request", async () => {
      expectOrigin(
        await preflight("/oauth/token", OTHER_ORIGIN),
        OTHER_ORIGIN,
        "other",
      );
      const real = await exchange({ client: "spa", origin: OTHER_ORIGIN });
      expectNoCors(real, "spa from other");
    });
  });

  describe("calling /oauth/userinfo", () => {
    async function accessToken(client: ClientId): Promise<string> {
      const body = (await (await exchange({ client })).json()) as {
        access_token: string;
      };
      return body.access_token;
    }

    it("is answered for the client's own origin only", async () => {
      const token = await accessToken("spa");
      const own = await call("/oauth/userinfo", {
        headers: { authorization: `Bearer ${token}`, origin: SPA_ORIGIN },
      });
      expect(own.status).toBe(200);
      expectOrigin(own, SPA_ORIGIN, "own");
      for (const origin of ["https://evil.test", DES_ORIGIN, "null"]) {
        const other = await call("/oauth/userinfo", {
          headers: { authorization: `Bearer ${token}`, origin },
        });
        expect(other.status, origin).toBe(200);
        expectNoCors(other, origin);
        expect(other.headers.get("vary"), origin).toBe("Origin");
      }
      expectNoCors(
        await call("/oauth/userinfo", {
          headers: { authorization: `Bearer ${token}` },
        }),
        "no origin",
      );
    });

    it("is given no CORS header for a confidential client's token, from its own origin", async () => {
      const response = await call("/oauth/userinfo", {
        headers: {
          authorization: `Bearer ${await accessToken("notes")}`,
          origin: DES_ORIGIN,
        },
      });
      expect(response.status).toBe(200);
      expectNoCors(response, "notes");
      expect(response.headers.get("vary")).toBe("Origin");
    });

    it("is answered for the client's own origin when the token's grant is gone, and for nobody when the token is not one", async () => {
      const token = await accessToken("spa");
      await revokeGrantFor(env, "user-1", "spa");
      const gone = await call("/oauth/userinfo", {
        headers: { authorization: `Bearer ${token}`, origin: SPA_ORIGIN },
      });
      expect(gone.status).toBe(401);
      expectOrigin(gone, SPA_ORIGIN, "grant gone");
      const unproven: Record<string, string>[] = [
        { authorization: "Bearer not-a-token", origin: SPA_ORIGIN },
        { origin: SPA_ORIGIN },
      ];
      for (const headers of unproven) {
        const response = await call("/oauth/userinfo", { headers });
        expect(response.status).toBe(401);
        expectNoCors(response, "bad token");
      }
    });
  });

  describe("calling /oauth/revoke", () => {
    function revokeFrom(token: string, origin: string) {
      return call("/oauth/revoke", {
        method: "POST",
        headers: { "content-type": FORM, origin },
        body: new URLSearchParams({ token, client_id: "spa" }).toString(),
      });
    }

    it("is answered for the client's own origin only", async () => {
      const own = await revokeFrom("anything", SPA_ORIGIN);
      expect(own.status).toBe(200);
      expectOrigin(own, SPA_ORIGIN, "own");
      for (const origin of ["https://evil.test", DES_ORIGIN, "null"]) {
        const other = await revokeFrom("anything", origin);
        expect(other.status, origin).toBe(200);
        expectNoCors(other, origin);
      }
    });

    it("is given no CORS header by a confidential client, from its own origin", async () => {
      const response = await call("/oauth/revoke", {
        method: "POST",
        headers: {
          "content-type": FORM,
          origin: DES_ORIGIN,
          authorization: basic("notes", SECRETS.notes),
        },
        body: new URLSearchParams({ token: "anything" }).toString(),
      });
      expect(response.status).toBe(200);
      expectNoCors(response, "notes");
    });
  });

  describe("Vary", () => {
    const spent = {
      TOKEN_RATE_LIMIT: { limit: async () => ({ success: false }) },
    } as unknown as Partial<Env>;

    it("says the answer depends on Origin on every answer of the three endpoints, with an Origin or without", async () => {
      const token = await (async () => {
        const body = (await (await exchange({ client: "spa" })).json()) as {
          access_token: string;
        };
        return body.access_token;
      })();
      for (const origin of [SPA_ORIGIN, "https://evil.test", undefined]) {
        const withOrigin: Record<string, string> =
          origin === undefined ? {} : { origin };
        const label = origin ?? "no origin";
        const answers: [string, Response][] = [
          [
            "token ok",
            await exchange({ client: "spa", ...(origin ? { origin } : {}) }),
          ],
          [
            "token 401",
            await call("/oauth/token", {
              method: "POST",
              headers: { "content-type": FORM, ...withOrigin },
              body: "client_id=nobody",
            }),
          ],
          [
            "token 429",
            await call(
              "/oauth/token",
              {
                method: "POST",
                headers: { "content-type": FORM, ...withOrigin },
                body: "client_id=spa",
              },
              spent,
            ),
          ],
          [
            "revoke",
            await call("/oauth/revoke", {
              method: "POST",
              headers: { "content-type": FORM, ...withOrigin },
              body: "token=x&client_id=spa",
            }),
          ],
          [
            "revoke 401",
            await call("/oauth/revoke", {
              method: "POST",
              headers: { "content-type": FORM, ...withOrigin },
              body: "token=x&client_id=nobody",
            }),
          ],
          [
            "userinfo ok",
            await call("/oauth/userinfo", {
              headers: { authorization: `Bearer ${token}`, ...withOrigin },
            }),
          ],
          [
            "userinfo 401",
            await call("/oauth/userinfo", { headers: { ...withOrigin } }),
          ],
          [
            "userinfo 503",
            await call(
              "/oauth/userinfo",
              { headers: withOrigin },
              {
                OIDC_KEY_A: undefined,
              },
            ),
          ],
        ];
        for (const path of PATHS) {
          answers.push([
            `preflight ${path}`,
            await preflight(path, origin ?? null),
          ]);
        }
        for (const [name, response] of answers) {
          expect(response.headers.get("vary"), `${name} ${label}`).toBe(
            "Origin",
          );
        }
        expect(answers.map(([, response]) => response.status)).toEqual(
          expect.arrayContaining([200, 401, 429, 503, 204]),
        );
      }
    });
  });

  it("leaves discovery and the key set open to every origin, as before, and gives nothing else a header", async () => {
    for (const path of [
      "/.well-known/openid-configuration",
      "/oauth/jwks.json",
    ]) {
      const response = await call(path, {
        headers: { origin: "https://evil.test" },
      });
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(
        response.headers.get("access-control-allow-credentials"),
      ).toBeNull();
    }
    for (const path of [
      "/oauth/authorize",
      "/oauth/consent",
      "/oauth/logout",
    ]) {
      const response = await call(path, {
        headers: { origin: SPA_ORIGIN },
      });
      expectNoCors(response, path);
    }
    const options = await call("/oauth/authorize", {
      method: "OPTIONS",
      headers: { origin: SPA_ORIGIN, "access-control-request-method": "GET" },
    });
    expectNoCors(options, "authorize preflight");
  });
});

describe("the bodies the form endpoints read", () => {
  const CAP = 16 * 1024;

  function padded(form: URLSearchParams, bytes: number): string {
    const base = `${form.toString()}&pad=`;
    return base + "a".repeat(bytes - base.length);
  }

  function streamed(chunks: number, counted: { pulled: number }) {
    const chunk = new TextEncoder().encode("a".repeat(4096));
    return new ReadableStream<Uint8Array>({
      pull(controller) {
        counted.pulled += 1;
        if (counted.pulled > chunks) controller.close();
        else controller.enqueue(chunk);
      },
    });
  }

  describe("consent", () => {
    async function post(body: string | ReadableStream<Uint8Array>) {
      return call("/oauth/consent", {
        method: "POST",
        headers: {
          "content-type": FORM,
          origin: ISSUER,
          cookie: await cookieFor(),
        },
        body,
        ...(typeof body === "string" ? {} : { duplex: "half" }),
      } as RequestInit);
    }

    const form = () =>
      new URLSearchParams({
        request: authorizeQuery("docs-access"),
        decision: "allow",
      });

    it("reads up to 16 KiB and answers a larger body with the bad-request page, granting nothing", async () => {
      const full = await post(padded(form(), CAP));
      expect(location(full).searchParams.get("code")).toBeTruthy();
      expect(await grantRevoked()).toBe(false);

      db.sqlite.exec("DELETE FROM oauth_grants");
      await expectBadRequestPage(
        await post(padded(form(), CAP + 1)),
        "one byte over",
      );
      await expectBadRequestPage(
        await post(padded(form(), 2 * 1024 * 1024)),
        "two megabytes",
      );
      expect(await grantRevoked()).toBe(true);
    });

    it("stops reading a streamed body as soon as it is past the limit", async () => {
      const counted = { pulled: 0 };
      const response = await post(streamed(1000, counted));
      await expectBadRequestPage(response, "streamed");
      expect(counted.pulled).toBeLessThan(20);
    });
  });

  describe("/oauth/token", () => {
    function post(body: string | ReadableStream<Uint8Array>) {
      return call("/oauth/token", {
        method: "POST",
        headers: {
          "content-type": FORM,
          authorization: basic("notes", SECRETS.notes),
        },
        body,
        ...(typeof body === "string" ? {} : { duplex: "half" }),
      } as RequestInit);
    }

    async function exchangeForm() {
      return new URLSearchParams({
        grant_type: "authorization_code",
        code: await codeFor("notes"),
        redirect_uri: callbacks.notes,
        code_verifier: VERIFIER,
      });
    }

    it("reads up to 16 KiB and refuses a larger body as an invalid request before it asks who the client is, spending no code", async () => {
      const over = await exchangeForm();
      const refused = await post(padded(over, CAP + 1));
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ error: "invalid_request" });
      expect(refused.headers.get("cache-control")).toBe("no-store");
      const tooBig = await post(padded(over, 2 * 1024 * 1024));
      expect(tooBig.status).toBe(400);
      const unknown = await call("/oauth/token", {
        method: "POST",
        headers: { "content-type": FORM },
        body: padded(new URLSearchParams({ client_id: "nobody" }), CAP + 1),
      });
      expect(unknown.status).toBe(400);
      expect(await unknown.json()).toMatchObject({ error: "invalid_request" });

      const replayed = await post(padded(over, CAP));
      expect(replayed.status).toBe(200);
      expect(await replayed.json()).toHaveProperty("access_token");
    });

    it("stops reading a streamed body as soon as it is past the limit", async () => {
      const counted = { pulled: 0 };
      const response = await post(streamed(1000, counted));
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: "invalid_request" });
      expect(counted.pulled).toBeLessThan(20);
    });
  });

  describe("/oauth/revoke", () => {
    function post(body: string | ReadableStream<Uint8Array>) {
      return call("/oauth/revoke", {
        method: "POST",
        headers: {
          "content-type": FORM,
          authorization: basic("docs-access", SECRETS["docs-access"]),
        },
        body,
        ...(typeof body === "string" ? {} : { duplex: "half" }),
      } as RequestInit);
    }

    it("reads up to 16 KiB and reads none of a larger body, so nothing is revoked", async () => {
      const issued = (await (
        await exchange({ client: "docs-access" })
      ).json()) as { refresh_token: string };
      const form = new URLSearchParams({ token: issued.refresh_token });

      const refused = await post(padded(form, CAP + 1));
      expect(refused.status).toBe(200);
      expect(await grantRevoked()).toBe(false);

      expect((await post(padded(form, CAP))).status).toBe(200);
      expect(await grantRevoked()).toBe(true);
    });

    it("stops reading a streamed body as soon as it is past the limit", async () => {
      const counted = { pulled: 0 };
      const response = await post(streamed(1000, counted));
      expect(response.status).toBe(200);
      expect(counted.pulled).toBeLessThan(20);
    });
  });

  describe("the logout POST", () => {
    function post(
      body: string | ReadableStream<Uint8Array>,
      cookie: string,
      origin: string | null = ISSUER,
    ) {
      return call("/oauth/logout", {
        method: "POST",
        headers: {
          "content-type": FORM,
          cookie,
          ...(origin === null ? {} : { origin }),
        },
        body,
        ...(typeof body === "string" ? {} : { duplex: "half" }),
      } as RequestInit);
    }

    const form = () =>
      new URLSearchParams({
        client_id: "notes",
        post_logout_redirect_uri: DES_BYE,
        state: "kept",
      });

    it("reads up to 16 KiB, and reads none of a larger body", async () => {
      const full = await post(padded(form(), CAP), await cookieFor());
      expect(refreshOf(await full.text())).toBe(`${DES_BYE}?state=kept`);

      const over = await post(padded(form(), CAP + 1), await cookieFor());
      expect(over.status).toBe(200);
      expect(refreshOf(await over.text())).toBeNull();
    });

    it("sends a cross-site larger body to the confirmation with none of its fields", async () => {
      const response = await post(
        padded(form(), CAP + 1),
        await cookieFor(),
        "https://evil.test",
      );
      expect(response.status).toBe(303);
      const target = location(response);
      expect(target.origin + target.pathname).toBe(`${ISSUER}/oauth/logout`);
      expect([...target.searchParams.keys()]).toEqual([]);
    });

    it("stops reading a streamed body as soon as it is past the limit", async () => {
      const counted = { pulled: 0 };
      const response = await post(streamed(1000, counted), await cookieFor());
      expect(response.status).toBe(200);
      expect(counted.pulled).toBeLessThan(20);
    });
  });
});

describe("what the answers do not vary on", () => {
  it("puts no Vary on discovery, the key set, authorize, consent or logout, with another site's Origin, Pawl's own or none", async () => {
    const answers: [string, Response][] = [];
    for (const origin of [undefined, "https://spa.product.test", ISSUER]) {
      const headers: Record<string, string> =
        origin === undefined ? {} : { origin };
      const label = origin ?? "no origin";
      const post = async (path: string, body: URLSearchParams) =>
        call(path, {
          method: "POST",
          headers: {
            "content-type": FORM,
            ...headers,
            cookie: await cookieFor(),
          },
          body: body.toString(),
        });
      answers.push(
        [
          `discovery ${label}`,
          await call("/.well-known/openid-configuration", { headers }),
        ],
        [`jwks ${label}`, await call("/oauth/jwks.json", { headers })],
        [
          `authorize ${label}`,
          await call(`/oauth/authorize?${authorizeQuery("notes")}`, {
            headers: { ...headers, cookie: await cookieFor() },
          }),
        ],
        [
          `authorize POST ${label}`,
          await post(
            "/oauth/authorize",
            new URLSearchParams(authorizeQuery("notes")),
          ),
        ],
        [`consent ${label}`, await call("/oauth/consent", { headers })],
        [
          `consent POST ${label}`,
          await post(
            "/oauth/consent",
            new URLSearchParams({
              request: authorizeQuery("docs-access"),
              decision: "deny",
            }),
          ),
        ],
        [`logout ${label}`, await call("/oauth/logout", { headers })],
        [
          `logout POST ${label}`,
          await post(
            "/oauth/logout",
            new URLSearchParams({ client_id: "notes" }),
          ),
        ],
      );
    }
    const statuses = answers.map(([, response]) => response.status);
    expect(statuses).toEqual(expect.arrayContaining([200, 302, 303, 403]));
    for (const [name, response] of answers) {
      expect(response.headers.get("vary"), name).toBeNull();
    }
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

  const MINUTE = 60 * SECOND;

  function sessionIdOf(cookie: string): Promise<string> {
    return hashToken(cookie.slice(cookie.indexOf("=") + 1));
  }

  function askAgain(response: Response): { signIn: URL; replay: URL } {
    expect(response.status).toBe(302);
    const signIn = location(response);
    expect(signIn.origin).toBe(ISSUER);
    expect(signIn.pathname).toBe("/");
    expect(signIn.searchParams.get("reauth")).toBe("1");
    expect(signIn.searchParams.has("error")).toBe(false);
    expect(signIn.searchParams.has("code")).toBe(false);
    const replay = new URL(signIn.searchParams.get("returnTo") ?? "");
    expect(replay.origin).toBe(ISSUER);
    expect(replay.pathname).toBe("/oauth/authorize");
    expect(replay.searchParams.get("pawl_reauth")).toMatch(
      /^\d+\.[A-Za-z0-9_-]{43}$/u,
    );
    return { signIn, replay };
  }

  function follow(replay: URL, cookie?: string) {
    return call(
      replay.pathname + replay.search,
      cookie ? { headers: { cookie } } : undefined,
    );
  }

  function withParam(replay: URL, name: string, value: string | null): URL {
    const next = new URL(replay);
    if (value === null) next.searchParams.delete(name);
    else next.searchParams.set(name, value);
    return next;
  }

  function gotCode(response: Response, client: ClientId = "notes"): void {
    expect(response.status).toBe(302);
    const target = location(response);
    expect(target.origin + target.pathname).toBe(callbacks[client]);
    expect(target.searchParams.get("code")).toBeTruthy();
  }

  describe("prompt=login", () => {
    it("sends a signed-in person to sign in again with the request itself and a marker, and not back to the client", async () => {
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, SECOND, { prompt: "login" }),
      );
      const asked = new URLSearchParams(
        authorizeQuery("notes", { prompt: "login" }),
      );
      for (const [name, value] of asked) {
        expect(replay.searchParams.get(name), name).toBe(value);
      }
      expect([...replay.searchParams.keys()]).toHaveLength(
        [...asked.keys()].length + 1,
      );
    });

    it("is read as a word of the list, so another word beside it changes nothing", async () => {
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, SECOND, { prompt: "consent login" }),
      );
      expect(replay.searchParams.get("prompt")).toBe("consent login");
    });

    it("asks a third-party client's person to sign in again before it asks for consent", async () => {
      const cookie = await cookieFor();
      askAgain(
        await authorizeAt(cookie, SECOND, { prompt: "login" }, "docs-access"),
      );
    });

    it("sends a signed-out person to sign in, with the marker and reauth=1 too", async () => {
      const { replay } = askAgain(
        await call(
          `/oauth/authorize?${authorizeQuery("notes", { prompt: "login" })}`,
        ),
      );
      expect(replay.searchParams.get("prompt")).toBe("login");
    });

    it.each([
      [{ prompt: "login" }],
      [{ prompt: "consent login" }],
      [{ max_age: "0" }],
    ])(
      "replays %j as it was asked, and gives a code only to a sign-in that came after the marker",
      async (extra) => {
        at(0);
        const { replay } = askAgain(
          await call(`/oauth/authorize?${authorizeQuery("notes", extra)}`),
        );
        for (const [name, value] of Object.entries(extra)) {
          expect(replay.searchParams.get(name), name).toBe(value);
        }
        expect(replay.searchParams.get("state")).toBe("s-1");

        at(2 * SECOND);
        gotCode(await follow(replay, await cookieFor()));
      },
    );

    it("gives no code to a person who was already signed in before the marker, and asks again", async () => {
      at(0);
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, SECOND, { prompt: "login" }),
      );
      at(2 * SECOND);
      const again = askAgain(await follow(replay, cookie));
      expect(again.replay.searchParams.get("pawl_reauth")).not.toBe(
        replay.searchParams.get("pawl_reauth"),
      );
    });

    it("gives no code to a signed-out replay with no sign-in either, and asks again", async () => {
      const { replay } = askAgain(
        await call(
          `/oauth/authorize?${authorizeQuery("notes", { prompt: "login" })}`,
        ),
      );
      askAgain(await follow(replay));
    });

    it("gives a code once the session has proved who it is again", async () => {
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, SECOND, { prompt: "login" }),
      );
      at(5 * SECOND);
      await reauthenticate(env, await sessionIdOf(cookie), "password");
      gotCode(await follow(replay, cookie));
    });

    it("gives a code once for a marker and asks to sign in again at every later use of it", async () => {
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, SECOND, { prompt: "login" }),
      );
      at(5 * SECOND);
      await reauthenticate(env, await sessionIdOf(cookie), "password");
      gotCode(await follow(replay, cookie));
      const again = askAgain(await follow(replay, cookie));
      expect(again.replay.searchParams.get("pawl_reauth")).not.toBe(
        replay.searchParams.get("pawl_reauth"),
      );
      askAgain(await follow(replay, cookie));
      expect(
        db.sqlite.prepare("SELECT COUNT(*) AS n FROM oauth_codes").get(),
      ).toEqual({ n: 1 });
    });

    it("is the same by POST: the replay is a GET, and a posted replay gives a code once", async () => {
      const cookie = await cookieFor();
      at(SECOND);
      const { replay } = askAgain(
        await postAuthorize(authorizeQuery("notes", { prompt: "login" }), {
          cookie,
        }),
      );
      expect(replay.searchParams.get("prompt")).toBe("login");
      at(5 * SECOND);
      await reauthenticate(env, await sessionIdOf(cookie), "password");
      const posted = replay.searchParams.toString();
      gotCode(await postAuthorize(posted, { cookie }));
      askAgain(await postAuthorize(posted, { cookie }));
      expect(
        db.sqlite.prepare("SELECT COUNT(*) AS n FROM oauth_codes").get(),
      ).toEqual({ n: 1 });
    });

    it("is held up by POST for another request no better than by GET", async () => {
      const cookie = await cookieFor();
      at(SECOND);
      const { replay } = askAgain(
        await postAuthorize(authorizeQuery("notes", { prompt: "login" }), {
          cookie,
        }),
      );
      at(5 * SECOND);
      await reauthenticate(env, await sessionIdOf(cookie), "password");
      for (const other of [
        withParam(replay, "state", "other"),
        withParam(replay, "nonce", null),
      ]) {
        askAgain(
          await postAuthorize(other.searchParams.toString(), { cookie }),
        );
      }
      gotCode(await postAuthorize(replay.searchParams.toString(), { cookie }));
    });

    it("holds the marker for one request only, while it waits on a consent page", async () => {
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, SECOND, { prompt: "login" }, "docs-access"),
      );
      at(2 * SECOND);
      await reauthenticate(env, await sessionIdOf(cookie), "password");
      expect((await follow(replay, cookie)).status).toBe(200);
      expect((await follow(replay, cookie)).status).toBe(200);
    });

    it("is the time of the sign-in again that auth_time tells, in the ID token of the code it asked for", async () => {
      at(0);
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, SECOND, { prompt: "login" }),
      );
      at(7 * SECOND);
      await reauthenticate(env, await sessionIdOf(cookie), "password");
      at(9 * SECOND);
      const { id_token } = await idTokenOf(await follow(replay, cookie));
      expect(payloadOf(id_token).auth_time).toBe(START / SECOND + 7);
      expect(payloadOf(id_token).iat).toBe(START / SECOND + 9);
    });

    it("counts a proof made in the very millisecond the marker was made", async () => {
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, SECOND, { prompt: "login" }),
      );
      await reauthenticate(env, await sessionIdOf(cookie), "google");
      gotCode(await follow(replay, cookie));
    });

    it("shows a third-party client's consent after the proof, with the marker kept in its form", async () => {
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, SECOND, { prompt: "login" }, "docs-access"),
      );
      at(2 * SECOND);
      await reauthenticate(env, await sessionIdOf(cookie), "password");
      const page = await follow(replay, cookie);
      expect(page.status).toBe(200);
      expect(await page.text()).toContain("pawl_reauth");
    });
  });

  describe("a marker that cannot be trusted", () => {
    async function proved() {
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, SECOND, { prompt: "login" }),
      );
      at(2 * SECOND);
      await reauthenticate(env, await sessionIdOf(cookie), "password");
      return { cookie, replay };
    }

    it("is the control: the same proof and the real marker give a code", async () => {
      const { cookie, replay } = await proved();
      gotCode(await follow(replay, cookie));
    });

    it("asks again when the tag is touched", async () => {
      const { cookie, replay } = await proved();
      const marker = replay.searchParams.get("pawl_reauth") ?? "";
      const flipped = `${marker.slice(0, -1)}${marker.endsWith("A") ? "B" : "A"}`;
      askAgain(await follow(withParam(replay, "pawl_reauth", flipped), cookie));
    });

    it("asks again when the time in it is moved back, which would make an old proof do", async () => {
      const { cookie, replay } = await proved();
      const [, tag] = (replay.searchParams.get("pawl_reauth") ?? "").split(".");
      askAgain(
        await follow(withParam(replay, "pawl_reauth", `1.${tag}`), cookie),
      );
    });

    it("asks again when it is cut off, made up or empty", async () => {
      const { cookie, replay } = await proved();
      for (const value of [null, "", "garbage", "1234.", ".abc"]) {
        askAgain(await follow(withParam(replay, "pawl_reauth", value), cookie));
      }
    });

    it("asks again when it is held up for another request, whichever field differs", async () => {
      const { cookie, replay } = await proved();
      for (const [name, value] of [
        ["state", "s-2"],
        ["nonce", "n-2"],
        ["scope", "openid"],
        ["prompt", "login consent"],
        ["max_age", "0"],
      ] as const) {
        const other = await follow(withParam(replay, name, value), cookie);
        askAgain(other);
      }
    });

    it("asks again when it is held up for another client", async () => {
      const { cookie, replay } = await proved();
      const other = new URLSearchParams(
        authorizeQuery("spa", { prompt: "login" }),
      );
      other.set("pawl_reauth", replay.searchParams.get("pawl_reauth") ?? "");
      askAgain(
        await call(`/oauth/authorize?${other}`, { headers: { cookie } }),
      );
    });

    it("asks again once the marker is more than ten minutes old, the sign-in being later still", async () => {
      const { cookie, replay } = await proved();
      at(SECOND + 10 * MINUTE);
      gotCode(await follow(replay, cookie));
      at(SECOND + 10 * MINUTE + 1);
      askAgain(await follow(replay, cookie));
    });

    it("asks again under another secret, as after a secret is changed", async () => {
      const { cookie, replay } = await proved();
      askAgain(
        await call(
          replay.pathname + replay.search,
          { headers: { cookie } },
          { IP_HASH_SECRET: "another-secret" },
        ),
      );
    });

    it("ignores a marker on a request that wanted nothing fresh", async () => {
      const cookie = await cookieFor();
      const response = await authorizeAt(cookie, SECOND, {
        pawl_reauth: `${START}.${"A".repeat(43)}`,
      });
      gotCode(response);
    });

    it("answers a request for prompt=none with login_required and never a marker, though the proof is fresh", async () => {
      const { cookie, replay } = await proved();
      const none = withParam(
        withParam(replay, "prompt", "none"),
        "max_age",
        "0",
      );
      const response = await follow(none, cookie);
      expect(location(response).searchParams.get("error")).toBe(
        "login_required",
      );
      expect(location(response).searchParams.has("code")).toBe(false);
      expect(location(response).origin + location(response).pathname).toBe(
        DES_CB,
      );
    });

    it("never counts a proof made in the same millisecond as enough for max_age=0", async () => {
      const cookie = await cookieFor();
      askAgain(await authorizeAt(cookie, 0, { max_age: "0" }));
    });
  });

  describe("the consent that follows", () => {
    async function asked() {
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, SECOND, { prompt: "login" }, "docs-access"),
      );
      at(2 * SECOND);
      await reauthenticate(env, await sessionIdOf(cookie), "password");
      const page = await follow(replay, cookie);
      const html = await page.text();
      const request = /name="request" value="([^"]*)"/u
        .exec(html)?.[1]
        ?.replaceAll("&amp;", "&");
      expect(request).toContain("pawl_reauth=");
      return { cookie, request: request ?? "" };
    }

    function allow(cookie: string, request: string) {
      return call("/oauth/consent", {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          origin: ISSUER,
          cookie,
        },
        body: new URLSearchParams({ request, decision: "allow" }).toString(),
      });
    }

    it("gives a code while the marker holds", async () => {
      const { cookie, request } = await asked();
      at(5 * MINUTE);
      gotCode(await allow(cookie, request), "docs-access");
    });

    it("gives a code once for the form's marker, then sends the person to sign in again", async () => {
      const { cookie, request } = await asked();
      gotCode(await allow(cookie, request), "docs-access");
      const response = await allow(cookie, request);
      expect(response.status).toBe(303);
      expect(location(response).searchParams.get("reauth")).toBe("1");
      expect(location(response).searchParams.has("code")).toBe(false);
      expect(
        db.sqlite.prepare("SELECT COUNT(*) AS n FROM oauth_codes").get(),
      ).toEqual({ n: 1 });
    });

    it("sends the person to sign in again when the page was left open past the marker", async () => {
      const { cookie, request } = await asked();
      at(SECOND + 10 * MINUTE + 1);
      const response = await allow(cookie, request);
      expect(response.status).toBe(303);
      expect(location(response).searchParams.get("reauth")).toBe("1");
      expect(location(response).searchParams.has("code")).toBe(false);
      expect(
        db.sqlite.prepare("SELECT COUNT(*) AS n FROM oauth_codes").get(),
      ).toEqual({
        n: 0,
      });
    });

    it("sends the person to sign in again when the request names no marker at all", async () => {
      const { cookie, request } = await asked();
      const bare = new URLSearchParams(request);
      bare.delete("pawl_reauth");
      const response = await allow(cookie, bare.toString());
      expect(response.status).toBe(303);
      expect(location(response).searchParams.get("reauth")).toBe("1");
      expect(
        db.sqlite.prepare("SELECT COUNT(*) AS n FROM oauth_codes").get(),
      ).toEqual({
        n: 0,
      });
    });

    it("sends the person to sign in again when the session is older than max_age", async () => {
      at(0);
      const cookie = await cookieFor();
      at(3 * MINUTE);
      const response = await allow(
        cookie,
        authorizeQuery("docs-access", { max_age: "60" }),
      );
      expect(response.status).toBe(303);
      expect(location(response).searchParams.get("reauth")).toBe("1");
    });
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

    it("sends the person to sign in again, with the marker, once the session is older", async () => {
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, 30 * SECOND + 1, { max_age: "30" }),
      );
      expect(replay.searchParams.get("max_age")).toBe("30");
    });

    it("asks for a sign-in a person of three minutes ago did not make, for max_age=60", async () => {
      at(0);
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, 3 * MINUTE, { max_age: "60" }),
      );
      at(3 * MINUTE + SECOND);
      askAgain(await follow(replay, cookie));

      at(3 * MINUTE + 2 * SECOND);
      await reauthenticate(env, await sessionIdOf(cookie), "code");
      gotCode(await follow(replay, cookie));
    });

    it("means a fresh sign-in for max_age=0", async () => {
      const cookie = await cookieFor();
      const { replay } = askAgain(
        await authorizeAt(cookie, 1, { max_age: "0" }),
      );
      at(SECOND);
      askAgain(await follow(replay, cookie));
      at(2 * SECOND);
      await reauthenticate(env, await sessionIdOf(cookie), "password");
      gotCode(await follow(replay, cookie));
    });

    it("counts from when the session last proved who it is, not from its last use", async () => {
      const cookie = await cookieFor();
      const used = await authorizeAt(cookie, 20 * SECOND, { max_age: "60" });
      expect(location(used).searchParams.get("code")).toBeTruthy();
      askAgain(await authorizeAt(cookie, 70 * SECOND, { max_age: "60" }));
    });

    it("answers prompt=none with login_required to the client, signed in or not, whatever the age", async () => {
      const cookie = await cookieFor();
      const stale = await authorizeAt(cookie, 70 * SECOND, {
        max_age: "60",
        prompt: "none",
      });
      const signedOut = await call(
        `/oauth/authorize?${authorizeQuery("notes", { max_age: "60", prompt: "none" })}`,
      );
      for (const response of [stale, signedOut]) {
        const target = location(response);
        expect(target.origin + target.pathname).toBe(DES_CB);
        expect(target.searchParams.get("error")).toBe("login_required");
        expect(target.searchParams.get("iss")).toBe(ISSUER);
        expect(target.searchParams.get("state")).toBe("s-1");
        expect(target.searchParams.has("code")).toBe(false);
      }
    });

    it("sends a signed-out person with a generous max_age to sign in and gives them a code after", async () => {
      at(0);
      const { replay } = askAgain(
        await call(
          `/oauth/authorize?${authorizeQuery("notes", { max_age: "3600" })}`,
        ),
      );
      at(SECOND);
      gotCode(await follow(replay, await cookieFor()));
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

  async function rsaKey(): Promise<string> {
    const pair = (await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    )) as CryptoKeyPair;
    const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
    return btoa(String.fromCharCode(...new Uint8Array(pkcs8 as ArrayBuffer)));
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

    it("is accepted from Pawl's own origin, and says the key is released", async () => {
      const cookie = await cookieFor();
      const response = await postLogout(cookie, { client_id: "notes" });
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
      expect(await alive(cookie)).toBe(false);
      await expectReleased(response, null);
    });

    it("ends this browser's Pawl session and plays the release, then returns to the address the client registered", async () => {
      const cookie = await cookieFor();
      const response = await postLogout(cookie, {
        client_id: "notes",
        post_logout_redirect_uri: DES_BYE,
      });
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
      expect(await getSession(env, tokenOf(cookie))).toBeNull();
      const body = await expectReleased(response, DES_BYE);
      expect(body).toContain("Back to Notes…");
    });

    it("hands the state back on the return address", async () => {
      const response = await postLogout(await cookieFor(), {
        client_id: "notes",
        post_logout_redirect_uri: DES_BYE,
        state: "a b&c=d",
      });
      const target = new URL(
        refreshOf(await response.text()) ?? "https://missing.test/",
      );
      expect(`${target.origin}${target.pathname}`).toBe(DES_BYE);
      expect(target.searchParams.get("state")).toBe("a b&c=d");
    });

    it("offers to sign in again, still signing out, rather than go to an address the client never registered", async () => {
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
        await expectReleased(response, null);
        expect(await alive(cookie), uri).toBe(false);
      }
    });

    it("offers to sign in again when the client is unknown or none is named", async () => {
      for (const form of [
        { client_id: "nobody", post_logout_redirect_uri: DES_BYE } as Record<
          string,
          string
        >,
        { post_logout_redirect_uri: DES_BYE },
      ]) {
        await expectReleased(await postLogout(await cookieFor(), form), null);
      }
    });

    it("finds the client in a valid id_token_hint when client_id is left out", async () => {
      const cookie = await cookieFor();
      const hint = await idTokenFor("notes", cookie);
      const response = await postLogout(cookie, {
        id_token_hint: hint,
        post_logout_redirect_uri: DES_BYE,
      });
      await expectReleased(response, DES_BYE);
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
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
      await expectReleased(response, null);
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
        await expectReleased(response, null);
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

    it.each([
      ["B", "A"],
      ["A", "B"],
    ] as const)(
      "reads an id_token_hint signed by the older key of a mixed ring (signer %s, hint from %s)",
      async (signer, older) => {
        const secrets = { A: signingKey, B: await rsaKey() };
        env = { ...env, OIDC_KEY_B: secrets.B } as Env;
        db.sqlite
          .prepare("UPDATE settings SET value = ? WHERE key = 'signing_slot'")
          .run(signer);
        const hintKey = await importSigningKey(secrets[older]);
        expect(hintKey.jwk.alg).not.toBe((await loadSigningKey(env)).jwk.alg);
        const cookie = await cookieFor();
        const response = await logoutGet(cookie, {
          id_token_hint: await mintedHint(cookie, {}, undefined, hintKey),
          post_logout_redirect_uri: DES_BYE,
        });
        expect(response.status).toBe(302);
        expect(await alive(cookie)).toBe(false);
      },
    );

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

    it("asks first with only hashed scripts, and cannot be made to run one by what the request carries", async () => {
      const cookie = await cookieFor();
      const attack = '"><script>alert(1)</script>';
      const response = await logoutGet(cookie, {
        client_id: "notes",
        post_logout_redirect_uri: DES_BYE,
        state: attack,
      });
      const body = await expectAsksFirst(response, cookie);
      expect(body).not.toContain("<script>alert(1)");
      expect(body).toContain("&quot;&gt;&lt;script&gt;alert(1)");
      await expectScriptsHashed(response, body);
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
      expect(policy).toContain("font-src 'self'");
      expect(policy).not.toContain("evil.test");
    });

    it("lets the asking form reach Pawl alone, and takes Stay signed in to the registered address at once, or home when there is none", async () => {
      const cookie = await cookieFor();
      const response = await logoutGet(cookie, {
        client_id: "notes",
        post_logout_redirect_uri: DES_BYE,
        state: "keep",
      });
      expect(response.headers.get("content-security-policy")).toContain(
        "form-action 'self';",
      );
      const body = await response.text();
      expect(body).toContain('data-framing="A"');
      expect(body).toContain("SIGN OUT · NOTES ASKED");
      expect(body).toMatch(
        /data-cell="holder"[\s\S]*?data-value=""[^>]*>owner</u,
      );
      expect(body).toContain("OPEN · 7 DAYS");
      const stay =
        /<a[^>]*href="([^"]*)"[^>]*>(?:(?!<\/a>).)*Stay signed in/u.exec(
          body,
        )?.[1];
      expect(plain(stay ?? "")).toBe(`${DES_BYE}?state=keep`);
      const bare = await (await logoutGet(cookie, {})).text();
      expect(bare).toContain(`href="${ISSUER}/"`);
      expect(bare).toContain("Stay signed in");
      expect(await alive(cookie)).toBe(true);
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
      await expectReleased(await logoutGet(null, {}), null);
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
      await expectReleased(refused, null);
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
      await expectReleased(
        await postLogout(cookie, { client_id: "docs-access" }),
        null,
      );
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

describe("who may sign in to an app", () => {
  const TAG = "ACCESS · THIS APP IS NOT OPEN TO YOUR KEY";
  const HOOK = "https://team.cloudflareaccess.com/logout/back";
  const CONSENT_CSP = `default-src 'none'; script-src ${FIT_SCRIPT_HASH} ${CONSENT_SCRIPT_HASH}; style-src 'unsafe-inline'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self' https:; frame-ancestors 'none'; require-trusted-types-for 'script'`;

  function admit(
    client: ClientId,
    access: "everyone" | "owner" | "listed",
    emails: string[] = [],
  ): void {
    db.sqlite
      .prepare(
        "UPDATE oauth_clients SET access = ?, allowed_emails = ? WHERE id = ?",
      )
      .run(access, JSON.stringify(emails), client);
  }

  function grantsOf(client: string): number {
    return (
      db.sqlite
        .prepare(
          "SELECT COUNT(*) AS n FROM oauth_grants WHERE client_id = ? AND revoked_at IS NULL",
        )
        .get(client) as { n: number }
    ).n;
  }

  function refreshTokens(): number {
    return (
      db.sqlite
        .prepare("SELECT COUNT(*) AS n FROM oauth_refresh_tokens")
        .get() as { n: number }
    ).n;
  }

  async function refusedPage(
    response: Response,
    rule: "owner" | "listed",
  ): Promise<string> {
    expect(response.status).toBe(403);
    expect(response.headers.get("location")).toBeNull();
    expect(response.headers.get("content-type")).toContain("text/html");
    expect(response.headers.get("content-security-policy")).toBe(CONSENT_CSP);
    const body = await response.text();
    expect(body).toContain('data-page="refused"');
    expect(body).toContain(TAG);
    expect(body).toContain("Docs doesn&#x27;t let this key in.");
    expect(body).toContain(
      rule === "listed"
        ? "Its owner lets in only the people they listed. Nothing new was shared with Docs."
        : "Its owner lets in only the owner&#x27;s key. Nothing new was shared with Docs.",
    );
    expect(body).not.toContain("wants to know you");
    expect(body).not.toContain('action="/oauth/consent"');
    expect(codeCount()).toBe(0);
    await expectScriptsHashed(response, body);
    return body;
  }

  function switchPost(
    request: string,
    options: { origin?: string | null; cookie?: string } = {},
  ) {
    const origin = options.origin === undefined ? ISSUER : options.origin;
    return call("/oauth/switch", {
      method: "POST",
      headers: {
        "content-type": FORM,
        ...(origin === null ? {} : { origin }),
        ...(options.cookie ? { cookie: options.cookie } : {}),
      },
      body: new URLSearchParams({ request }).toString(),
    });
  }

  beforeEach(() => {
    seedUser(db, {
      id: "admin-1",
      email: "boss@product.test",
      username: "boss",
      role: "ADMIN",
    });
    seedUser(db, { id: "user-3", email: "ana@team.test", username: "ana" });
  });

  describe("at /oauth/authorize", () => {
    it("shows a person the rule refuses Pawl's own page at 403, with no consent and no code, naming who they are and the app and no other", async () => {
      admit("docs-access", "listed", ["ana@team.test"]);
      const body = await refusedPage(
        await signedInAuthorize("docs-access"),
        "listed",
      );
      expect(body).toContain(">signed in as<");
      expect(body).toContain(">owner · owner@product.test<");
      expect(body).toContain(">app<");
      expect(body).toContain(">Docs · cloudflareaccess.com<");
      expect(body).toContain(">Use another key<");
      expect(body).toContain(">Back to Docs<");
      expect(body).not.toContain("Notes");
      expect(grantsOf("docs-access")).toBe(0);
    });

    it("says the owner rule in its own words", async () => {
      admit("docs-access", "owner");
      await refusedPage(await signedInAuthorize("docs-access"), "owner");
    });

    it("lets the owner in under the owner rule, to the consent page for a client that asks", async () => {
      admit("docs-access", "owner");
      const response = await signedInAuthorize("docs-access", {}, "admin-1");
      expect(response.status).toBe(200);
      expect(await response.text()).toContain("Docs wants to know you.");
    });

    it("holds a first-party client to the rule too, with no code", async () => {
      admit("notes", "owner");
      const refused = await signedInAuthorize("notes");
      expect(refused.status).toBe(403);
      expect(await refused.text()).toContain('data-page="refused"');
      expect(codeCount()).toBe(0);
      const admitted = await signedInAuthorize("notes", {}, "admin-1");
      expect(admitted.status).toBe(302);
      expect(location(admitted).searchParams.get("code")).toBeTruthy();
    });

    it("lets in a verified exact address and a verified address at a listed domain, and refuses a subdomain and a lookalike", async () => {
      admit("docs-access", "listed", ["owner@product.test", "@team.test"]);
      for (const user of ["user-1", "user-3"]) {
        const response = await signedInAuthorize("docs-access", {}, user);
        expect(response.status, user).toBe(200);
        expect(await response.text()).toContain("Docs wants to know you.");
      }
      for (const email of [
        "x@sub.team.test",
        "x@team.test.evil.test",
        "x@evilteam.test",
        "owner2@product.test",
      ]) {
        db.sqlite
          .prepare("UPDATE users SET email = ? WHERE id = 'user-3'")
          .run(email);
        const response = await signedInAuthorize("docs-access", {}, "user-3");
        expect(response.status, email).toBe(403);
      }
    });

    it("never lets in an unverified address, even one that equals an entry", async () => {
      admit("docs-access", "listed", ["new@product.test"]);
      const response = await signedInAuthorize("docs-access", {}, "user-2");
      expect(response.status).toBe(403);
      expect(await response.text()).toContain('data-page="refused"');
      admit("docs-access", "listed", ["@product.test"]);
      expect(
        (await signedInAuthorize("docs-access", {}, "user-2")).status,
      ).toBe(403);
    });

    it("reads the address from the account each time: a listed person who changes it is out at once, on the cookie they already held", async () => {
      admit("docs-access", "listed", ["owner@product.test"]);
      const cookie = await cookieFor();
      const query = `/oauth/authorize?${authorizeQuery("docs-access")}`;
      expect((await call(query, { headers: { cookie } })).status).toBe(200);
      db.sqlite
        .prepare(
          "UPDATE users SET email = 'moved@product.test' WHERE id = 'user-1'",
        )
        .run();
      const refused = await call(query, { headers: { cookie } });
      expect(refused.status).toBe(403);
      const body = await refused.text();
      expect(body).toContain("owner · moved@product.test");
      db.sqlite
        .prepare(
          "UPDATE users SET email = 'owner@product.test', email_verified_at = NULL WHERE id = 'user-1'",
        )
        .run();
      expect((await call(query, { headers: { cookie } })).status).toBe(403);
    });

    it("reads the role from the account each time too", async () => {
      admit("docs-access", "owner");
      const cookie = await cookieFor("admin-1");
      const query = `/oauth/authorize?${authorizeQuery("docs-access")}`;
      expect((await call(query, { headers: { cookie } })).status).toBe(200);
      db.sqlite
        .prepare("UPDATE users SET role = 'USER' WHERE id = 'admin-1'")
        .run();
      expect((await call(query, { headers: { cookie } })).status).toBe(403);
    });

    it("answers a refused person access_denied at once with prompt=none, with the state and iss, and no page", async () => {
      admit("docs-access", "owner");
      const response = await signedInAuthorize("docs-access", {
        prompt: "none",
      });
      expect(response.status).toBe(302);
      const target = location(response);
      expect(target.origin + target.pathname).toBe(ACCESS_CB);
      expect(target.searchParams.get("error")).toBe("access_denied");
      expect(target.searchParams.get("state")).toBe("s-1");
      expect(target.searchParams.get("iss")).toBe(ISSUER);
      expect(target.searchParams.has("code")).toBe(false);
      expect(codeCount()).toBe(0);
    });

    it("still answers login_required to a signed-out prompt=none, before any rule", async () => {
      admit("docs-access", "owner");
      const response = await call(
        `/oauth/authorize?${authorizeQuery("docs-access", { prompt: "none" })}`,
      );
      expect(location(response).searchParams.get("error")).toBe(
        "login_required",
      );
    });

    it("asks for the fresh sign-in first, and refuses only after it", async () => {
      admit("docs-access", "owner");
      const response = await signedInAuthorize("docs-access", {
        prompt: "login",
      });
      expect(response.status).toBe(302);
      expect(location(response).searchParams.get("reauth")).toBe("1");
    });

    it("leaves a client that lets everyone in exactly as it was", async () => {
      const page = await signedInAuthorize("docs-access");
      expect(page.status).toBe(200);
      expect(await page.text()).toContain("Docs wants to know you.");
      const code = await signedInAuthorize("notes");
      expect(location(code).searchParams.get("code")).toBeTruthy();
      expect(
        (await signedInAuthorize("docs-access", { prompt: "none" })).status,
      ).toBe(302);
    });

    it("makes the same answer by POST", async () => {
      admit("docs-access", "owner");
      const response = await postAuthorize(authorizeQuery("docs-access"), {
        cookie: await cookieFor(),
      });
      await refusedPage(response, "owner");
    });
  });

  describe("at /oauth/consent", () => {
    it("grants nothing and issues no code when a refused person presses Allow", async () => {
      admit("docs-access", "owner");
      const body = await refusedPage(
        await consent("docs-access", "allow"),
        "owner",
      );
      expect(body).toContain(">Back to Docs<");
      expect(grantsOf("docs-access")).toBe(0);
    });

    it("holds a first-party client to it as well", async () => {
      admit("notes", "listed", ["ana@team.test"]);
      const response = await consent("notes", "allow");
      expect(response.status).toBe(403);
      expect(codeCount()).toBe(0);
      expect(grantsOf("notes")).toBe(0);
    });

    it("lets a listed person through to a code", async () => {
      admit("docs-access", "listed", ["owner@product.test"]);
      const response = await consent("docs-access", "allow");
      expect(response.status).toBe(302);
      expect(location(response).searchParams.get("code")).toBeTruthy();
    });

    it("still takes Deny and Switch from a refused person", async () => {
      admit("docs-access", "owner");
      const denied = await consent("docs-access", "deny");
      expect(location(denied).searchParams.get("error")).toBe("access_denied");

      const switched = await consent("docs-access", "switch");
      expect(switched.status).toBe(303);
      expect(switched.headers.get("set-cookie")).toContain("Max-Age=0");
      const target = location(switched);
      expect(target.origin + target.pathname).toBe(`${ISSUER}/`);
      const returnTo = new URL(target.searchParams.get("returnTo") ?? "");
      expect(returnTo.pathname).toBe("/oauth/authorize");
      expect(returnTo.searchParams.get("client_id")).toBe("docs-access");
      expect(grantsOf("docs-access")).toBe(0);
      expect(codeCount()).toBe(0);
    });
  });

  describe("at the token endpoint, for a code", () => {
    it("refuses a code redeemed after the rule tightened, with invalid_grant, and revokes the grant", async () => {
      const code = await codeFor("docs-access");
      expect(grantsOf("docs-access")).toBe(1);
      admit("docs-access", "listed", ["ana@team.test"]);
      const response = await exchange({ client: "docs-access", code });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_grant" });
      expect(grantsOf("docs-access")).toBe(0);
      expect(await grantRevoked()).toBe(true);
    });

    it("makes no grant for a first-party client's person the rule refuses", async () => {
      const code = await codeFor("notes");
      admit("notes", "owner");
      const response = await exchange({ client: "notes", code });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_grant" });
      expect(grantsOf("notes")).toBe(0);
    });

    it("refuses once the address is no longer the one that was listed, or no longer verified", async () => {
      admit("docs-access", "listed", ["owner@product.test"]);
      const code = await codeFor("docs-access");
      db.sqlite
        .prepare(
          "UPDATE users SET email = 'moved@product.test' WHERE id = 'user-1'",
        )
        .run();
      expect(
        (await (
          await exchange({ client: "docs-access", code })
        ).json()) as unknown,
      ).toEqual({ error: "invalid_grant" });
      expect(grantsOf("docs-access")).toBe(0);

      db.sqlite
        .prepare(
          "UPDATE users SET email = 'owner@product.test', email_verified_at = NULL WHERE id = 'user-1'",
        )
        .run();
      const second = await consent("docs-access", "allow");
      expect(second.status).toBe(403);
    });

    it("gives the code to the person the rule lets in, and the same tokens as before", async () => {
      admit("docs-access", "listed", ["@product.test"]);
      const response = await exchange({ client: "docs-access" });
      expect(response.status).toBe(200);
      const body = (await response.json()) as Record<string, string>;
      expect(payloadOf(body.id_token ?? "")).toMatchObject({
        aud: "docs-access",
        email: "owner@product.test",
      });
      expect(typeof body.refresh_token).toBe("string");
    });
  });

  describe("at the token endpoint, for a refresh", () => {
    async function tokens(userId = "user-1") {
      const code = await codeFor("docs-access", userId);
      return (await (
        await exchange({ client: "docs-access", code })
      ).json()) as { refresh_token: string; access_token: string };
    }

    it("refuses a refresh after the rule tightened, with invalid_grant, revokes the grant and drops its refresh tokens", async () => {
      const { refresh_token } = await tokens();
      expect(refreshTokens()).toBe(1);
      admit("docs-access", "owner");
      const response = await refreshResponse(refresh_token);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_grant" });
      expect(await grantRevoked()).toBe(true);
      expect(refreshTokens()).toBe(0);
    });

    it("refuses an owner's refresh once they are no longer an ADMIN", async () => {
      admit("docs-access", "owner");
      const { refresh_token } = await tokens("admin-1");
      const ok = await refreshResponse(refresh_token);
      expect(ok.status).toBe(200);
      const next = ((await ok.json()) as { refresh_token: string })
        .refresh_token;
      db.sqlite
        .prepare("UPDATE users SET role = 'USER' WHERE id = 'admin-1'")
        .run();
      const response = await refreshResponse(next);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_grant" });
      expect(await findGrant(env, "admin-1", "docs-access")).toBeNull();
    });

    it("refuses once the listed person's address changed or lost its verification", async () => {
      admit("docs-access", "listed", ["owner@product.test"]);
      const { refresh_token } = await tokens();
      db.sqlite
        .prepare(
          "UPDATE users SET email_verified_at = NULL WHERE id = 'user-1'",
        )
        .run();
      const response = await refreshResponse(refresh_token);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: "invalid_grant" });
      expect(await grantRevoked()).toBe(true);
    });

    it("keeps refreshing for a person the rule lets in", async () => {
      admit("docs-access", "listed", ["owner@product.test"]);
      const { refresh_token } = await tokens();
      expect((await refreshResponse(refresh_token)).status).toBe(200);
    });
  });

  describe("at /oauth/userinfo", () => {
    async function accessToken(): Promise<string> {
      const body = (await (
        await exchange({ client: "docs-access" })
      ).json()) as { access_token: string };
      return body.access_token;
    }

    function userinfo(token: string) {
      return call("/oauth/userinfo", {
        headers: { authorization: `Bearer ${token}` },
      });
    }

    it("answers 401 invalid_token to a token whose person the rule no longer lets in, and answers again if it lets them back", async () => {
      const token = await accessToken();
      expect((await userinfo(token)).status).toBe(200);
      admit("docs-access", "owner");
      const refused = await userinfo(token);
      expect(refused.status).toBe(401);
      expect(refused.headers.get("www-authenticate")).toContain(
        'error="invalid_token"',
      );
      expect(await refused.json()).toEqual({ error: "invalid_token" });
      admit("docs-access", "everyone");
      expect((await userinfo(token)).status).toBe(200);
    });

    it("reads the address and verification live", async () => {
      admit("docs-access", "listed", ["owner@product.test"]);
      const token = await accessToken();
      expect((await userinfo(token)).status).toBe(200);
      db.sqlite
        .prepare(
          "UPDATE users SET email_verified_at = NULL WHERE id = 'user-1'",
        )
        .run();
      expect((await userinfo(token)).status).toBe(401);
      db.sqlite
        .prepare(
          "UPDATE users SET email_verified_at = '2026-10-08T00:00:00.000Z', email = 'moved@product.test' WHERE id = 'user-1'",
        )
        .run();
      expect((await userinfo(token)).status).toBe(401);
    });

    it("follows the role live for the owner rule", async () => {
      admit("docs-access", "owner");
      const code = await codeFor("docs-access", "admin-1");
      const body = (await (
        await exchange({ client: "docs-access", code })
      ).json()) as { access_token: string };
      expect((await userinfo(body.access_token)).status).toBe(200);
      db.sqlite
        .prepare("UPDATE users SET role = 'USER' WHERE id = 'admin-1'")
        .run();
      expect((await userinfo(body.access_token)).status).toBe(401);
    });

    it("still answers a cross-origin caller of a public client as before", async () => {
      const code = await codeFor("spa");
      const response = await exchange({ client: "spa", code, secret: null });
      expect(response.status).toBe(200);
      const { access_token } = (await response.json()) as {
        access_token: string;
      };
      const answer = await call("/oauth/userinfo", {
        headers: {
          authorization: `Bearer ${access_token}`,
          origin: SPA_CB.slice(0, -3),
        },
      });
      expect(answer.status).toBe(200);
      expect(answer.headers.get("access-control-allow-origin")).toBe(
        SPA_CB.slice(0, -3),
      );
    });
  });

  describe("at /oauth/switch", () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it("ends the session as sign-out does and sends the person to sign in again for the same request", async () => {
      const cookie = await cookieFor();
      const query = authorizeQuery("docs-access");
      const response = await switchPost(query, { cookie });
      expect(response.status).toBe(303);
      expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
      const target = location(response);
      expect(target.origin + target.pathname).toBe(`${ISSUER}/`);
      const returnTo = new URL(target.searchParams.get("returnTo") ?? "");
      expect(returnTo.pathname).toBe("/oauth/authorize");
      expect(returnTo.search.slice(1)).toBe(query);
      expect(
        await getSession(env, cookie.slice(`${SESSION_COOKIE}=`.length)),
      ).toBeNull();
    });

    it("tells the apps that asked to be told, like sign-out", async () => {
      const calls: string[] = [];
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: unknown) => {
          calls.push(String(input));
          return new Response(null, { status: 200 });
        }),
      );
      db.sqlite
        .prepare(
          "UPDATE oauth_clients SET backchannel_logout_uri = ? WHERE id = 'docs-access'",
        )
        .run(HOOK);
      await consent("docs-access", "allow");
      const cookie = await cookieFor();
      const signedIn = await call(
        `/oauth/authorize?${authorizeQuery("docs-access")}`,
        { headers: { cookie } },
      );
      const code = location(signedIn).searchParams.get("code") ?? "";
      expect((await exchange({ client: "docs-access", code })).status).toBe(
        200,
      );
      admit("docs-access", "owner");
      const response = await switchPost(authorizeQuery("docs-access"), {
        cookie,
      });
      expect(response.status).toBe(303);
      await Promise.allSettled(pending);
      expect(calls).toEqual([HOOK]);
    });

    it("keeps the fresh sign-in the app asked for", async () => {
      const response = await switchPost(
        authorizeQuery("docs-access", { prompt: "login" }),
        { cookie: await cookieFor() },
      );
      const target = location(response);
      expect(target.searchParams.get("reauth")).toBe("1");
      const returnTo = new URL(target.searchParams.get("returnTo") ?? "");
      expect(returnTo.searchParams.get("prompt")).toBe("login");
      expect(returnTo.searchParams.get("pawl_reauth")).toMatch(/\S{20,}/u);
    });

    it("takes Pawl's own origin only, like consent, and ends nothing for another", async () => {
      const cookie = await cookieFor();
      for (const origin of ["https://evil.test", null, "null"]) {
        const response = await switchPost(authorizeQuery("docs-access"), {
          cookie,
          origin,
        });
        expect(response.status, String(origin)).toBe(403);
      }
      expect(
        await getSession(env, cookie.slice(`${SESSION_COOKIE}=`.length)),
      ).not.toBeNull();
    });

    it("validates the request it carries from scratch", async () => {
      const response = await switchPost(
        authorizeQuery("docs-access", { redirect_uri: "https://evil.test/cb" }),
        { cookie: await cookieFor() },
      );
      await expectBadRequestPage(response, "evil");
    });

    it("sends a person without a session to sign in, with nothing to end", async () => {
      const response = await switchPost(authorizeQuery("docs-access"));
      expect(response.status).toBe(303);
      expect(location(response).origin).toBe(ISSUER);
    });

    it("is what the refused page's button posts", async () => {
      admit("docs-access", "owner");
      const cookie = await cookieFor();
      const page = await (
        await call(`/oauth/authorize?${authorizeQuery("docs-access")}`, {
          headers: { cookie },
        })
      ).text();
      const form = /<form[^>]*>/u.exec(page)?.[0] ?? "";
      expect(form).toContain('method="post"');
      expect(form).toContain('action="/oauth/switch"');
      const carried =
        /<input type="hidden" name="request" value="([^"]*)"/u.exec(page)?.[1];
      expect(plain(carried ?? "")).toBe(authorizeQuery("docs-access"));
      expect((await switchPost(plain(carried ?? ""), { cookie })).status).toBe(
        303,
      );
    });

    it("is what Back to the app links to: access_denied with the state, no code", async () => {
      admit("docs-access", "owner");
      const page = await (await signedInAuthorize("docs-access")).text();
      const back =
        /<a[^>]*href="([^"]*)"[^>]*>(?:(?!<\/a>).)*Back to Docs/u.exec(
          page,
        )?.[1];
      const target = new URL(plain(back ?? ""));
      expect(target.origin + target.pathname).toBe(ACCESS_CB);
      expect(target.searchParams.get("error")).toBe("access_denied");
      expect(target.searchParams.get("state")).toBe("s-1");
      expect(target.searchParams.get("iss")).toBe(ISSUER);
      expect(target.searchParams.has("code")).toBe(false);
    });
  });
});

describe("an app that requires a passkey", () => {
  function requirePasskey(client: ClientId, on = true): void {
    db.sqlite
      .prepare("UPDATE oauth_clients SET require_passkey = ? WHERE id = ?")
      .run(on ? 1 : 0, client);
  }

  function provedBy(method: string, userId = "user-1"): void {
    db.sqlite
      .prepare("UPDATE sessions SET confirmed_by = ? WHERE user_id = ?")
      .run(method, userId);
  }

  async function authorizeAs(
    method: string,
    client: ClientId = "notes",
    params: Params = {},
  ) {
    const cookie = await cookieFor();
    provedBy(method);
    return call(`/oauth/authorize?${authorizeQuery(client, params)}`, {
      headers: { cookie },
    });
  }

  function grantsOf(client: string): number {
    return (
      db.sqlite
        .prepare(
          "SELECT COUNT(*) AS n FROM oauth_grants WHERE client_id = ? AND revoked_at IS NULL",
        )
        .get(client) as { n: number }
    ).n;
  }

  it("sends a session that came by email code, password, Google or GitHub to confirm with a passkey, and issues no code", async () => {
    requirePasskey("notes");
    for (const method of ["code", "password", "google", "github"]) {
      const response = await authorizeAs(method);
      expect(response.status, method).toBe(302);
      const target = location(response);
      expect(target.origin + target.pathname).toBe(`${ISSUER}/`);
      expect(target.searchParams.get("passkey")).toBe("1");
      expect(target.searchParams.get("reauth")).toBe("1");
      const returnTo = new URL(target.searchParams.get("returnTo") ?? "");
      expect(returnTo.pathname).toBe("/oauth/authorize");
      expect(returnTo.searchParams.get("client_id")).toBe("notes");
    }
    expect(codeCount()).toBe(0);
  });

  it("gives a session confirmed by a passkey its code", async () => {
    requirePasskey("notes");
    const response = await authorizeAs("passkey");
    expect(response.status).toBe(302);
    expect(location(response).searchParams.get("code")).toBeTruthy();
  });

  it("asks a person who is not signed in for the passkey from the start", async () => {
    requirePasskey("notes");
    const response = await call(`/oauth/authorize?${authorizeQuery("notes")}`);
    const target = location(response);
    expect(target.searchParams.get("passkey")).toBe("1");
    expect(target.searchParams.get("reauth")).toBeNull();
  });

  it("answers prompt=none with login_required", async () => {
    requirePasskey("notes");
    const response = await authorizeAs("code", "notes", { prompt: "none" });
    expect(location(response).searchParams.get("error")).toBe("login_required");
  });

  it("asks nothing more of an app that does not require it", async () => {
    const response = await authorizeAs("code");
    expect(location(response).searchParams.get("code")).toBeTruthy();
    expect(location(response).searchParams.get("passkey")).toBeNull();
  });

  it("grants nothing when a session that came by code presses Allow", async () => {
    requirePasskey("docs-access");
    const cookie = await cookieFor();
    provedBy("code");
    const response = await call("/oauth/consent", {
      method: "POST",
      headers: { "content-type": FORM, origin: ISSUER, cookie },
      body: new URLSearchParams({
        request: authorizeQuery("docs-access"),
        decision: "allow",
      }).toString(),
    });
    expect(response.status).toBe(303);
    expect(location(response).searchParams.get("passkey")).toBe("1");
    expect(grantsOf("docs-access")).toBe(0);
    expect(codeCount()).toBe(0);
  });

  it("refuses a code redeemed after the app came to require a passkey", async () => {
    const code = await codeFor("notes");
    requirePasskey("notes");
    const response = await exchange({ client: "notes", code });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_grant" });
  });

  it("refuses a refresh once the app requires a passkey the session never gave, and keeps the grant", async () => {
    const code = await codeFor("docs-access");
    const { refresh_token } = (await (
      await exchange({ client: "docs-access", code })
    ).json()) as { refresh_token: string };
    requirePasskey("docs-access");
    const response = await refreshResponse(refresh_token);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "invalid_grant" });
    expect(grantsOf("docs-access")).toBe(1);
  });

  it("keeps refreshing for a session confirmed by a passkey", async () => {
    const code = await codeFor("docs-access");
    const { refresh_token } = (await (
      await exchange({ client: "docs-access", code })
    ).json()) as { refresh_token: string };
    requirePasskey("docs-access");
    provedBy("passkey");
    expect((await refreshResponse(refresh_token)).status).toBe(200);
  });
});
