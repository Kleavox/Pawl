import {
  decodeBase64Url,
  encodeBase64Url,
  sha256Base64Url,
} from "@pawl/crypto";

interface EcJwk {
  kty: "EC";
  crv: "P-256";
  x: string;
  y: string;
  alg: "ES256";
  use: "sig";
  kid: string;
}

interface RsaJwk {
  kty: "RSA";
  n: string;
  e: string;
  alg: "RS256";
  use: "sig";
  kid: string;
}

export type PublicJwk = EcJwk | RsaJwk;

type PublicPoint =
  Pick<EcJwk, "kty" | "crv" | "x" | "y"> | Pick<RsaJwk, "kty" | "n" | "e">;

export interface SigningKey {
  key: CryptoKey;
  jwk: PublicJwk;
}

const EC_KEY = { name: "ECDSA", namedCurve: "P-256" } as const;
const EC_SIGNATURE = { name: "ECDSA", hash: "SHA-256" } as const;
const RSA_KEY = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;
const RSA_SIGNATURE = { name: "RSASSA-PKCS1-v1_5" } as const;
const RSA_OID = [
  0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01,
];
const EC_OID = [0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01];
const VERSION_THEN_ALGORITHM = [0x02, 0x01, 0x00, 0x30];
const MIN_RSA_BITS = 2048;
const EC_SIGNATURE_BYTES = 64;
const CLOCK_SKEW_SECONDS = 60;
const SEGMENT = /^[A-Za-z0-9_-]+$/u;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const text = (value: unknown) =>
  encodeBase64Url(encoder.encode(JSON.stringify(value)));

export function jwkThumbprint(jwk: PublicPoint): Promise<string> {
  return sha256Base64Url(
    JSON.stringify(
      jwk.kty === "RSA"
        ? { e: jwk.e, kty: jwk.kty, n: jwk.n }
        : { crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y },
    ),
  );
}

function bitLength(bytes: Uint8Array): number {
  const at = bytes.findIndex((byte) => byte !== 0);
  if (at < 0) return 0;
  return (bytes.length - at) * 8 - (Math.clz32(bytes[at] ?? 0) - 24);
}

function algorithmOf(der: Uint8Array): "RSA" | "EC" | null {
  if (der[0] !== 0x30) return null;
  const lengthBytes = (der[1] ?? 0) & 0x80 ? (der[1] ?? 0) & 0x7f : 0;
  const at = 2 + lengthBytes;
  const has = (bytes: number[], from: number) =>
    bytes.every((byte, index) => der[from + index] === byte);
  if (!has(VERSION_THEN_ALGORITHM, at)) return null;
  const oid = at + VERSION_THEN_ALGORITHM.length + 1;
  if (has(RSA_OID, oid)) return "RSA";
  return has(EC_OID, oid) ? "EC" : null;
}

async function importRsa(der: Uint8Array<ArrayBuffer>): Promise<SigningKey> {
  const transient = await crypto.subtle.importKey("pkcs8", der, RSA_KEY, true, [
    "sign",
  ]);
  const { n, e } = (await crypto.subtle.exportKey(
    "jwk",
    transient,
  )) as JsonWebKey;
  if (!n || !e) throw new Error("signing key has no public modulus");
  if (bitLength(decodeBase64Url(n)) < MIN_RSA_BITS) {
    throw new Error(`signing key is shorter than ${MIN_RSA_BITS} bits`);
  }
  const point = { kty: "RSA", n, e } as const;
  return {
    key: await crypto.subtle.importKey("pkcs8", der, RSA_KEY, false, ["sign"]),
    jwk: {
      ...point,
      alg: "RS256",
      use: "sig",
      kid: await jwkThumbprint(point),
    },
  };
}

async function importEc(der: Uint8Array<ArrayBuffer>): Promise<SigningKey> {
  const transient = await crypto.subtle.importKey("pkcs8", der, EC_KEY, true, [
    "sign",
  ]);
  const { x, y } = (await crypto.subtle.exportKey(
    "jwk",
    transient,
  )) as JsonWebKey;
  if (!x || !y) throw new Error("signing key has no public point");
  const point = { kty: "EC", crv: "P-256", x, y } as const;
  return {
    key: await crypto.subtle.importKey("pkcs8", der, EC_KEY, false, ["sign"]),
    jwk: {
      ...point,
      alg: "ES256",
      use: "sig",
      kid: await jwkThumbprint(point),
    },
  };
}

export async function importSigningKey(
  pkcs8Base64: string,
): Promise<SigningKey> {
  const der = decodeBase64Url(pkcs8Base64.trim());
  const kind = algorithmOf(der);
  if (kind === "RSA") return importRsa(der);
  if (kind === "EC") return importEc(der);
  throw new Error("signing key is neither RSA nor EC P-256");
}

export async function signJwt(
  { key, jwk }: SigningKey,
  claims: Record<string, unknown>,
  typ?: string,
): Promise<string> {
  const input = `${text({ alg: jwk.alg, typ: typ ?? "JWT", kid: jwk.kid })}.${text(claims)}`;
  const signature = await crypto.subtle.sign(
    jwk.kty === "RSA" ? RSA_SIGNATURE : EC_SIGNATURE,
    key,
    encoder.encode(input),
  );
  return `${input}.${encodeBase64Url(new Uint8Array(signature))}`;
}

function strictDecode(
  segment: string | undefined,
): Uint8Array<ArrayBuffer> | null {
  if (!segment || !SEGMENT.test(segment)) return null;
  try {
    const bytes = decodeBase64Url(segment);
    return encodeBase64Url(bytes) === segment ? bytes : null;
  } catch {
    return null;
  }
}

function parts(segment: string | undefined): Record<string, unknown> | null {
  const bytes = strictDecode(segment);
  if (!bytes) return null;
  try {
    const value: unknown = JSON.parse(decoder.decode(bytes));
    return typeof value === "object" && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function isSeconds(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value);
}

function audienceMatches(aud: unknown, audience: string): boolean {
  return Array.isArray(aud) ? aud.includes(audience) : aud === audience;
}

export async function readJwt(
  token: string,
  keys: PublicJwk[],
  issuer: string,
  typ?: string,
): Promise<Record<string, unknown> | null> {
  const segments = token.split(".");
  if (segments.length !== 3) return null;
  const [header, payload, signature] = segments;
  const head = parts(header);
  if (head?.alg !== "ES256" && head?.alg !== "RS256") return null;
  if (typeof head.kid !== "string") return null;
  if ("crit" in head || (typ !== undefined && head.typ !== typ)) return null;
  const jwk = keys.find((candidate) => candidate.kid === head.kid);
  if (!jwk || jwk.kty !== (head.alg === "RS256" ? "RSA" : "EC")) return null;

  try {
    const raw = strictDecode(signature);
    if (!raw) return null;
    const signed = encoder.encode(`${header}.${payload}`);
    const valid =
      jwk.kty === "RSA"
        ? await crypto.subtle.verify(
            RSA_SIGNATURE,
            await crypto.subtle.importKey(
              "jwk",
              { kty: jwk.kty, n: jwk.n, e: jwk.e },
              RSA_KEY,
              false,
              ["verify"],
            ),
            raw,
            signed,
          )
        : raw.length === EC_SIGNATURE_BYTES &&
          (await crypto.subtle.verify(
            EC_SIGNATURE,
            await crypto.subtle.importKey(
              "jwk",
              { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
              EC_KEY,
              false,
              ["verify"],
            ),
            raw,
            signed,
          ));
    if (!valid) return null;
  } catch {
    return null;
  }

  const claims = parts(payload);
  return claims && claims.iss === issuer ? claims : null;
}

export async function verifyJwt(
  token: string,
  keys: PublicJwk[],
  issuer: string,
  audience: string,
  nowMs: number,
  typ?: string,
): Promise<Record<string, unknown> | null> {
  const claims = await readJwt(token, keys, issuer, typ);
  if (!claims || !audienceMatches(claims.aud, audience)) return null;
  const { exp, iat } = claims;
  if (!isSeconds(exp) || exp * 1000 <= nowMs) return null;
  if (
    iat !== undefined &&
    (!isSeconds(iat) || iat > nowMs / 1000 + CLOCK_SKEW_SECONDS)
  ) {
    return null;
  }
  return claims;
}

export function pkceS256(verifier: string): Promise<string> {
  return sha256Base64Url(verifier);
}

export async function pairwiseSub(
  secret: string,
  sector: string,
  userId: string,
): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${sector} ${userId}`),
  );
  return encodeBase64Url(new Uint8Array(mac));
}
