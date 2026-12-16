import {
  createRemoteJWKSet,
  decodeJwt,
  jwtVerify,
  type JWTPayload,
  type JWTVerifyGetKey,
} from "jose";

interface Records {
  put(
    key: string,
    value: string,
    options?: { expirationTtl?: number },
  ): Promise<void>;
  get(key: string): Promise<string | null>;
  list(options: { prefix: string }): Promise<{ keys: { name: string }[] }>;
}

interface Env {
  PUBLIC_ORIGIN: string;
  ISSUER: string;
  CLIENT_ID: string;
  OUTSIDE_ID: string;
  SPA_ID: string;
  SECRET_ID: string;
  OWNER_ONLY_ID: string;
  LISTED_ID: string;
  PASSKEY_ID: string;
  CLIENT_SECRET: string;
  RECORDS: Records;
}

interface Discovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  userinfo_endpoint: string;
  jwks_uri: string;
  end_session_endpoint: string;
  code_challenge_methods_supported: string[];
  authorization_response_iss_parameter_supported: boolean;
}

interface Provider {
  document: Discovery;
  keys: JWTVerifyGetKey;
}

interface Kind {
  prefix: string;
  id: string;
  secret: string | null;
}

interface Tokens {
  id_token: string;
  access_token: string;
  refresh_token?: string;
  token_type: string;
  expires_in: number;
  scope: string;
}

const BACKCHANNEL_EVENT = "http://schemas.openid.net/event/backchannel-logout";
const RECORD_PREFIX = "logout:";
const ALGORITHMS = ["RS256", "ES256"];

let provider: Promise<Provider> | undefined;

function base64url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

function unbase64url(text: string): string {
  const base64 = text.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return new TextDecoder().decode(
    Uint8Array.from(atob(padded), (char) => char.charCodeAt(0)),
  );
}

function random(bytes = 24): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

function escaped(value: unknown): string {
  return String(value).replace(
    /[&<>"']/gu,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char] ?? char,
  );
}

function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html" },
  });
}

function kinds(env: Env): Kind[] {
  return [
    { prefix: "", id: env.CLIENT_ID, secret: null },
    { prefix: "/outside", id: env.OUTSIDE_ID, secret: null },
    { prefix: "/secret", id: env.SECRET_ID, secret: env.CLIENT_SECRET },
    { prefix: "/owner-only", id: env.OWNER_ONLY_ID, secret: null },
    { prefix: "/listed", id: env.LISTED_ID, secret: null },
    { prefix: "/passkey", id: env.PASSKEY_ID, secret: null },
  ];
}

async function discovered(env: Env): Promise<Provider> {
  provider ??= (async () => {
    const response = await fetch(
      new URL("/.well-known/openid-configuration", env.ISSUER),
    );
    if (!response.ok) throw new Error(`discovery ${response.status}`);
    const document = (await response.json()) as Discovery;
    if (document.issuer !== env.ISSUER) {
      throw new Error(`discovery names the issuer ${document.issuer}`);
    }
    if (!document.code_challenge_methods_supported.includes("S256")) {
      throw new Error("discovery offers no S256");
    }
    if (!document.authorization_response_iss_parameter_supported) {
      throw new Error("discovery does not promise iss in the response");
    }
    return {
      document,
      keys: createRemoteJWKSet(new URL(document.jwks_uri)),
    };
  })();
  try {
    return await provider;
  } catch (cause) {
    provider = undefined;
    throw cause;
  }
}

async function challengeOf(verifier: string): Promise<string> {
  return base64url(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
}

function cookieName(kind: Kind): string {
  return `rp${kind.prefix.replace("/", "-")}`;
}

function authorizeParams(
  url: URL,
  kind: Kind,
  fields: Record<string, string>,
): URLSearchParams {
  const params = new URLSearchParams({
    client_id: kind.id,
    redirect_uri: `${url.origin}${kind.prefix}/callback`,
    response_type: "code",
    scope: url.searchParams.get("scope") ?? "openid email profile",
    code_challenge_method: "S256",
    ...fields,
  });
  for (const name of ["prompt", "max_age", "login_hint"]) {
    const value = url.searchParams.get(name);
    if (value !== null) params.set(name, value);
  }
  return params;
}

async function login(request: Request, env: Env, kind: Kind) {
  const url = new URL(request.url);
  const { document } = await discovered(env);
  const verifier = random(32);
  const state = random();
  const nonce = random();
  const params = authorizeParams(url, kind, {
    state,
    nonce,
    code_challenge: await challengeOf(verifier),
  });
  const headers = new Headers({
    "set-cookie": `${cookieName(kind)}=${state}.${nonce}.${verifier}; Path=/; HttpOnly; SameSite=Lax`,
  });
  if (url.searchParams.get("method") === "post") {
    headers.set("content-type", "text/html");
    const fields = [...params]
      .map(
        ([name, value]) =>
          `<input type="hidden" name="${escaped(name)}" value="${escaped(value)}">`,
      )
      .join("");
    return new Response(
      `<form method="post" action="${escaped(document.authorization_endpoint)}">${fields}<button>continue</button></form><script>document.forms[0].submit()</script>`,
      { headers },
    );
  }
  headers.set(
    "location",
    `${document.authorization_endpoint}?${params.toString()}`,
  );
  return new Response(null, { status: 302, headers });
}

async function exchange(
  url: URL,
  kind: Kind,
  code: string,
  verifier: string,
  document: Discovery,
): Promise<Tokens> {
  const response = await fetch(document.token_endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...(kind.secret === null
        ? {}
        : { authorization: `Basic ${btoa(`${kind.id}:${kind.secret}`)}` }),
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: `${url.origin}${kind.prefix}/callback`,
      code_verifier: verifier,
      ...(kind.secret === null ? { client_id: kind.id } : {}),
    }),
  });
  if (!response.ok) throw new Error(`token endpoint ${response.status}`);
  return (await response.json()) as Tokens;
}

interface Checked {
  id: JWTPayload;
  access: JWTPayload;
  scope: string;
}

async function check(
  tokens: Tokens,
  kind: Kind,
  nonce: string,
  found: Provider,
): Promise<Checked> {
  const { document, keys } = found;
  const verify = {
    issuer: document.issuer,
    audience: kind.id,
    algorithms: ALGORITHMS,
  };
  const { payload: id } = await jwtVerify(tokens.id_token, keys, {
    ...verify,
    requiredClaims: ["sub", "iat", "exp", "sid", "auth_time"],
  });
  if (id.nonce !== nonce) throw new Error("nonce mismatch");
  if (typeof id.sid !== "string") throw new Error("no sid");
  const { payload: access } = await jwtVerify(tokens.access_token, keys, {
    ...verify,
    typ: "at+jwt",
    requiredClaims: ["sub", "iat", "exp", "client_id", "scope"],
  });
  if (access.client_id !== kind.id) throw new Error("access token client");
  if (access.sub !== id.sub) throw new Error("access token subject");
  if (access.sid !== undefined && access.sid !== id.sid) {
    throw new Error("access token sid");
  }
  if (tokens.token_type !== "Bearer") throw new Error("token type");
  const info = await fetch(document.userinfo_endpoint, {
    headers: { authorization: `Bearer ${tokens.access_token}` },
  });
  const profile = (await info.json()) as { sub?: string };
  if (!info.ok || profile.sub !== id.sub) throw new Error("userinfo subject");
  return { id, access, scope: tokens.scope };
}

function arrival(
  kind: Kind,
  tokens: Tokens,
  checked: Checked,
  issuer: string,
): Response {
  const { id, access } = checked;
  const shown: Record<string, unknown> = {
    sub: id.sub,
    aud: id.aud,
    role: access.role,
    email: id.email,
    sid: id.sid,
    iss: issuer,
    nonce: id.nonce,
    "auth-time": id.auth_time,
    scope: checked.scope,
    refresh: tokens.refresh_token ? "yes" : "no",
    "id-token": tokens.id_token,
    "access-token": tokens.access_token,
    "access-sid": access.sid,
    client: kind.id,
  };
  const rows = Object.entries(shown)
    .map(([name, value]) => `<p data-${name}>${escaped(value)}</p>`)
    .join("");
  return html(`<h1>signed in as ${escaped(id.preferred_username)}</h1>${rows}`);
}

async function callback(request: Request, env: Env, kind: Kind) {
  const url = new URL(request.url);
  const found = await discovered(env);
  const issuer = url.searchParams.get("iss");
  if (issuer !== found.document.issuer) return html("issuer mismatch", 400);
  const refused = url.searchParams.get("error");
  if (refused) {
    return html(
      `<h1>guest</h1><p data-error>${escaped(refused)}</p><p data-iss>${escaped(issuer)}</p>`,
    );
  }
  const saved = request.headers
    .get("cookie")
    ?.match(new RegExp(`(?:^|; )${cookieName(kind)}=([^;]+)`, "u"))?.[1];
  const [state, nonce, verifier] = (saved ?? "..").split(".");
  if (!state || url.searchParams.get("state") !== state) {
    return html("state mismatch", 400);
  }
  try {
    const tokens = await exchange(
      url,
      kind,
      url.searchParams.get("code") ?? "",
      verifier ?? "",
      found.document,
    );
    const checked = await check(tokens, kind, nonce ?? "", found);
    return arrival(kind, tokens, checked, issuer);
  } catch (cause) {
    return html(`<p data-refused>${escaped(String(cause))}</p>`, 502);
  }
}

async function verifySpa(request: Request, env: Env) {
  const body = (await request.json()) as {
    nonce: string;
    tokens: Tokens;
  };
  const kind: Kind = { prefix: "/spa", id: env.SPA_ID, secret: null };
  try {
    const checked = await check(
      body.tokens,
      kind,
      body.nonce,
      await discovered(env),
    );
    return Response.json({
      user: checked.id.preferred_username,
      sub: checked.id.sub,
      sid: checked.id.sid,
      aud: checked.id.aud,
    });
  } catch (cause) {
    return Response.json({ refused: String(cause) }, { status: 400 });
  }
}

function spaPage(env: Env, route: "login" | "callback"): Response {
  const config = JSON.stringify({ issuer: env.ISSUER, client: env.SPA_ID });
  const script =
    route === "login"
      ? `
const encode = (bytes) => btoa(String.fromCharCode(...bytes)).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
const random = (size) => encode(crypto.getRandomValues(new Uint8Array(size)));
const document_ = await (await fetch(config.issuer + "/.well-known/openid-configuration")).json();
const verifier = random(32);
const challenge = encode(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier))));
const state = random(16);
const nonce = random(16);
sessionStorage.setItem("spa", JSON.stringify({ state, nonce, verifier, token: document_.token_endpoint }));
const params = new URLSearchParams({ client_id: config.client, redirect_uri: location.origin + "/spa/callback", response_type: "code", scope: "openid email profile", state, nonce, code_challenge: challenge, code_challenge_method: "S256" });
const prompt = new URLSearchParams(location.search).get("prompt");
if (prompt) params.set("prompt", prompt);
location.assign(document_.authorization_endpoint + "?" + params);
`
      : `
const saved = JSON.parse(sessionStorage.getItem("spa"));
const query = new URLSearchParams(location.search);
const say = (tag, text) => { const node = document.createElement(tag); node.textContent = text; document.body.append(node); return node; };
if (query.get("error")) { say("h1", "guest"); say("p", query.get("error")).dataset.error = ""; }
else if (query.get("state") !== saved.state) say("p", "state mismatch");
else {
  let tokens = null;
  try {
    const response = await fetch(saved.token, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", code: query.get("code"), redirect_uri: location.origin + "/spa/callback", code_verifier: saved.verifier, client_id: config.client }) });
    tokens = await response.json();
  } catch (cause) { say("p", "browser exchange blocked: " + cause).dataset.blocked = ""; }
  if (tokens) {
    const verdict = await (await fetch("/spa/verify", { method: "POST", body: JSON.stringify({ nonce: saved.nonce, tokens }) })).json();
    if (verdict.refused) say("p", verdict.refused).dataset.refused = "";
    else { say("h1", "signed in as " + verdict.user).dataset.via = "browser"; say("p", verdict.sub).dataset.sub = ""; say("p", verdict.sid).dataset.sid = ""; say("p", tokens.access_token ? "yes" : "no").dataset.access = ""; }
  }
}
`;
  return html(
    `<script type="module">const config = ${config};${script}</script>`,
  );
}

function unverified(token: string): JWTPayload {
  try {
    return decodeJwt(token);
  } catch {
    return {};
  }
}

async function backchannel(request: Request, env: Env) {
  const form = new URLSearchParams(await request.text());
  const token = form.get("logout_token") ?? "";
  let record: Record<string, unknown>;
  try {
    const { document, keys } = await discovered(env);
    const { payload, protectedHeader } = await jwtVerify(token, keys, {
      issuer: document.issuer,
      audience: env.CLIENT_ID,
      algorithms: ALGORITHMS,
      typ: "logout+jwt",
      requiredClaims: ["iat", "exp", "jti", "sub", "sid", "events"],
    });
    const events = payload.events as Record<string, unknown>;
    const reason =
      events[BACKCHANNEL_EVENT] === undefined
        ? "no logout event"
        : "nonce" in payload
          ? "carries a nonce"
          : null;
    record = {
      valid: reason === null,
      reason,
      header: protectedHeader,
      claims: payload,
    };
  } catch (cause) {
    record = {
      valid: false,
      reason: String(cause),
      header: null,
      claims: unverified(token),
    };
  }
  const key = `${RECORD_PREFIX}${Date.now().toString().padStart(15, "0")}:${random(6)}`;
  await env.RECORDS.put(key, JSON.stringify({ ...record, receivedAt: key }), {
    expirationTtl: 3600,
  });
  return new Response(null, { status: record.valid ? 200 : 400 });
}

async function recorded(env: Env): Promise<unknown[]> {
  const { keys } = await env.RECORDS.list({ prefix: RECORD_PREFIX });
  const found = await Promise.all(
    keys.map(({ name }) => env.RECORDS.get(name)),
  );
  return found.filter((text) => text !== null).map((text) => JSON.parse(text));
}

async function signOutPage(url: URL, env: Env, post: boolean) {
  const { document } = await discovered(env);
  const action = escaped(document.end_session_endpoint);
  const fields = `<input type="hidden" name="client_id" value="${env.CLIENT_ID}"><input type="hidden" name="post_logout_redirect_uri" value="${url.origin}/">`;
  return html(
    post
      ? `<form method="post" action="${action}">${fields}<button>sign out</button></form><script>document.forms[0].submit()</script>`
      : `<form method="get" action="${action}">${fields}<button>sign out</button></form>`,
  );
}

async function fake(request: Request, path: string): Promise<Response> {
  if (path === "/token") {
    const form = new URLSearchParams(await request.text());
    return Response.json({ access_token: form.get("code") });
  }
  const bearer = /^Bearer (.+)$/u.exec(
    request.headers.get("authorization") ?? "",
  )?.[1];
  if (bearer === undefined) return new Response(null, { status: 401 });
  const profile = JSON.parse(unbase64url(bearer));
  return Response.json(
    path === "/emails"
      ? [{ email: profile.email, primary: true, verified: true }]
      : profile,
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    try {
      if (url.pathname === "/health") {
        return Response.json({ service: "fixture", status: "ok" });
      }
      if (url.pathname === "/backchannel" && request.method === "POST") {
        return await backchannel(request, env);
      }
      if (url.pathname === "/fixture/logout-tokens") {
        return Response.json(await recorded(env));
      }
      if (url.pathname === "/signout" || url.pathname === "/signout-post") {
        return await signOutPage(url, env, url.pathname === "/signout-post");
      }
      const faked = /^\/fake\/(?:google|github)(\/.+)$/u.exec(url.pathname);
      if (faked) return await fake(request, faked[1] ?? "");
      if (url.pathname === "/spa/verify" && request.method === "POST") {
        return await verifySpa(request, env);
      }
      if (url.pathname === "/spa/login" || url.pathname === "/spa/callback") {
        return spaPage(
          env,
          url.pathname === "/spa/login" ? "login" : "callback",
        );
      }
      const route =
        /^(\/outside|\/secret|\/owner-only|\/listed|\/passkey)?\/(login|callback)$/u.exec(
          url.pathname,
        );
      if (route) {
        const kind = kinds(env).find(
          (candidate) => candidate.prefix === (route[1] ?? ""),
        );
        if (kind) {
          return route[2] === "login"
            ? await login(request, env, kind)
            : await callback(request, env, kind);
        }
      }
      return html("<h1>fixture</h1>");
    } catch (cause) {
      return html(`<p data-fault>${escaped(String(cause))}</p>`, 500);
    }
  },
};
