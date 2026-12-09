import { passkeysAvailable } from "./passkeys";

export const OFFER_KEY = "pawl.passkey-offer";

const SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;

export function offerDue(now: number = Date.now()): boolean {
  if (!passkeysAvailable()) return false;
  try {
    const until = Number(localStorage.getItem(OFFER_KEY));
    return !(until > now);
  } catch {
    return true;
  }
}

export function snoozeOffer(now: number = Date.now()): void {
  try {
    localStorage.setItem(OFFER_KEY, String(now + SNOOZE_MS));
  } catch {
    return;
  }
}
