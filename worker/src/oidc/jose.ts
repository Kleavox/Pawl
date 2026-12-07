import {
  decodeBase64Url,
  encodeBase64Url,
  sha256Base64Url,
} from "@pawl/crypto";

export interface PublicJwk {
  kty: "EC";
  crv: "P-256";
  x: string;
  y: string;
  alg: "ES256";
  use: "sig";
  kid: string;
}

export interface SigningKey {
  key: CryptoKey;
  jwk: PublicJwk;
}

const CURVE = { name: "ECDSA", namedCurve: "P-256" } as const;
const SIGNATURE = { name: "ECDSA", hash: "SHA-256" } as const;
const CLOCK_SKEW_SECONDS = 60;
const SEGMENT = /^[A-Za-z0-9_-]+$/u;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const text = (value: unknown) =>
  encodeBase64Url(encoder.encode(JSON.stringify(value)));

export function jwkThumbprint(
  jwk: Pick<PublicJwk, "crv" | "kty" | "x" | "y">,
): Promise<string> {
  const { crv, kty, x, y } = jwk;
  return sha256Base64Url(JSON.stringify({ crv, kty, x, y }));
}

export async function importSigningKey(
  pkcs8Base64: string,
): Promise<SigningKey> {
  const der = decodeBase64Url(pkcs8Base64.trim());
  const transient = await crypto.subtle.importKey("pkcs8", der, CURVE, true, [
    "sign",
  ]);
  const { x, y } = (await crypto.subtle.exportKey(
    "jwk",
    transient,
  )) as JsonWebKey;
  if (!x || !y) throw new Error("signing key has no public point");
  const point = { kty: "EC", crv: "P-256", x, y } as const;
  return {
    key: await crypto.subtle.importKey("pkcs8", der, CURVE, false, ["sign"]),
    jwk: {
      ...point,
      alg: "ES256",
      use: "sig",
      kid: await jwkThumbprint(point),
    },
  };
}

export async function signJwt(
  { key, jwk }: SigningKey,
  claims: Record<string, unknown>,
  typ?: string,
): Promise<string> {
  const input = `${text({ alg: "ES256", typ: typ ?? "JWT", kid: jwk.kid })}.${text(claims)}`;
  const signature = await crypto.subtle.sign(
    SIGNATURE,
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
  if (head?.alg !== "ES256" || typeof head.kid !== "string") return null;
  if ("crit" in head || (typ !== undefined && head.typ !== typ)) return null;
  const jwk = keys.find((candidate) => candidate.kid === head.kid);
  if (!jwk) return null;

  try {
    const raw = strictDecode(signature);
    if (raw?.length !== 64) return null;
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y },
      CURVE,
      false,
      ["verify"],
    );
    const signed = encoder.encode(`${header}.${payload}`);
    if (!(await crypto.subtle.verify(SIGNATURE, key, raw, signed))) return null;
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
