import { expect, test } from "@playwright/test";

import {
  clearRateLimits,
  goKey,
  openSection,
  passSql,
  PROVIDER,
  submitPassword,
  view,
} from "./pass-account";

const email = `e2e-${Date.now()}@example.com`;
const password = "playwright-password-1";

test("the home page loads the sign-in", async ({ page }) => {
  await page.goto(`${PROVIDER}/`);
  await expect(view(page, "methods")).toBeVisible();
  await expect(
    view(page, "methods").getByRole("heading", { name: "Sign in to Pawl" }),
  ).toBeVisible();
});

test("auth journey: register, sign in, account page", async ({ page }) => {
  clearRateLimits();
  await page.goto(`${PROVIDER}/`);
  await view(page, "methods")
    .getByRole("button", { name: "Create one" })
    .click();
  const who = view(page, "register");
  await who.locator('input[name="username"]').fill("e2e_user");
  await who.locator('input[name="email"]').fill(email);
  await goKey(page).click();
  const key = view(page, "register-key");
  await key.locator('input[name="password"]').fill(password);
  await key.locator('input[name="confirm-password"]').fill(password);
  await goKey(page).click();
  await expect(view(page, "sent")).toBeVisible();

  passSql(
    `UPDATE users SET email_verified_at = datetime('now') WHERE email = '${email}'`,
  );

  await submitPassword(page, PROVIDER, email, password);
  await expect(
    view(page, "account").getByRole("heading", { name: "e2e_user" }),
  ).toBeVisible();
  await openSection(page, "Profile");
  await expect(view(page, "profile").getByText("Sign-in")).toBeVisible();
  await expect(
    view(page, "profile").locator("dd span", { hasText: "Password" }),
  ).toBeVisible();
});
