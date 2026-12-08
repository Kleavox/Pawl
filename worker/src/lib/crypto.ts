import {
  encodeBase64Url,
  sha256Base64Url,
  timingSafeEqual,
} from "@pawl/crypto";

import type { Env } from "../env";

export { randomToken, sha256Base64Url as hashToken } from "@pawl/crypto";

const encoder = new TextEncoder();
const SALT_BYTES = 16;

export async function hashAuthVerifier(verifier: string): Promise<string> {
  return sha256Base64Url(verifier);
}

export async function verifyAuthVerifier(
  verifier: string,
  storedHash: string,
): Promise<boolean> {
  const candidate = await sha256Base64Url(verifier);
  return timingSafeEqual(encoder.encode(candidate), encoder.encode(storedHash));
}

export async function hmac(secret: string, value: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(value)),
  );
}

type HashEnv = Pick<Env, "IP_HASH_SECRET" | "ENVIRONMENT">;

export function hashSecret(env: HashEnv): string {
  if (env.IP_HASH_SECRET) return env.IP_HASH_SECRET;
  if (env.ENVIRONMENT === "production") {
    throw new Error("IP_HASH_SECRET is required in production");
  }
  return "local-development";
}

export async function keyedHash(env: HashEnv, value: string): Promise<string> {
  return encodeBase64Url(await hmac(hashSecret(env), `keyed ${value}`));
}

export async function decoySalt(env: HashEnv, email: string): Promise<string> {
  const tag = await hmac(hashSecret(env), `prelogin ${email}`);
  return encodeBase64Url(tag.slice(0, SALT_BYTES));
}
