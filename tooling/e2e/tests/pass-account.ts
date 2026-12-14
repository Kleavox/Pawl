import { execSync } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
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
export const RELYING_PARTY = "http://127.0.0.1:8790";

export const PROBE_PASSWORD = "probe-password-1";

const LOCAL_HASH_SECRET = "local-development";

export type PassAccount = { user: string; email: string };

let issued = 0;

export function stamp(): string {
  issued += 1;
  return `${Date.now().toString(36).slice(-6)}${issued.toString(36)}`;
}

export function passSql(command: string): void {
  execSync(
    `pnpm exec wrangler d1 execute local-pawl --local --command "${command}"`,
    { cwd: passDir, stdio: "pipe" },
  );
}

export function clearRateLimits(): void {
  passSql("DELETE FROM rate_hits; DELETE FROM otp_failures");
}

export function setCode(
  email: string,
  purpose: "otp" | "confirm" = "otp",
  code = "123456",
): string {
  const address = email.trim().toLowerCase();
  const key = `${purpose}:${createHash("sha256").update(address).digest("base64url")}`;
  const hash = createHmac("sha256", LOCAL_HASH_SECRET)
    .update(`otp ${key} ${code}`)
    .digest("base64url");
  passSql(
    `INSERT INTO otp_codes (key, code_hash, expires_at) ` +
      `VALUES ('${key}', '${hash}', ${Date.now() + 600_000}) ` +
      `ON CONFLICT(key) DO UPDATE SET code_hash = excluded.code_hash, ` +
      `expires_at = excluded.expires_at`,
  );
  return code;
}

export async function skipOffer(target: Page): Promise<void> {
  const later = String(Date.now() + 30 * 24 * 60 * 60 * 1000);
  await target.addInitScript((until) => {
    localStorage.setItem("pawl.passkey-offer", until);
  }, later);
  await target
    .evaluate(
      (until) => localStorage.setItem("pawl.passkey-offer", until),
      later,
    )
    .catch(() => undefined);
}

export function view(target: Page, name: string): Locator {
  return target.locator(`[data-view-panel='${name}']`);
}

export function goKey(target: Page): Locator {
  return target.locator("button[form='screen-form']");
}

export function backKey(target: Page, name: string): Locator {
  return view(target, name).locator("[data-step-back]");
}

const TABS = {
  Profile: "01 PROFILE",
  Devices: "02 DEVICES",
  Apps: "03 APPS",
  Security: "04 SECURITY",
  Registry: "05 REGISTRY",
} as const;

export async function openSection(
  target: Page,
  name: keyof typeof TABS,
): Promise<void> {
  await target.waitForFunction(() =>
    [...document.querySelectorAll("[data-world], [data-sheet]")].every(
      (layer) =>
        layer
          .getAnimations()
          .every((animation) => animation.playState !== "running"),
    ),
  );
  await target.getByRole("tab", { name: TABS[name], exact: true }).click();
  await expect(view(target, name.toLowerCase())).toBeVisible();
}

export async function expectSignedIn(
  target: Page,
  user: string,
): Promise<void> {
  await expect(view(target, "profile")).toBeVisible({ timeout: 20_000 });
  await expect(target.locator("[data-cell='holder'] [data-value]")).toHaveText(
    user,
  );
}

export async function expectDigits(target: Page, count: number): Promise<void> {
  await expect
    .poll(() =>
      view(target, "code")
        .locator("[data-part='cell']")
        .evaluateAll(
          (cells) =>
            cells.filter((cell) => (cell as HTMLInputElement).value !== "")
              .length,
        ),
    )
    .toBe(count);
}

export function triesLeft(target: Page): Locator {
  return view(target, "code").locator("[data-part='banner']");
}

export async function reachCode(
  target: Page,
  email = `otpprobe-${stamp()}@example.com`,
): Promise<string> {
  await skipOffer(target);
  if (!(await view(target, "methods").isVisible())) {
    await target.goto(`${PROVIDER}/`);
  }
  await view(target, "methods").locator("[data-method='email']").click();
  await view(target, "email").getByLabel("Email").fill(email);
  await view(target, "email")
    .getByRole("button", { name: "Send code" })
    .click();
  await expect(view(target, "code")).toBeVisible({ timeout: 20_000 });
  return email;
}

export async function typeCode(target: Page, code: string): Promise<void> {
  for (const digit of code) {
    await target.keyboard.press(digit);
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
  await expect(view(target, "catch")).toBeVisible({ timeout: 20_000 });
  await view(target, "catch")
    .getByRole("button", { name: "Email me a code" })
    .click();
  await expect(view(target, "code")).toBeVisible({ timeout: 20_000 });
  await expect(
    view(target, "code").getByText("Confirm it is you"),
  ).toBeVisible();
  await expectDigits(target, 0);
  await started;
  setCode(account.email, "confirm");
  await typeCode(target, "123456");
}

export async function freshAccount(
  target: Page,
  label: string,
  role: "USER" | "ADMIN" = "USER",
): Promise<PassAccount> {
  clearRateLimits();
  const mark = stamp();
  const account = {
    user: `${label.slice(0, 20 - mark.length)}${mark}`,
    email: `${label}-${mark}@example.com`,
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
  await goKey(target).click();
  await expect(view(target, "waiting")).toBeVisible({ timeout: 20000 });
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
  await skipOffer(target);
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
  await expectSignedIn(target, account.user);
}
