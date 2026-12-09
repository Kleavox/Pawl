import { expect, test } from "@playwright/test";

import {
  clearRateLimits,
  expectSignedIn,
  goKey,
  openSection,
  passSql,
  PROVIDER,
  stamp,
  submitPassword,
  view,
} from "./pass-account";

const mark = stamp();
const email = `e2e-${mark}@example.com`;
const username = `e2e${mark}`;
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
  await who.locator('input[name="username"]').fill(username);
  await who.locator('input[name="email"]').fill(email);
  await goKey(page).click();
  const key = view(page, "register-key");
  await key.locator('input[name="password"]').fill(password);
  await goKey(page).click();
  await expect(view(page, "waiting")).toBeVisible();

  passSql(
    `UPDATE users SET email_verified_at = datetime('now') WHERE email = '${email}'`,
  );

  await submitPassword(page, PROVIDER, email, password);
  await expectSignedIn(page, username);
  await openSection(page, "Profile");
  await expect(
    view(page, "profile").getByText("Linked sign-ins"),
  ).toBeVisible();
  await expect(
    view(page, "profile").getByText("Set · hashed on your device"),
  ).toBeVisible();
});

test("a guest sent through the human check comes back to the page with the token it carried", async ({
  page,
}) => {
  clearRateLimits();
  for (const route of ["verify", "reset"]) {
    const back = `${PROVIDER}/${route}?token=${route}-token-${"1".repeat(30)}`;
    await page.goto(
      `${PROVIDER}/challenge?scope=fresh&returnTo=${encodeURIComponent(back)}`,
    );
    await expect(page).toHaveURL(back, { timeout: 30_000 });
    await expect(view(page, route)).toBeVisible();
  }
});
