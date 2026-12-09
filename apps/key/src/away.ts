import type { Provider } from "./flow";

export const AWAY_KEY = "pawl.away";

const FRESH_MS = 10 * 60 * 1000;

export function rememberAway(
  provider: Provider,
  now: number = Date.now(),
): void {
  try {
    sessionStorage.setItem(AWAY_KEY, JSON.stringify({ provider, at: now }));
  } catch {
    return;
  }
}

export function peekAway(now: number = Date.now()): Provider | null {
  try {
    const held = JSON.parse(sessionStorage.getItem(AWAY_KEY) ?? "null") as {
      provider?: unknown;
      at?: unknown;
    } | null;
    if (held === null || typeof held.at !== "number") return null;
    if (now - held.at > FRESH_MS) return null;
    return held.provider === "google" || held.provider === "github"
      ? held.provider
      : null;
  } catch {
    return null;
  }
}

export function forgetAway(): void {
  try {
    sessionStorage.removeItem(AWAY_KEY);
  } catch {
    return;
  }
}
