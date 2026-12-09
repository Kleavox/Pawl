import { sha256Base64Url } from "@pawl/crypto";

import type { Env } from "../env";

export interface ClaimsUser {
  id: string;
  email: string;
  username: string | null;
  email_verified_at: string | null;
  role: "ADMIN" | "USER";
}

export const CLAIMS_SUPPORTED = [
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
];

export function claimsFor(
  user: ClaimsUser,
  scopes: string[],
): Record<string, string | boolean> {
  const claims: Record<string, string | boolean> = {};
  if (scopes.includes("email") && user.email_verified_at !== null) {
    claims.email = user.email;
    claims.email_verified = true;
  }
  if (scopes.includes("profile") && user.username) {
    claims.preferred_username = user.username;
  }
  return claims;
}

export function sessionSid(
  sessionId: string,
  clientId: string,
): Promise<string> {
  return sha256Base64Url(`sid ${sessionId} ${clientId}`);
}

export function firstPartyClaims(
  user: ClaimsUser,
  scopes: string[],
  sid: string | null,
): Record<string, string | boolean> {
  return {
    ...claimsFor(user, scopes),
    role: user.role,
    ...(sid === null ? {} : { sid }),
  };
}

export async function findClaimsUser(
  env: Env,
  userId: string,
): Promise<ClaimsUser | null> {
  return env.DB.prepare(
    `SELECT id, email, username, email_verified_at, role
     FROM users WHERE id = ? AND disabled_at IS NULL LIMIT 1`,
  )
    .bind(userId)
    .first<ClaimsUser>();
}
