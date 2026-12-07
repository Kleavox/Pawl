import { sha256Base64Url } from "@pawl/crypto";

import type { Env } from "../env";
import { importSigningKey, type PublicJwk, type SigningKey } from "./jose";

const SLOTS = ["A", "B", "C"] as const;
const SECRET = {
  A: "OIDC_KEY_A",
  B: "OIDC_KEY_B",
  C: "OIDC_KEY_C",
} as const;
const POINTER_TTL_MS = 60_000;

export type Slot = (typeof SLOTS)[number];

const pointers = new WeakMap<D1Database, { slot: Slot; until: number }>();
const imported = new Map<Slot, { digest: string; key: Promise<SigningKey> }>();

function isSlot(value: unknown): value is Slot {
  return SLOTS.includes(value as Slot);
}

export function hasSigningKey(env: Env): boolean {
  return SLOTS.some((slot) => Boolean(env[SECRET[slot]]));
}

export async function signingSlot(env: Env): Promise<Slot> {
  const now = Date.now();
  const held = pointers.get(env.DB);
  if (held && held.until > now) return held.slot;
  const row = await env.DB.prepare(
    "SELECT value FROM settings WHERE key = 'signing_slot'",
  ).first<{ value: string }>();
  if (!row) throw new Error("settings.signing_slot is not set");
  if (!isSlot(row.value)) {
    throw new Error("settings.signing_slot names no slot");
  }
  pointers.set(env.DB, { slot: row.value, until: now + POINTER_TTL_MS });
  return row.value;
}

async function slotKey(env: Env, slot: Slot): Promise<SigningKey | null> {
  const secret = env[SECRET[slot]];
  if (!secret) return null;
  const digest = await sha256Base64Url(secret);
  const held = imported.get(slot);
  if (held?.digest === digest) return held.key;
  const key = importSigningKey(secret);
  imported.set(slot, { digest, key });
  key.catch(() => {
    if (imported.get(slot)?.key === key) imported.delete(slot);
  });
  return key;
}

export async function loadSigningKey(env: Env): Promise<SigningKey> {
  const slot = await signingSlot(env);
  const key = await slotKey(env, slot);
  if (!key) throw new Error(`${SECRET[slot]} is not configured`);
  return key;
}

export async function publicJwks(env: Env): Promise<{ keys: PublicJwk[] }> {
  const at = SLOTS.indexOf(await signingSlot(env));
  const ring = SLOTS.map(
    (_, step) => SLOTS[(at + step) % SLOTS.length] as Slot,
  );
  const loaded = await Promise.all(ring.map((slot) => slotKey(env, slot)));
  const keys = new Map<string, PublicJwk>();
  for (const key of loaded) {
    if (key && !keys.has(key.jwk.kid)) keys.set(key.jwk.kid, key.jwk);
  }
  if (keys.size === 0) throw new Error("no signing key is configured");
  return { keys: [...keys.values()] };
}
