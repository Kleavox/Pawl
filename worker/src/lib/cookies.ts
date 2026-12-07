import {
  DEVICE_COOKIE,
  REGISTER_COOKIE,
  SESSION_COOKIE,
  VERIFICATION_COOKIE,
} from "./config";

export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;
export const SESSION_LIMIT_SECONDS = 60 * 60 * 24 * 30;
const DEVICE_TTL_SECONDS = 60 * 60 * 24 * 365;

export const VERIFICATION_TTL_SECONDS = {
  basic: 60 * 60 * 24,
  fresh: 60 * 30,
} as const;

export function makeSessionCookie(token: string): string {
  return serializeCookie(SESSION_COOKIE, token, SESSION_LIMIT_SECONDS);
}

export function clearSessionCookie(): string {
  return serializeCookie(SESSION_COOKIE, "", 0);
}

export function makeVerificationCookie(token: string, maxAge: number): string {
  return serializeCookie(VERIFICATION_COOKIE, token, maxAge);
}

export function makeDeviceCookie(token: string): string {
  return serializeCookie(DEVICE_COOKIE, token, DEVICE_TTL_SECONDS);
}

export function makeRegisterCookie(token: string, maxAge: number): string {
  return serializeCookie(REGISTER_COOKIE, token, maxAge);
}

export function clearRegisterCookie(): string {
  return serializeCookie(REGISTER_COOKIE, "", 0);
}

function serializeCookie(name: string, value: string, maxAge: number): string {
  return [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "Secure",
    "SameSite=Lax",
    `Max-Age=${maxAge}`,
  ].join("; ");
}
