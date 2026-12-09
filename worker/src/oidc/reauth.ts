import { encodeBase64Url, timingSafeEqual } from "@pawl/crypto";

import type { Env } from "../env";
import { hashSecret, hashToken, hmac } from "../lib/crypto";
import { claimEphemeral, getEphemeral } from "../lib/ephemeral";

const WINDOW_MS = 10 * 60 * 1000;
const SHAPE = /^(0|[1-9]\d{0,14})\.([A-Za-z0-9_-]{43})$/u;
const encoder = new TextEncoder();

async function tag(env: Env, after: number, query: string): Promise<string> {
  return encodeBase64Url(
    await hmac(hashSecret(env), `reauth ${after} ${await hashToken(query)}`),
  );
}

export async function mintMarker(
  env: Env,
  after: number,
  query: string,
): Promise<string> {
  return `${after}.${await tag(env, after, query)}`;
}

async function madeHere(
  env: Env,
  marker: string,
  query: string,
): Promise<number | null> {
  const shape = SHAPE.exec(marker);
  if (!shape) return null;
  const after = Number(shape[1]);
  const expected = await tag(env, after, query);
  return timingSafeEqual(encoder.encode(expected), encoder.encode(shape[2]!))
    ? after
    : null;
}

export async function readMarker(
  env: Env,
  marker: string,
  query: string,
): Promise<number | null> {
  const after = await madeHere(env, marker, query);
  return after !== null && Date.now() - after <= WINDOW_MS ? after : null;
}

function spentKey(marker: string): string {
  return `reauth-spent:${marker.slice(marker.indexOf(".") + 1)}`;
}

export async function markerSpent(env: Env, marker: string): Promise<boolean> {
  return (await getEphemeral(env, spentKey(marker))) !== null;
}

export async function spendMarker(
  env: Env,
  marker: string,
  query: string,
): Promise<boolean> {
  if ((await madeHere(env, marker, query)) === null) return false;
  return claimEphemeral(env, spentKey(marker), WINDOW_MS / 1000);
}
