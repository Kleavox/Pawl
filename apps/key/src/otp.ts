import type { Identity } from "@pawl/protocol";

import { apiFetch, ApiError } from "./api";

export interface VerifiedOtp {
  authenticated: true;
  user: Identity;
  needsSetup: boolean;
}

export class OtpVerifyError extends ApiError {
  readonly attemptsLeft?: number;
  readonly attemptsAllowed?: number;
  readonly restSeconds?: number;

  constructor(source: ApiError, attemptsLeft: number | undefined) {
    super(source.message, source.status, source.code, source.details);
    this.attemptsLeft = attemptsLeft;
    this.attemptsAllowed = readCount(source.details?.attemptsAllowed);
    this.restSeconds = readCount(source.details?.restSeconds);
  }
}

function readCount(value: unknown): number | undefined {
  if (typeof value !== "number") return undefined;
  if (!Number.isInteger(value) || value < 0) return undefined;
  return value;
}

function readAttemptsLeft(
  details: Record<string, unknown> | undefined,
): number | undefined {
  return readCount(details?.attemptsLeft);
}

export async function startOtp(email: string): Promise<void> {
  await apiFetch<{ ok: true }>("/api/auth/otp/start", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

async function checkedPost<T>(path: string, body: unknown): Promise<T> {
  try {
    return await apiFetch<T>(path, {
      method: "POST",
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      throw new OtpVerifyError(error, readAttemptsLeft(error.details));
    }
    throw error;
  }
}

export function verifyOtpCode(
  email: string,
  code: string,
): Promise<VerifiedOtp> {
  return checkedPost("/api/auth/otp/verify", { email, code });
}

export async function startConfirmation(): Promise<void> {
  await apiFetch("/api/confirm/otp/start", { method: "POST", body: "{}" });
}

export async function verifyConfirmation(code: string): Promise<void> {
  await checkedPost("/api/confirm/otp/verify", { code });
}
