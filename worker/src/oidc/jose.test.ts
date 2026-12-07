import { decodeBase64Url, encodeBase64Url } from "@pawl/crypto";
import {
  calculateJwkThumbprint,
  exportPKCS8,
  generateKeyPair,
  importJWK,
  jwtVerify,
  SignJWT,
} from "jose";
import { expect, test } from "vitest";

import {
  importSigningKey,
  jwkThumbprint,
  pairwiseSub,
  pkceS256,
  signJwt,
  verifyJwt,
  type PublicJwk,
} from "./jose";

const ISSUER = "https://pawl.product.test";
const AUDIENCE = "notes";
const NOW_MS = 1_900_000_000_000;
const NOW = NOW_MS / 1000;

function pem(value: string): string {
  return value.replace(/-----[A-Z ]+-----|\s+/gu, "");
}

async function pkcs8(): Promise<string> {
  const { privateKey } = await generateKeyPair("ES256", { extractable: true });
  return pem(await exportPKCS8(privateKey));
}

const TEST_PKCS8 = await pkcs8();
const signing = await importSigningKey(TEST_PKCS8);
const keys = [signing.jwk];

const encoder = new TextEncoder();
const segment = (value: unknown) =>
  encodeBase64Url(encoder.encode(JSON.stringify(value)));

const good = {
  iss: ISSUER,
  aud: AUDIENCE,
  sub: "u1",
  iat: NOW,
  exp: NOW + 600,
};

const verified = (token: string, set: PublicJwk[] = keys, typ?: string) =>
  verifyJwt(token, set, ISSUER, AUDIENCE, NOW_MS, typ);

const HEADER = { alg: "ES256", typ: "JWT", kid: signing.jwk.kid };

async function handSigned(
  header: Record<string, unknown>,
  payload: string,
): Promise<string> {
  const input = `${segment(header)}.${encodeBase64Url(encoder.encode(payload))}`;
  const signature = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    signing.key,
    encoder.encode(input),
  );
  return `${input}.${encodeBase64Url(new Uint8Array(signature))}`;
}

async function tokenWhoseSignatureHas(mark: RegExp): Promise<string> {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    const token = await signJwt(signing, good);
    if (mark.test(token.split(".")[2] ?? "")) return token;
  }
  throw new Error("no signature with that character in 200 tries");
}

const ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

test("pkce matches RFC 7636 appendix B", async () => {
  expect(await pkceS256("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
    "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
  );
});

test("pairwise sub is HMAC-SHA256 of 'sector user' (RFC 4231 case 2)", async () => {
  expect(await pairwiseSub("Jefe", "what", "do ya want for nothing?")).toBe(
    "W9zBRr9gdU5qBCQmCJV1x1oAPwidJzmDnexYuWTsOEM",
  );
});

test("kid equals jose's RFC 7638 thumbprint", async () => {
  const key = await importSigningKey(TEST_PKCS8);
  expect(key.jwk.kid).toBe(await calculateJwkThumbprint(key.jwk, "sha256"));
  expect(await jwkThumbprint(key.jwk)).toBe(key.jwk.kid);
});

test("the public jwk names the key and carries no private part", () => {
  expect(signing.jwk).toMatchObject({
    kty: "EC",
    crv: "P-256",
    alg: "ES256",
    use: "sig",
  });
  expect(signing.jwk).not.toHaveProperty("d");
  expect(signing.jwk.kid).toMatch(/^[A-Za-z0-9_-]{43}$/u);
});

test("a token we sign verifies with jose", async () => {
  const token = await signJwt(signing, good);
  const { payload, protectedHeader } = await jwtVerify(
    token,
    await importJWK(signing.jwk),
    { issuer: ISSUER, audience: AUDIENCE, currentDate: new Date(NOW_MS) },
  );
  expect(payload.sub).toBe("u1");
  expect(protectedHeader).toEqual({
    alg: "ES256",
    typ: "JWT",
    kid: signing.jwk.kid,
  });
});

test("a token we sign can name its typ", async () => {
  const token = await signJwt(signing, good, "at+jwt");
  const header = JSON.parse(
    new TextDecoder().decode(decodeBase64Url(token.split(".")[0] ?? "")),
  ) as Record<string, unknown>;
  expect(header.typ).toBe("at+jwt");
});

test("a token jose signs verifies with us", async () => {
  const pair = await generateKeyPair("ES256", { extractable: true });
  const other = await importSigningKey(pem(await exportPKCS8(pair.privateKey)));
  const token = await new SignJWT({ sub: "u1" })
    .setProtectedHeader({ alg: "ES256", kid: other.jwk.kid })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(NOW)
    .setExpirationTime(NOW + 600)
    .sign(pair.privateKey);
  expect(await verified(token, [other.jwk])).toMatchObject({
    sub: "u1",
    iss: ISSUER,
    aud: AUDIENCE,
  });
});

test("an audience array that holds the audience verifies", async () => {
  const token = await signJwt(signing, { ...good, aud: ["x", AUDIENCE] });
  expect(await verified(token)).toMatchObject({ sub: "u1" });
});

test("refuses alg none, HS256, a wrong kid, a wrong iss, a wrong aud, an expired token, iat 2 minutes ahead", async () => {
  const header = { alg: "ES256", kid: signing.jwk.kid };
  const none = `${segment({ ...header, alg: "none" })}.${segment(good)}.`;
  const hs256 = await new SignJWT(good)
    .setProtectedHeader({ alg: "HS256", kid: signing.jwk.kid })
    .sign(encoder.encode("0123456789abcdef0123456789abcdef"));
  const stranger = await importSigningKey(await pkcs8());
  const otherKid = await signJwt(stranger, good);
  const forgedKid = (await signJwt(stranger, good)).replace(
    segment({ alg: "ES256", typ: "JWT", kid: stranger.jwk.kid }),
    segment({ alg: "ES256", typ: "JWT", kid: signing.jwk.kid }),
  );

  expect(forgedKid).not.toBe(otherKid);
  expect(await verified(await signJwt(signing, good))).not.toBeNull();
  expect(await verified(none)).toBeNull();
  expect(await verified(hs256)).toBeNull();
  expect(await verified(otherKid)).toBeNull();
  expect(await verified(forgedKid)).toBeNull();
  expect(
    await verified(await signJwt(signing, { ...good, iss: "https://x.test" })),
  ).toBeNull();
  expect(
    await verified(await signJwt(signing, { ...good, aud: "x" })),
  ).toBeNull();
  expect(
    await verified(await signJwt(signing, { ...good, aud: ["x", "y"] })),
  ).toBeNull();
  expect(
    await verified(await signJwt(signing, { ...good, exp: NOW - 1 })),
  ).toBeNull();
  expect(
    await verified(await signJwt(signing, { ...good, exp: NOW })),
  ).toBeNull();
  expect(
    await verified(await signJwt(signing, { ...good, iat: NOW + 120 })),
  ).toBeNull();
  expect(
    await verified(await signJwt(signing, { ...good, iat: NOW + 30 })),
  ).not.toBeNull();
});

test("refuses a payload or signature altered after signing, and anything that is not a token", async () => {
  const [head, , signature] = (await signJwt(signing, good)).split(".");
  const forged = segment({ ...good, sub: "admin" });
  expect(await verified(`${head}.${forged}.${signature}`)).toBeNull();
  expect(await verified("")).toBeNull();
  expect(await verified("not.a.token")).toBeNull();
  expect(await verified("a.b")).toBeNull();
  expect(await verified("a.b.c.d")).toBeNull();
  expect(await verified(`${head}.${segment(good)}.`)).toBeNull();
  expect(await verified(`${head}.${segment(good)}.AAAA`)).toBeNull();
});

test("the signing key cannot be exported", async () => {
  const key = await importSigningKey(TEST_PKCS8);
  await expect(crypto.subtle.exportKey("pkcs8", key.key)).rejects.toThrow();
  await expect(crypto.subtle.exportKey("jwk", key.key)).rejects.toThrow();
  expect(key.key.extractable).toBe(false);
  expect(key.key.usages).toEqual(["sign"]);
});

test("a value that is not a PKCS#8 P-256 key is refused", async () => {
  await expect(importSigningKey("")).rejects.toThrow();
  await expect(importSigningKey("bm90IGEga2V5")).rejects.toThrow();
});

test("refuses padding, the standard alphabet and non-canonical trailing bits in any segment", async () => {
  const token = await signJwt(signing, good);
  const [head, body, signature = ""] = token.split(".");
  expect(await verified(token)).not.toBeNull();
  expect(await verified(`${token}==`)).toBeNull();
  expect(await verified(`${token}=`)).toBeNull();
  expect(await verified(`${head}=.${body}.${signature}`)).toBeNull();

  const marked = await tokenWhoseSignatureHas(/[-_]/u);
  const [mh, mb, ms = ""] = marked.split(".");
  expect(await verified(marked)).not.toBeNull();
  const standard = ms.replaceAll("-", "+").replaceAll("_", "/");
  expect(standard).not.toBe(ms);
  expect(await verified(`${mh}.${mb}.${standard}`)).toBeNull();

  const last = ALPHABET.indexOf(signature.slice(-1));
  expect(last % 4).toBe(0);
  const loose = `${signature.slice(0, -1)}${ALPHABET[last + 1]}`;
  expect(atob(loose.replaceAll("-", "+").replaceAll("_", "/") + "==")).toBe(
    atob(signature.replaceAll("-", "+").replaceAll("_", "/") + "=="),
  );
  expect(await verified(`${head}.${body}.${loose}`)).toBeNull();
});

test("refuses a header with a crit member", async () => {
  const claims = JSON.stringify(good);
  expect(await verified(await handSigned(HEADER, claims))).not.toBeNull();
  expect(
    await verified(await handSigned({ ...HEADER, crit: ["exp"] }, claims)),
  ).toBeNull();
  expect(
    await verified(await handSigned({ ...HEADER, crit: [] }, claims)),
  ).toBeNull();
});

test("refuses an exp or iat that is not a safe integer number of seconds", async () => {
  const claims = (exp: string, iat = String(NOW)) =>
    `{"iss":"${ISSUER}","aud":"${AUDIENCE}","sub":"u1","iat":${iat},"exp":${exp}}`;
  expect(await verified(await handSigned(HEADER, claims("1e400")))).toBeNull();
  expect(
    await verified(await handSigned(HEADER, claims(String(NOW + 0.5)))),
  ).toBeNull();
  expect(
    await verified(await handSigned(HEADER, claims('"9999999999"'))),
  ).toBeNull();
  expect(
    await verified(await handSigned(HEADER, claims(String(2 ** 53)))),
  ).toBeNull();
  expect(
    await verified(
      await handSigned(HEADER, claims(String(NOW + 600), "1e400")),
    ),
  ).toBeNull();
  expect(
    await verified(
      await handSigned(HEADER, claims(String(NOW + 600), String(NOW + 0.5))),
    ),
  ).toBeNull();
  expect(
    await verified(await handSigned(HEADER, claims(String(NOW + 600)))),
  ).not.toBeNull();
});

test("requires the typ it is asked for", async () => {
  const access = await signJwt(signing, good, "at+jwt");
  const id = await signJwt(signing, good);
  expect(await verified(access, keys, "at+jwt")).not.toBeNull();
  expect(await verified(id, keys, "at+jwt")).toBeNull();
  expect(await verified(access, keys, "JWT")).toBeNull();
  expect(await verified(id)).not.toBeNull();
  expect(await verified(access)).not.toBeNull();
});
