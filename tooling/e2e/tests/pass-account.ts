import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Locator, type Page } from "@playwright/test";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
);

const passDir = path.join(repoRoot, "worker");

export const PROVIDER = "http://localhost:8787";
export const RELYING_PARTY = "http://localhost:8790";

export const PROBE_PASSWORD = "probe-password-1";

export type PassAccount = { user: string; email: string };

export function passSql(command: string): void {
  execSync(
    `pnpm exec wrangler d1 execute local-pawl --local --command "${command}"`,
    { cwd: passDir, stdio: "pipe" },
  );
}

export function clearRateLimits(): void {
  passSql("DELETE FROM rate_hits");
}

export function setCode(
  email: string,
  purpose: "otp" | "confirm" = "otp",
  code = "123456",
): string {
  const address = email.trim().toLowerCase();
  const sha = (text: string) =>
    createHash("sha256").update(text).digest("base64url");
  passSql(
    `INSERT INTO otp_codes (key, code_hash, attempts, expires_at) ` +
      `VALUES ('${purpose}:${sha(address)}', '${sha(`${address}:${code}`)}', 0, ${Date.now() + 600_000}) ` +
      `ON CONFLICT(key) DO UPDATE SET code_hash = excluded.code_hash, ` +
      `attempts = 0, expires_at = excluded.expires_at`,
  );
  return code;
}

export function view(target: Page, name: string): Locator {
  return target.locator(`[data-view-panel='${name}']`);
}

export function goKey(target: Page): Locator {
  return target.locator("button[form='screen-form']");
}

export async function openSection(
  target: Page,
  name: "Profile" | "Devices" | "Apps" | "Security",
): Promise<void> {
  await view(target, "account")
    .getByRole("button", { name, exact: true })
    .click();
  await expect(view(target, name.toLowerCase())).toBeVisible();
}

export async function reachCode(
  target: Page,
  email = `otpprobe-${Date.now().toString().slice(-6)}@example.com`,
): Promise<string> {
  if (!(await view(target, "methods").isVisible())) {
    await target.goto(`${PROVIDER}/`);
  }
  await view(target, "methods").locator("[data-method='email']").click();
  await view(target, "email").locator("#code-email").fill(email);
  await view(target, "email")
    .getByRole("button", { name: "Send code" })
    .click();
  await expect(view(target, "code")).toBeVisible({ timeout: 20_000 });
  return email;
}

export async function typeCode(target: Page, code: string): Promise<void> {
  for (const digit of code) {
    await target.locator(`[data-key='${digit}']`).click();
  }
}

export async function confirmByCode(
  target: Page,
  account: PassAccount,
  ask: () => Promise<void>,
): Promise<void> {
  const started = target.waitForResponse(
    (response) => response.url().endsWith("/api/confirm/otp/start"),
    { timeout: 20_000 },
  );
  await ask();
  await expect(view(target, "code")).toBeVisible({ timeout: 20_000 });
  await expect(target.locator("[data-screen]")).toHaveText("CONFIRM CODE 0/6");
  await started;
  setCode(account.email, "confirm");
  await typeCode(target, "123456");
  await goKey(target).click();
}

export async function freshAccount(
  target: Page,
  label: string,
  role: "USER" | "ADMIN" = "USER",
): Promise<PassAccount> {
  clearRateLimits();
  const stamp = Date.now().toString().slice(-6);
  const account = {
    user: `${label}${stamp}`.slice(0, 20),
    email: `${label}-${stamp}@example.com`,
  };
  await target.goto(`${PROVIDER}/`);
  await view(target, "methods")
    .getByRole("button", { name: "Create one" })
    .click();
  const who = view(target, "register");
  await who.locator('input[name="username"]').fill(account.user);
  await who.locator('input[name="email"]').fill(account.email);
  await goKey(target).click();
  const key = view(target, "register-key");
  await key.locator('input[name="password"]').fill(PROBE_PASSWORD);
  await key.locator('input[name="confirm-password"]').fill(PROBE_PASSWORD);
  await goKey(target).click();
  await expect(view(target, "sent")).toBeVisible({ timeout: 20000 });
  passSql(
    `UPDATE users SET email_verified_at = datetime('now'), role = '${role}' ` +
      `WHERE email = '${account.email}'`,
  );
  return account;
}

export async function submitPassword(
  target: Page,
  origin: string,
  email: string,
  password: string,
): Promise<void> {
  await target.goto(`${origin}/`);
  await view(target, "methods").locator("[data-method='password']").click();
  const form = view(target, "password");
  await form.locator('input[name="email"]').fill(email);
  await form.locator('input[name="password"]').fill(password);
  await goKey(target).click();
}

export async function signIn(
  target: Page,
  account: PassAccount,
  origin: string = PROVIDER,
): Promise<void> {
  await submitPassword(target, origin, account.email, PROBE_PASSWORD);
  await expect(
    view(target, "account").getByRole("heading", { name: account.user }),
  ).toBeVisible({ timeout: 20000 });
}
