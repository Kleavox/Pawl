import { apiFetch } from "./api";
import { safeReturnTo } from "./return-to";

export const turnstileSiteKey =
  (import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined) ||
  (import.meta.env.DEV ? "1x00000000000000000000AA" : undefined);
export const returnTo =
  typeof window === "undefined"
    ? null
    : safeReturnTo(
        new URLSearchParams(window.location.search).get("returnTo"),
        window.location,
      );

export function displayHandle(
  username?: string | null,
  email?: string | null,
): string {
  if (username) return username;
  const local = email?.split("@")[0];
  return local || "Account";
}

export async function api<T = { ok: boolean }>(
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  return apiFetch<T>(path, {
    method: body ? "POST" : "GET",
    body: body ? JSON.stringify(body) : undefined,
  });
}

export function oauthUrl(
  provider: "google" | "github",
  back: string | null = returnTo,
): string {
  const url = new URL(`/api/oauth/${provider}`, window.location.origin);
  if (back) url.searchParams.set("returnTo", back);
  return url.href;
}

export function oauthErrorMessage(
  code: string | null,
): { text: string; kind: "error" | "info" } | null {
  if (!code) return null;
  if (code === "link_confirmation_sent") {
    return {
      text: "This email already has an account. Check your inbox to confirm linking the provider, then sign in again.",
      kind: "info",
    };
  }
  const messages: Record<string, string> = {
    provider_not_configured: "This provider is not configured yet.",
    oauth_cancelled: "Sign in was cancelled.",
    oauth_state_expired: "The sign-in request expired. Try again.",
    oauth_failed: "The provider could not complete sign in.",
    account_disabled: "This account is disabled.",
    email_unverified: "Verify your email first: sign in with an email code.",
  };
  return { text: messages[code] ?? "OAuth sign in failed.", kind: "error" };
}

export function freshChallengeUrl(
  origin: string,
  back: string | null,
  path: string,
): string {
  const url = new URL("/challenge", origin);
  url.searchParams.set("scope", "fresh");
  url.searchParams.set("returnTo", back ?? new URL(path, origin).href);
  return url.href;
}

export function freshChallengeHere(here: {
  origin: string;
  pathname: string;
  search: string;
}): string {
  return freshChallengeUrl(here.origin, returnTo, here.pathname + here.search);
}

export function redirectToFreshChallenge() {
  window.location.assign(freshChallengeHere(window.location));
}
