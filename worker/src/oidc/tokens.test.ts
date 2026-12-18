import { decodeBase64Url } from "@pawl/crypto";
import { importJWK, jwtVerify } from "jose";
import { beforeAll, describe, expect, it } from "vitest";

import type { Env } from "../env";
import type { OidcClient } from "./clients";
import { migratedDb } from "./db.testkit";
import { signJwt } from "./jose";
import { loadSigningKey, publicJwks } from "./keys";
import {
  deriveSub,
  mintAccessToken,
  mintIdToken,
  verifyAccessToken,
} from "./tokens";

async function generated(): Promise<string> {
  const pair = (await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  )) as CryptoKeyPair;
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  return btoa(String.fromCharCode(...new Uint8Array(pkcs8 as ArrayBuffer)));
}

function part(token: string, index: number): Record<string, unknown> {
  return JSON.parse(
    new TextDecoder().decode(decodeBase64Url(token.split(".")[index] ?? "")),
  ) as Record<string, unknown>;
}

const headerOf = (token: string) => part(token, 0);
const payloadOf = (token: string) => part(token, 1);

const firstParty: OidcClient = {
  id: "notes",
  name: "Notes",
  redirectUris: ["https://des.product.test/callback"],
  postLogoutRedirectUris: [],
  allowedScopes: ["openid", "email", "profile"],
  confidential: true,
  firstParty: true,
  sector: "des.product.test",
  pkceExemptUntil: null,
  access: "everyone",
  allowedEmails: [],
  requirePasskey: false,
};

const thirdParty: OidcClient = {
  ...firstParty,
  id: "docs-access",
  firstParty: false,
  sector: "cloudflareaccess.com",
};

let env: Env;

beforeAll(async () => {
  env = {
    DB: migratedDb().DB,
    PUBLIC_ORIGIN: "https://pawl.product.test",
    OIDC_KEY_A: await generated(),
    OIDC_SUB_SECRET: "pairwise-secret",
  } as Env;
});

describe("deriveSub", () => {
  it("gives a first-party client the account id, so its own rows still match", async () => {
    expect(await deriveSub(env, firstParty, "user-1")).toBe("user-1");
  });

  it("gives a third-party client a value that is not the account id", async () => {
    expect(await deriveSub(env, thirdParty, "user-1")).not.toBe("user-1");
  });

  it("gives two third-party sectors different values for one account", async () => {
    const a = await deriveSub(env, { ...thirdParty, sector: "a.test" }, "u-1");
    const b = await deriveSub(env, { ...thirdParty, sector: "b.test" }, "u-1");
    expect(a).not.toBe(b);
  });

  it("is stable across calls for one sector", async () => {
    expect(await deriveSub(env, thirdParty, "user-1")).toBe(
      await deriveSub(env, thirdParty, "user-1"),
    );
  });

  it("refuses to invent a pairwise sub without its secret", async () => {
    await expect(
      deriveSub({ ...env, OIDC_SUB_SECRET: undefined }, thirdParty, "user-1"),
    ).rejects.toThrow(/OIDC_SUB_SECRET/);
  });
});

describe("mintAccessToken", () => {
  it("names the resource in aud, not the client", async () => {
    const token = await mintAccessToken(env, {
      audience: "https://des.product.test",
      sub: "user-1",
      scopes: ["openid"],
    });
    expect(payloadOf(token).aud).toBe("https://des.product.test");
  });

  it("names the client it was issued to, so userinfo can find the grant", async () => {
    const token = await mintAccessToken(env, {
      audience: ["notes", "https://pawl.product.test"],
      sub: "user-1",
      scopes: ["openid"],
      clientId: "notes",
    });
    expect(payloadOf(token).client_id).toBe("notes");
  });

  it("expires within ten minutes", async () => {
    const token = await mintAccessToken(env, {
      audience: "a",
      sub: "u",
      scopes: [],
    });
    const { iat, exp } = payloadOf(token) as { iat: number; exp: number };
    expect(exp - iat).toBeGreaterThanOrEqual(300);
    expect(exp - iat).toBeLessThanOrEqual(600);
  });

  it("carries the kid of the signing key in its header", async () => {
    const token = await mintAccessToken(env, {
      audience: "a",
      sub: "u",
      scopes: [],
    });
    const { jwk } = await loadSigningKey(env);
    expect(headerOf(token)).toMatchObject({ alg: "ES256", kid: jwk.kid });
  });
});

describe("typ", () => {
  it("marks an access token at+jwt and an ID token JWT", async () => {
    const access = await mintAccessToken(env, {
      audience: "a",
      sub: "u",
      scopes: [],
    });
    const id = await mintIdToken(env, {
      client: firstParty,
      sub: "u",
      nonce: null,
      claims: {},
    });
    expect(headerOf(access).typ).toBe("at+jwt");
    expect(headerOf(id).typ).toBe("JWT");
  });
});

describe("an independent verifier", () => {
  it("verifies a minted ID token and a minted access token against the published jwk", async () => {
    const [jwk] = (await publicJwks(env)).keys;
    const key = await importJWK(jwk!);
    const id = await mintIdToken(env, {
      client: firstParty,
      sub: "user-1",
      nonce: "n-0S6",
      claims: { email: "owner@product.test" },
    });
    const access = await mintAccessToken(env, {
      audience: ["notes", "https://pawl.product.test"],
      sub: "user-1",
      scopes: ["openid"],
      clientId: "notes",
    });
    const verifiedId = await jwtVerify(id, key, {
      issuer: "https://pawl.product.test",
      audience: "notes",
      typ: "JWT",
    });
    expect(verifiedId.payload).toMatchObject({
      sub: "user-1",
      nonce: "n-0S6",
      email: "owner@product.test",
    });
    const verifiedAccess = await jwtVerify(access, key, {
      issuer: "https://pawl.product.test",
      audience: "https://pawl.product.test",
      typ: "at+jwt",
    });
    expect(verifiedAccess.payload).toMatchObject({
      sub: "user-1",
      scope: "openid",
      client_id: "notes",
    });
  });
});

describe("mintIdToken", () => {
  it("names the client in aud and echoes the nonce", async () => {
    const token = await mintIdToken(env, {
      client: firstParty,
      sub: "user-1",
      nonce: "n-0S6",
      claims: { email: "owner@product.test", email_verified: true },
    });
    expect(payloadOf(token)).toMatchObject({
      iss: "https://pawl.product.test",
      aud: "notes",
      sub: "user-1",
      nonce: "n-0S6",
      email: "owner@product.test",
      email_verified: true,
    });
  });

  it("carries no nonce when none was asked for", async () => {
    const token = await mintIdToken(env, {
      client: firstParty,
      sub: "user-1",
      nonce: null,
      claims: {},
    });
    expect(payloadOf(token)).not.toHaveProperty("nonce");
  });
});

describe("verifyAccessToken", () => {
  const issuer = "https://pawl.product.test";

  it("accepts a token minted for the audience asking", async () => {
    const token = await mintAccessToken(env, {
      audience: ["notes", issuer],
      sub: "user-1",
      scopes: ["openid"],
    });
    expect(await verifyAccessToken(env, token, issuer)).toMatchObject({
      sub: "user-1",
      scope: "openid",
    });
  });

  it("rejects a token minted for another audience", async () => {
    const token = await mintAccessToken(env, {
      audience: "https://somewhere.else.test",
      sub: "user-1",
      scopes: ["openid"],
    });
    expect(await verifyAccessToken(env, token, issuer)).toBeNull();
  });

  it("rejects a token whose payload was altered after signing", async () => {
    const token = await mintAccessToken(env, {
      audience: issuer,
      sub: "user-1",
      scopes: ["openid"],
    });
    const [header, , signature] = token.split(".");
    const forged = btoa(JSON.stringify({ ...payloadOf(token), sub: "admin" }))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/u, "");
    expect(
      await verifyAccessToken(env, `${header}.${forged}.${signature}`, issuer),
    ).toBeNull();
  });

  it("rejects a token signed by a key it does not publish", async () => {
    const stranger = { ...env, OIDC_KEY_A: await generated() } as Env;
    const token = await mintAccessToken(stranger, {
      audience: issuer,
      sub: "user-1",
      scopes: ["openid"],
    });
    expect(await verifyAccessToken(env, token, issuer)).toBeNull();
  });

  it("rejects an ID token presented as an access token", async () => {
    const id = await mintIdToken(env, {
      client: firstParty,
      sub: "user-1",
      nonce: null,
      claims: {},
    });
    expect(await verifyAccessToken(env, id, "notes")).toBeNull();
  });

  it("rejects a token of typ JWT even when its claims are an access token's", async () => {
    const forged = await signJwt(await loadSigningKey(env), {
      iss: issuer,
      aud: issuer,
      sub: "user-1",
      scope: "openid",
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + 600,
    });
    expect(await verifyAccessToken(env, forged, issuer)).toBeNull();
  });

  it("rejects an expired token", async () => {
    const token = await mintAccessToken(env, {
      audience: issuer,
      sub: "user-1",
      scopes: ["openid"],
    });
    const later = Date.now() + 601_000;
    expect(await verifyAccessToken(env, token, issuer, later)).toBeNull();
  });

  it("rejects something that is not a token at all", async () => {
    expect(await verifyAccessToken(env, "not.a.token", issuer)).toBeNull();
    expect(await verifyAccessToken(env, "", issuer)).toBeNull();
  });
});
