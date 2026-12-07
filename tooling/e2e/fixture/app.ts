interface Env {
  APP_KEY: string;
  PUBLIC_ORIGIN: string;
  PROVIDER: string;
  CLIENT_ID: string;
  OUTSIDE_ID: string;
  SECRET_ID: string;
  CLIENT_SECRET: string;
}

interface Registered {
  id: string;
  secret: string | null;
}

interface Verified {
  header: Record<string, unknown>;
  claims: Record<string, unknown>;
}

interface LogoutRecord {
  valid: boolean;
  reason: string | null;
  typ: unknown;
  iss: unknown;
  aud: unknown;
  sub: unknown;
  sid: unknown;
  jti: unknown;
  nonce: unknown;
  events: unknown;
}

const BACKCHANNEL_EVENT = "http://schemas.openid.net/event/backchannel-logout";
const logoutRecords: LogoutRecord[] = [];

function bytes(text: string): Uint8Array<ArrayBuffer> {
  const base64 = text.replaceAll("-", "+").replaceAll("_", "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function decoded(part: string): Record<string, unknown> {
  return JSON.parse(new TextDecoder().decode(bytes(part))) as Record<
    string,
    unknown
  >;
}

function encode(value: Uint8Array): string {
  return btoa(String.fromCharCode(...value))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");
}

function html(body: string, status = 200): Response {
  return new Response(body, {
    status,
    headers: { "content-type": "text/html" },
  });
}

function registered(env: Env, prefix: string): Registered {
  if (prefix === "/outside") return { id: env.OUTSIDE_ID, secret: null };
  if (prefix === "/secret") {
    return { id: env.SECRET_ID, secret: env.CLIENT_SECRET };
  }
  return { id: env.CLIENT_ID, secret: null };
}

async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = encode(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  return { verifier, challenge };
}

async function verified(token: string, env: Env): Promise<Verified | null> {
  const [head, body, signature] = token.split(".");
  if (!head || !body || !signature) return null;
  const header = decoded(head);
  if (header.alg !== "ES256") return null;
  const { keys } = (await (
    await fetch(new URL("/oauth/jwks.json", env.PROVIDER))
  ).json()) as { keys: (JsonWebKey & { kid?: string })[] };
  const jwk = keys.find((candidate) => candidate.kid === header.kid);
  if (!jwk) return null;
  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["verify"],
  );
  const genuine = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    bytes(signature),
    new TextEncoder().encode(`${head}.${body}`),
  );
  if (!genuine) return null;
  const claims = decoded(body);
  return claims.iss === env.PROVIDER && Number(claims.exp) * 1000 > Date.now()
    ? { header, claims }
    : null;
}

async function login(
  request: Request,
  env: Env,
  prefix: string,
): Promise<Response> {
  const url = new URL(request.url);
  const { verifier, challenge } = await pkce();
  const state = crypto.randomUUID();
  const prompt = url.searchParams.get("prompt");
  const target = new URL("/oauth/authorize", env.PROVIDER);
  for (const [name, value] of Object.entries({
    client_id: registered(env, prefix).id,
    redirect_uri: `${url.origin}${prefix}/callback`,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce: state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    ...(prompt ? { prompt } : {}),
  })) {
    target.searchParams.set(name, value);
  }
  return new Response(null, {
    status: 302,
    headers: {
      location: target.toString(),
      "set-cookie": `rp=${state}.${verifier}; Path=/; HttpOnly; SameSite=Lax`,
    },
  });
}

async function callback(
  request: Request,
  env: Env,
  prefix: string,
): Promise<Response> {
  const url = new URL(request.url);
  const issuer = url.searchParams.get("iss");
  const refused = url.searchParams.get("error");
  if (refused) {
    return html(
      `<h1>guest</h1><p data-error>${refused}</p><p data-iss>${issuer}</p>`,
    );
  }
  if (issuer !== env.PROVIDER) return html("issuer mismatch", 400);
  const [state, verifier] = (
    request.headers.get("cookie")?.match(/rp=([^;]+)/u)?.[1] ?? "."
  ).split(".");
  if (url.searchParams.get("state") !== state) {
    return html("state mismatch", 400);
  }
  const client = registered(env, prefix);
  const token = await fetch(new URL("/oauth/token", env.PROVIDER), {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      ...(client.secret
        ? { authorization: `Basic ${btoa(`${client.id}:${client.secret}`)}` }
        : {}),
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: url.searchParams.get("code") ?? "",
      redirect_uri: `${url.origin}${prefix}/callback`,
      code_verifier: verifier ?? "",
      ...(client.secret ? {} : { client_id: client.id }),
    }),
  });
  if (!token.ok) return html(`token ${token.status}`, 502);
  const body = (await token.json()) as {
    id_token: string;
    access_token: string;
    refresh_token?: string;
  };
  const id = await verified(body.id_token, env);
  if (!id || id.claims.aud !== client.id || id.claims.nonce !== state) {
    return html("id token refused", 502);
  }
  const access = decoded(body.access_token.split(".")[1] ?? "");
  const accessHeader = decoded(body.access_token.split(".")[0] ?? "");
  const claims = id.claims;
  return html(
    `<h1>signed in as ${String(claims.preferred_username)}</h1><p data-sub>${String(claims.sub)}</p><p data-aud>${String(claims.aud)}</p><p data-role>${String(access.role)}</p><p data-email>${String(claims.email)}</p><p data-sid>${String(claims.sid)}</p><p data-iss>${issuer}</p><p data-refresh>${body.refresh_token ? "yes" : "no"}</p><p data-id-token>${body.id_token}</p><p data-access-typ>${String(accessHeader.typ)}</p>`,
  );
}

async function backchannel(request: Request, env: Env): Promise<Response> {
  const form = new URLSearchParams(await request.text());
  const token = form.get("logout_token") ?? "";
  const read = await verified(token, env).catch(() => null);
  const claims = read?.claims ?? {};
  const events = claims.events as Record<string, unknown> | undefined;
  const reason =
    read === null
      ? "signature, issuer or expiry refused"
      : claims.aud !== env.CLIENT_ID
        ? "wrong audience"
        : read.header.typ !== "logout+jwt"
          ? "wrong typ"
          : events?.[BACKCHANNEL_EVENT] === undefined
            ? "no logout event"
            : "nonce" in claims
              ? "carries a nonce"
              : null;
  logoutRecords.push({
    valid: reason === null,
    reason,
    typ: read?.header.typ,
    iss: claims.iss,
    aud: claims.aud,
    sub: claims.sub,
    sid: claims.sid,
    jti: claims.jti,
    nonce: claims.nonce,
    events,
  });
  return new Response(null, { status: reason === null ? 200 : 400 });
}

function signOut(url: URL, env: Env): Response {
  return html(
    `<form method="get" action="${new URL("/oauth/logout", env.PROVIDER)}"><input type="hidden" name="client_id" value="${env.CLIENT_ID}"><input type="hidden" name="post_logout_redirect_uri" value="${url.origin}/"><button>sign out</button></form>`,
  );
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({ service: env.APP_KEY, status: "ok" });
    }
    if (url.pathname === "/backchannel" && request.method === "POST") {
      return backchannel(request, env);
    }
    if (url.pathname === "/fixture/logout-tokens") {
      return Response.json(logoutRecords);
    }
    if (url.pathname === "/signout") return signOut(url, env);
    const route = /^(\/outside|\/secret)?\/(login|callback)$/u.exec(
      url.pathname,
    );
    if (route) {
      const prefix = route[1] ?? "";
      return route[2] === "login"
        ? login(request, env, prefix)
        : callback(request, env, prefix);
    }
    return html(`<h1>${env.APP_KEY}</h1>`);
  },
};
