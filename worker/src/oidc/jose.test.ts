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
  type SigningKey,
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

async function generatedPkcs8(
  algorithm: SubtleCryptoGenerateKeyAlgorithm,
): Promise<string> {
  const pair = (await crypto.subtle.generateKey(algorithm, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const der = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  return btoa(String.fromCharCode(...new Uint8Array(der as ArrayBuffer)));
}

const rsaParams = (modulusLength = 2048): SubtleCryptoGenerateKeyAlgorithm => ({
  name: "RSASSA-PKCS1-v1_5",
  modulusLength,
  publicExponent: new Uint8Array([1, 0, 1]),
  hash: "SHA-256",
});

const TEST_PKCS8 = await pkcs8();
const signing = await importSigningKey(TEST_PKCS8);
const keys = [signing.jwk];
const rsa = await importSigningKey(await generatedPkcs8(rsaParams()));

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

async function forged(
  key: SigningKey,
  header: Record<string, unknown>,
  claims: Record<string, unknown> = good,
): Promise<string> {
  const input = `${segment(header)}.${segment(claims)}`;
  const algorithm =
    key.key.algorithm.name === "ECDSA"
      ? { name: "ECDSA", hash: "SHA-256" }
      : { name: key.key.algorithm.name };
  const signature = await crypto.subtle.sign(
    algorithm,
    key.key,
    encoder.encode(input),
  );
  return `${input}.${encodeBase64Url(new Uint8Array(signature))}`;
}

test("signs RS256 with an RSA key and reads it back", async () => {
  expect(rsa.jwk).toMatchObject({ kty: "RSA", alg: "RS256", use: "sig" });
  expect(rsa.jwk).not.toHaveProperty("d");
  expect(rsa.jwk).not.toHaveProperty("p");
  expect(rsa.jwk).not.toHaveProperty("q");
  if (rsa.jwk.kty !== "RSA") throw new Error("not an RSA key");
  expect(rsa.jwk.e).toBe("AQAB");
  expect(decodeBase64Url(rsa.jwk.n)).toHaveLength(256);

  const token = await signJwt(rsa, good);
  const { payload, protectedHeader } = await jwtVerify(
    token,
    await importJWK(rsa.jwk),
    { issuer: ISSUER, audience: AUDIENCE, currentDate: new Date(NOW_MS) },
  );
  expect(payload.sub).toBe("u1");
  expect(protectedHeader).toEqual({
    alg: "RS256",
    typ: "JWT",
    kid: rsa.jwk.kid,
  });
  expect(await verified(token, [rsa.jwk])).toMatchObject({ sub: "u1" });
  expect(await verified(token, [signing.jwk, rsa.jwk])).toMatchObject({
    sub: "u1",
  });
  expect(rsa.key.extractable).toBe(false);
  expect(rsa.key.usages).toEqual(["sign"]);
});

test("a token jose signs with RS256 verifies with us", async () => {
  const pair = await generateKeyPair("RS256", {
    extractable: true,
    modulusLength: 2048,
  });
  const other = await importSigningKey(pem(await exportPKCS8(pair.privateKey)));
  const token = await new SignJWT({ sub: "u1" })
    .setProtectedHeader({ alg: "RS256", kid: other.jwk.kid })
    .setIssuer(ISSUER)
    .setAudience(AUDIENCE)
    .setIssuedAt(NOW)
    .setExpirationTime(NOW + 600)
    .sign(pair.privateKey);
  expect(await verified(token, [other.jwk])).toMatchObject({ sub: "u1" });
});

test("names an RSA key by its RFC 7638 thumbprint", async () => {
  const n =
    "0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw";
  const kid = "NzbLsXh8uDCcd-6MNwXF4W_7noWXFZAfHkxZsRGC9Xs";
  const published: PublicJwk = {
    kty: "RSA",
    n,
    e: "AQAB",
    alg: "RS256",
    use: "sig",
    kid: "anything",
  };
  expect(await jwkThumbprint(published)).toBe(kid);
  expect(await jwkThumbprint({ kty: "RSA", n, e: "AQAB" })).toBe(kid);
  expect(rsa.jwk.kid).toBe(await calculateJwkThumbprint(rsa.jwk, "sha256"));
  expect(await jwkThumbprint(rsa.jwk)).toBe(rsa.jwk.kid);
});

test("still signs ES256 with an EC key", async () => {
  expect(signing.jwk).toMatchObject({ kty: "EC", alg: "ES256" });
  const token = await signJwt(signing, good);
  const header = JSON.parse(
    new TextDecoder().decode(decodeBase64Url(token.split(".")[0] ?? "")),
  ) as Record<string, unknown>;
  expect(header.alg).toBe("ES256");
  expect(decodeBase64Url(token.split(".")[2] ?? "")).toHaveLength(64);
  expect(await verified(token, [rsa.jwk, signing.jwk])).not.toBeNull();
});

test("refuses RS256 under an EC key and ES256 under an RSA key", async () => {
  const both = [signing.jwk, rsa.jwk];
  const rs256AsEc = await forged(signing, {
    alg: "RS256",
    typ: "JWT",
    kid: signing.jwk.kid,
  });
  const es256AsRsa = await forged(rsa, {
    alg: "ES256",
    typ: "JWT",
    kid: rsa.jwk.kid,
  });
  expect(await verified(rs256AsEc, both)).toBeNull();
  expect(await verified(es256AsRsa, both)).toBeNull();

  const rsaSignature = (await signJwt(rsa, good)).split(".")[2] ?? "";
  const ecSignature = (await signJwt(signing, good)).split(".")[2] ?? "";
  const head = (alg: string, kid: string) => segment({ alg, typ: "JWT", kid });
  expect(
    await verified(
      `${head("ES256", rsa.jwk.kid)}.${segment(good)}.${rsaSignature}`,
      both,
    ),
  ).toBeNull();
  expect(
    await verified(
      `${head("RS256", rsa.jwk.kid)}.${segment(good)}.${ecSignature}`,
      both,
    ),
  ).toBeNull();
  expect(await verified(await signJwt(rsa, good), both)).not.toBeNull();
  expect(await verified(await signJwt(signing, good), both)).not.toBeNull();
});

test("refuses alg none under either kind of key, and any other alg", async () => {
  for (const key of [signing, rsa]) {
    const header = { typ: "JWT", kid: key.jwk.kid };
    const body = segment(good);
    expect(
      await verified(`${segment({ ...header, alg: "none" })}.${body}.`, [
        key.jwk,
      ]),
    ).toBeNull();
    expect(
      await verified(
        `${segment({ ...header, alg: "none" })}.${body}.${(await signJwt(key, good)).split(".")[2]}`,
        [key.jwk],
      ),
    ).toBeNull();
    for (const alg of ["RS384", "RS512", "PS256", "ES384", "HS256", "rs256"]) {
      expect(
        await verified(await forged(key, { ...header, alg }), [key.jwk]),
      ).toBeNull();
    }
  }
});

test("refuses a key that is neither RSA nor P-256", async () => {
  await expect(
    importSigningKey(await generatedPkcs8({ name: "Ed25519" })),
  ).rejects.toThrow();
  await expect(
    importSigningKey(
      await generatedPkcs8({ name: "ECDSA", namedCurve: "P-384" }),
    ),
  ).rejects.toThrow();
  await expect(
    importSigningKey(await generatedPkcs8(rsaParams(1024))),
  ).rejects.toThrow();
});

test("counts the modulus in bits, not bytes", async () => {
  for (const bits of [2041, 2044, 2047]) {
    const der = await generatedPkcs8(rsaParams(bits));
    const pair = await crypto.subtle.importKey(
      "pkcs8",
      decodeBase64Url(der),
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      true,
      ["sign"],
    );
    const { n } = (await crypto.subtle.exportKey("jwk", pair)) as JsonWebKey;
    expect(decodeBase64Url(n ?? "").length).toBe(256);
    await expect(importSigningKey(der)).rejects.toThrow(
      "signing key is shorter than 2048 bits",
    );
  }
  expect(
    (await importSigningKey(await generatedPkcs8(rsaParams(2048)))).jwk,
  ).toMatchObject({ kty: "RSA" });
});

test("accepts a key in the standard or the url-safe alphabet, with whitespace around it", async () => {
  const standard = await generatedPkcs8(rsaParams());
  const urlSafe = standard
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
  const [a, b, c] = await Promise.all([
    importSigningKey(`  ${standard}\n`),
    importSigningKey(urlSafe),
    importSigningKey(standard),
  ]);
  expect(a.jwk.kid).toBe(b.jwk.kid);
  expect(a.jwk.kid).toBe(c.jwk.kid);
});
