import { timingSafeEqual } from "@pawl/crypto";

import type { Env } from "../env";
import { hashToken } from "../lib/crypto";

export type Access = "everyone" | "owner" | "listed";

export interface Who {
  email: string;
  verified: boolean;
  role: string;
}

export interface OidcClient {
  id: string;
  name: string;
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  allowedScopes: string[];
  confidential: boolean;
  firstParty: boolean;
  sector: string;
  pkceExemptUntil: string | null;
  access: Access;
  allowedEmails: string[];
  requirePasskey: boolean;
}

interface ClientRow {
  id: string;
  name: string;
  redirect_uris: string;
  post_logout_redirect_uris: string;
  allowed_scopes: string;
  confidential: number;
  trust: string;
  sector: string;
  pkce_exempt_until: string | null;
  access: Access;
  allowed_emails: string;
  require_passkey: number;
}

export const SUPPORTED_SCOPES = ["openid", "email", "profile"];

const SERVABLE = "approved_at IS NOT NULL AND disabled_at IS NULL";
const encoder = new TextEncoder();

export function pkceExempt(client: OidcClient, nowMs: number): boolean {
  return (
    client.confidential &&
    !client.firstParty &&
    client.pkceExemptUntil !== null &&
    Date.parse(client.pkceExemptUntil) > nowMs
  );
}

export function lowerAscii(text: string): string {
  return text.replaceAll(/[A-Z]/gu, (letter) => letter.toLowerCase());
}

export function accessAllows(
  client: Pick<OidcClient, "access" | "allowedEmails">,
  who: Who,
): boolean {
  if (client.access === "everyone") return true;
  if (client.access === "owner") return who.role === "ADMIN";
  if (!who.verified) return false;
  const email = lowerAscii(who.email.trim());
  const domain = email.slice(email.lastIndexOf("@"));
  return (
    email.includes("@") &&
    (client.allowedEmails.includes(email) ||
      client.allowedEmails.includes(domain))
  );
}

export function passkeyMet(
  client: Pick<OidcClient, "requirePasskey">,
  provedBy: string | null,
): boolean {
  return !client.requirePasskey || provedBy === "passkey";
}

export function redirectUriAllowed(client: OidcClient, uri: string): boolean {
  return uri.length > 0 && client.redirectUris.includes(uri);
}

export function postLogoutUriAllowed(client: OidcClient, uri: string): boolean {
  return uri.length > 0 && client.postLogoutRedirectUris.includes(uri);
}

export function redirectOrigin(uri: string): string | null {
  try {
    const url = new URL(uri);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

export function crossOriginAllowed(
  client: OidcClient,
  origin: string,
): boolean {
  return (
    !client.confidential &&
    client.redirectUris.some((uri) => redirectOrigin(uri) === origin)
  );
}

export async function crossOriginRegistered(
  env: Env,
  origin: string,
): Promise<boolean> {
  const { results } = await env.DB.prepare(
    `SELECT redirect_uris FROM oauth_clients
     WHERE ${SERVABLE} AND confidential = 0`,
  ).all<{ redirect_uris: string }>();
  return results.some((row) =>
    (JSON.parse(row.redirect_uris) as string[]).some(
      (uri) => redirectOrigin(uri) === origin,
    ),
  );
}

export async function findClient(
  env: Env,
  id: string,
): Promise<OidcClient | null> {
  const row = await env.DB.prepare(
    `SELECT id, name, redirect_uris, post_logout_redirect_uris,
            allowed_scopes, confidential, trust, sector, pkce_exempt_until,
            access, allowed_emails, require_passkey
     FROM oauth_clients
     WHERE id = ? AND ${SERVABLE}
     LIMIT 1`,
  )
    .bind(id)
    .first<ClientRow>();
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    redirectUris: JSON.parse(row.redirect_uris) as string[],
    postLogoutRedirectUris: JSON.parse(
      row.post_logout_redirect_uris,
    ) as string[],
    allowedScopes: JSON.parse(row.allowed_scopes) as string[],
    confidential: row.confidential === 1,
    firstParty: row.trust === "first_party",
    sector: row.sector,
    pkceExemptUntil: row.pkce_exempt_until,
    access: row.access,
    allowedEmails: JSON.parse(row.allowed_emails) as string[],
    requirePasskey: row.require_passkey === 1,
  };
}

export async function verifyClientSecret(
  env: Env,
  id: string,
  secret: string,
): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT secret_hash FROM oauth_clients WHERE id = ? AND ${SERVABLE} LIMIT 1`,
  )
    .bind(id)
    .first<{ secret_hash: string | null }>();
  if (!row?.secret_hash) return false;
  return timingSafeEqual(
    encoder.encode(await hashToken(secret)),
    encoder.encode(row.secret_hash),
  );
}
