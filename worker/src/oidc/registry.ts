import type { Env } from "../env";
import { hashToken, randomToken } from "../lib/crypto";
import {
  accessAllows,
  lowerAscii,
  SUPPORTED_SCOPES,
  type Access,
} from "./clients";
import { revokeGrants } from "./grants";

type Trust = "first_party" | "outside";

export interface NewClient {
  name: string;
  homepage: string | null;
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  backchannelLogoutUri: string | null;
  confidential: boolean;
  trust: Trust;
  allowedScopes: string[];
  testSuite?: boolean;
  access?: Access;
  allowedEmails?: string[];
  requirePasskey?: boolean;
}

export type ClientRecord = Omit<
  NewClient,
  "testSuite" | "access" | "allowedEmails" | "requirePasskey"
> & {
  id: string;
  createdAt: string;
  pkceExemptUntil: string | null;
  access: Access;
  allowedEmails: string[];
  requirePasskey: boolean;
};

export class InvalidClient extends Error {}

interface Row {
  id: string;
  name: string;
  homepage: string | null;
  redirect_uris: string;
  post_logout_redirect_uris: string;
  backchannel_logout_uri: string | null;
  allowed_scopes: string;
  confidential: number;
  trust: Trust;
  sector: string;
  created_at: string;
  pkce_exempt_until: string | null;
  access: Access;
  allowed_emails: string;
  require_passkey: number;
}

const ACCESS_RULES: readonly string[] = ["everyone", "owner", "listed"];
const MAX_ENTRIES = 50;
const LABEL = "[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?";
const DOMAIN = new RegExp("^(?:" + LABEL + "\\.)+" + LABEL + "$", "u");
const LOCAL = /^(?!\.)(?!.*\.\.)[a-z0-9_'+.-]{1,64}(?<!\.)$/u;

const ID_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";
const LOOPBACK = new Set(["localhost", "127.0.0.1"]);
const EXEMPT_MS = 7 * 24 * 3600 * 1000;
const COLUMNS = `id, name, homepage, redirect_uris, post_logout_redirect_uris,
                 backchannel_logout_uri, allowed_scopes, confidential, trust,
                 sector, created_at, pkce_exempt_until, access, allowed_emails,
                 require_passkey`;
const LIVE = "disabled_at IS NULL";

function newId(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) =>
    ID_ALPHABET.charAt(byte & 31),
  ).join("");
}

function toRecord(row: Row): ClientRecord {
  return {
    id: row.id,
    name: row.name,
    homepage: row.homepage,
    redirectUris: JSON.parse(row.redirect_uris) as string[],
    postLogoutRedirectUris: JSON.parse(
      row.post_logout_redirect_uris,
    ) as string[],
    backchannelLogoutUri: row.backchannel_logout_uri,
    confidential: row.confidential === 1,
    trust: row.trust,
    allowedScopes: JSON.parse(row.allowed_scopes) as string[],
    createdAt: row.created_at,
    pkceExemptUntil: row.pkce_exempt_until,
    access: row.access,
    allowedEmails: JSON.parse(row.allowed_emails) as string[],
    requirePasskey: row.require_passkey === 1,
  };
}

function entryValid(entry: string): boolean {
  if (entry.length > 254) return false;
  const at = entry.indexOf("@");
  if (at < 0) return false;
  const domain = entry.slice(at + 1);
  return (
    domain.length <= 253 &&
    DOMAIN.test(domain) &&
    (at === 0 || LOCAL.test(entry.slice(0, at)))
  );
}

export function normaliseEntries(
  lines: string[],
): { entries: string[] } | { error: string } {
  const entries = new Set<string>();
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "") continue;
    const entry = lowerAscii(trimmed);
    if (!entryValid(entry)) {
      return { error: `${trimmed} is not an email address or an @domain.` };
    }
    entries.add(entry);
  }
  return entries.size > MAX_ENTRIES
    ? { error: "An access list holds at most 50 entries." }
    : { entries: [...entries] };
}

function address(value: string, what: string): URL {
  const url = /[\s\p{Cc}*#]/u.test(value) ? null : parse(value);
  if (
    url === null ||
    url.username !== "" ||
    url.password !== "" ||
    url.hostname.endsWith(".") ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" && LOOPBACK.has(url.hostname))
    )
  ) {
    throw new InvalidClient(
      `${what} must be an https:// address (http:// only on localhost), with no # part, no wildcard, no sign-in details and no dot after the host.`,
    );
  }
  return url;
}

function parse(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function backchannel(value: string): void {
  const url = /[\s\p{Cc}#]/u.test(value) ? null : parse(value);
  if (
    url === null ||
    url.username !== "" ||
    url.password !== "" ||
    url.hostname.endsWith(".") ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" && url.hostname === "localhost")
    )
  ) {
    throw new InvalidClient(
      "The back-channel logout address must be https:// (or http://localhost) with no # part, no sign-in details and no dot after the host.",
    );
  }
}

function readRule(input: NewClient): { access: Access; entries: string[] } {
  const access = input.access ?? "everyone";
  if (!ACCESS_RULES.includes(access)) {
    throw new InvalidClient("Access is everyone, owner or listed.");
  }
  const lines = input.allowedEmails ?? [];
  if (access !== "listed") {
    if (lines.some((line) => line.trim() !== "")) {
      throw new InvalidClient("Only a listed rule has an access list.");
    }
    return { access, entries: [] };
  }
  const found = normaliseEntries(lines);
  if ("error" in found) throw new InvalidClient(found.error);
  if (found.entries.length === 0) {
    throw new InvalidClient(
      "An access list needs at least one address or @domain.",
    );
  }
  return { access, entries: found.entries };
}

function validate(
  input: NewClient,
  fixed: string | null,
): { host: string; access: Access; entries: string[] } {
  const name = input.name.trim();
  if ([...name].length < 1 || [...name].length > 64 || /\p{Cc}/u.test(name)) {
    throw new InvalidClient("Give the client a name of 1 to 64 characters.");
  }
  if (input.trust !== "first_party" && input.trust !== "outside") {
    throw new InvalidClient("Trust is first_party or outside.");
  }
  if (input.homepage !== null) address(input.homepage, "The homepage");
  if (input.redirectUris.length === 0) {
    throw new InvalidClient("A client needs at least one redirect address.");
  }
  const hosts = new Set(
    input.redirectUris.map(
      (uri) => address(uri, "A redirect address").hostname,
    ),
  );
  const [host] = hosts;
  if (hosts.size !== 1 || host === undefined) {
    throw new InvalidClient("Every redirect address must be on the same host.");
  }
  if (fixed !== null && host !== fixed) {
    throw new InvalidClient(
      `A client's redirect addresses stay on the host it was registered with (${fixed}).`,
    );
  }
  for (const uri of input.postLogoutRedirectUris) {
    address(uri, "A post-logout address");
  }
  if (input.backchannelLogoutUri !== null) {
    backchannel(input.backchannelLogoutUri);
  }
  if (
    !input.allowedScopes.includes("openid") ||
    input.allowedScopes.some((scope) => !SUPPORTED_SCOPES.includes(scope))
  ) {
    throw new InvalidClient(
      `Scopes are openid, email and profile, and openid is required.`,
    );
  }
  if (
    input.testSuite === true &&
    (input.trust !== "outside" || !input.confidential)
  ) {
    throw new InvalidClient(
      "Only an outside, confidential client can be a test-suite client.",
    );
  }
  return { host, ...readRule(input) };
}

export async function registerClient(
  env: Env,
  input: NewClient,
  createdBy: string,
): Promise<{ id: string; secret: string | null }> {
  const { host: sector, access, entries } = validate(input, null);
  const id = newId();
  const at = Date.now();
  const now = new Date(at).toISOString();
  const secret = input.confidential ? randomToken(32) : null;
  await env.DB.prepare(
    `INSERT INTO oauth_clients
       (id, name, homepage, redirect_uris, post_logout_redirect_uris,
        backchannel_logout_uri, allowed_scopes, confidential, trust,
        secret_hash, sector, approved_at, created_by, created_at,
        pkce_exempt_until, access, allowed_emails, require_passkey)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      input.name.trim(),
      input.homepage,
      JSON.stringify(input.redirectUris),
      JSON.stringify(input.postLogoutRedirectUris),
      input.backchannelLogoutUri,
      JSON.stringify(input.allowedScopes),
      input.confidential ? 1 : 0,
      input.trust,
      secret === null ? null : await hashToken(secret),
      sector,
      now,
      createdBy,
      now,
      input.testSuite === true ? new Date(at + EXEMPT_MS).toISOString() : null,
      access,
      JSON.stringify(entries),
      input.requirePasskey === true ? 1 : 0,
    )
    .run();
  return { id, secret };
}

export async function listClients(env: Env): Promise<ClientRecord[]> {
  const { results } = await env.DB.prepare(
    `SELECT ${COLUMNS} FROM oauth_clients WHERE ${LIVE}
     ORDER BY created_at, id`,
  ).all<Row>();
  return results.map(toRecord);
}

async function liveRow(env: Env, id: string): Promise<Row | null> {
  return env.DB.prepare(
    `SELECT ${COLUMNS} FROM oauth_clients WHERE id = ? AND ${LIVE} LIMIT 1`,
  )
    .bind(id)
    .first<Row>();
}

export async function getClient(
  env: Env,
  id: string,
): Promise<ClientRecord | null> {
  const row = await liveRow(env, id);
  return row === null ? null : toRecord(row);
}

export async function updateClient(
  env: Env,
  id: string,
  patch: Partial<NewClient>,
): Promise<boolean> {
  if ("testSuite" in patch) {
    throw new InvalidClient(
      "A test-suite mark is set at registration and cannot change.",
    );
  }
  const row = await liveRow(env, id);
  if (row === null) return false;
  const current = toRecord(row);
  const next: NewClient = { ...current, ...patch };
  if (next.access !== "listed" && patch.allowedEmails === undefined) {
    next.allowedEmails = [];
  }
  if (next.confidential !== current.confidential) {
    throw new InvalidClient(
      "A client cannot change between confidential and public. Register a new one.",
    );
  }
  if (next.trust !== current.trust) {
    throw new InvalidClient(
      "A client's trust cannot change, because it decides how its subjects are made. Register a new one.",
    );
  }
  const { access, entries } = validate(next, row.sector);
  await env.DB.prepare(
    `UPDATE oauth_clients
     SET name = ?, homepage = ?, redirect_uris = ?,
         post_logout_redirect_uris = ?, backchannel_logout_uri = ?,
         allowed_scopes = ?, access = ?, allowed_emails = ?,
         require_passkey = ?
     WHERE id = ? AND ${LIVE}`,
  )
    .bind(
      next.name.trim(),
      next.homepage,
      JSON.stringify(next.redirectUris),
      JSON.stringify(next.postLogoutRedirectUris),
      next.backchannelLogoutUri,
      JSON.stringify(next.allowedScopes),
      access,
      JSON.stringify(entries),
      next.requirePasskey === true ? 1 : 0,
      id,
    )
    .run();
  if (patch.access !== undefined || patch.allowedEmails !== undefined) {
    await revokeRefused(env, id, { access, allowedEmails: entries });
  }
  return true;
}

async function revokeRefused(
  env: Env,
  clientId: string,
  rule: { access: Access; allowedEmails: string[] },
): Promise<void> {
  if (rule.access === "everyone") return;
  const { results } = await env.DB.prepare(
    `SELECT g.id, u.email, u.email_verified_at, u.role
     FROM oauth_grants g
     JOIN users u ON u.id = g.user_id
     WHERE g.client_id = ? AND g.revoked_at IS NULL`,
  )
    .bind(clientId)
    .all<{
      id: string;
      email: string;
      email_verified_at: string | null;
      role: string;
    }>();
  await revokeGrants(
    env,
    results
      .filter(
        (row) =>
          !accessAllows(rule, {
            email: row.email,
            verified: row.email_verified_at !== null,
            role: row.role,
          }),
      )
      .map((row) => row.id),
  );
}

export async function disableClient(env: Env, id: string): Promise<boolean> {
  const [disabled] = await env.DB.batch([
    env.DB.prepare(
      `UPDATE oauth_clients SET disabled_at = datetime('now')
       WHERE id = ? AND ${LIVE}`,
    ).bind(id),
    env.DB.prepare(
      `DELETE FROM oauth_refresh_tokens
       WHERE grant_id IN (SELECT id FROM oauth_grants WHERE client_id = ?)`,
    ).bind(id),
    env.DB.prepare(
      `UPDATE oauth_grants SET revoked_at = datetime('now')
       WHERE client_id = ? AND revoked_at IS NULL`,
    ).bind(id),
  ]);
  return (disabled?.meta.changes ?? 0) > 0;
}
