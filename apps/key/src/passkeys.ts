import type { Identity } from "@pawl/protocol";
import {
  browserSupportsWebAuthn,
  browserSupportsWebAuthnAutofill,
  platformAuthenticatorIsAvailable,
  startAuthentication,
  startRegistration,
  WebAuthnAbortService,
  type PublicKeyCredentialCreationOptionsJSON,
  type PublicKeyCredentialRequestOptionsJSON,
} from "@simplewebauthn/browser";

import { apiFetch } from "./api";

export interface PasskeySignIn {
  authenticated: true;
  user: Identity;
  needsSetup: boolean;
}

function post<T>(path: string, body: unknown = {}): Promise<T> {
  return apiFetch<T>(path, { method: "POST", body: JSON.stringify(body) });
}

export function passkeysAvailable(): boolean {
  return typeof window !== "undefined" && browserSupportsWebAuthn();
}

export async function autofillAvailable(): Promise<boolean> {
  return passkeysAvailable() && (await browserSupportsWebAuthnAutofill());
}

export async function platformKeyAvailable(): Promise<boolean> {
  if (!passkeysAvailable()) return false;
  try {
    return await platformAuthenticatorIsAvailable();
  } catch {
    return false;
  }
}

export function stopPasskeyPrompt(): void {
  WebAuthnAbortService.cancelCeremony();
}

export function passkeyCancelled(cause: unknown): boolean {
  return (
    cause instanceof Error &&
    (cause.name === "NotAllowedError" || cause.name === "AbortError")
  );
}

function forgotten(): DOMException {
  return new DOMException(
    "Nobody is waiting for this passkey any more.",
    "AbortError",
  );
}

export async function signInWithPasskey(
  fromAutofill = false,
  wanted: () => boolean = () => true,
  picked: () => void = () => undefined,
): Promise<PasskeySignIn> {
  if (!wanted()) throw forgotten();
  const optionsJSON = await post<PublicKeyCredentialRequestOptionsJSON>(
    "/api/passkeys/authenticate/options",
  );
  if (!wanted()) throw forgotten();
  const response = await startAuthentication({
    optionsJSON,
    useBrowserAutofill: fromAutofill,
  });
  picked();
  if (!wanted()) throw forgotten();
  return post<PasskeySignIn>("/api/passkeys/authenticate/verify", {
    response,
  });
}

export async function addPasskey(): Promise<void> {
  const optionsJSON = await post<PublicKeyCredentialCreationOptionsJSON>(
    "/api/passkeys/register/options",
  );
  const response = await startRegistration({ optionsJSON });
  await post("/api/passkeys/register/verify", { response });
}

export async function confirmWithPasskey(): Promise<void> {
  const optionsJSON = await post<PublicKeyCredentialRequestOptionsJSON>(
    "/api/confirm/passkey/options",
  );
  const response = await startAuthentication({ optionsJSON });
  await post("/api/confirm/passkey/verify", { response });
}
