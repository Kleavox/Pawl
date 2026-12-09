import { expect, test } from "@playwright/test";

import {
  expectSignedIn,
  goKey,
  PROBE_PASSWORD,
  PROVIDER,
  signIn,
  skipOffer,
  submitPassword,
  view,
} from "./pass-account";
import { linkFor, person, seed } from "./support/accounts";

const NEW_PASSWORD = "a-brand-new-password-2";

const who = {
  forgot: person("forgot"),
  change: person("change"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

test("forgot sends one reset link, saying the same for any address; the link sets a new password once and ends every session", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  await signIn(other, who.forgot);

  await skipOffer(page);
  await page.goto(`${PROVIDER}/`);
  await view(page, "methods").locator("[data-method='password']").click();
  await view(page, "password")
    .getByRole("button", { name: "Forgot it?" })
    .click();
  const forgot = view(page, "forgot");
  await expect(forgot).toContainText(
    "We email a reset link that lasts 15 minutes.",
  );
  await forgot.getByLabel("Email").fill(who.forgot.email);
  await goKey(page).click();
  const sent = view(page, "sent");
  await expect(sent).toBeVisible({ timeout: 20_000 });
  const said = await sent.locator("p").first().innerText();

  const stranger = await page.request.post(`${PROVIDER}/api/password/forgot`, {
    data: { email: `nobody-${who.forgot.email}` },
  });
  expect(stranger.status(), "an unknown address looks the same").toBe(200);
  expect(((await stranger.json()) as { message: string }).message).toBe(said);

  const link = linkFor(who.forgot, "PASSWORD_RESET");
  await page.goto(link);
  const reset = view(page, "reset");
  await expect(reset).toBeVisible();
  await reset.getByLabel("New password").fill("too-short");
  await goKey(page).click();
  await expect(reset).toContainText("Use at least 12 characters.");
  await reset.getByLabel("New password").fill(NEW_PASSWORD);
  await goKey(page).click();
  await expect(reset).toContainText(
    "Password updated. All previous sessions were revoked.",
    { timeout: 30_000 },
  );

  const ended = await other.request.get(`${PROVIDER}/api/session`);
  expect(await ended.json()).toEqual({ authenticated: false });
  await elsewhere.close();

  await page.goto(link);
  await view(page, "reset").getByLabel("New password").fill(NEW_PASSWORD);
  await goKey(page).click();
  await expect(view(page, "reset")).toContainText(
    "Password reset link is invalid or expired.",
    { timeout: 30_000 },
  );

  await submitPassword(page, PROVIDER, who.forgot.email, PROBE_PASSWORD);
  await expect(view(page, "password")).toContainText(
    "Email or password is incorrect.",
    { timeout: 20_000 },
  );
  await submitPassword(page, PROVIDER, who.forgot.email, NEW_PASSWORD);
  await expectSignedIn(page, who.forgot.user);
});

test("Change in Profile sends the reset link to the account's own address", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await signIn(page, who.change);
  const change = page.getByRole("button", { name: "Change password" });
  await change.click();
  await expect(page).toHaveURL(
    new RegExp(`^${PROVIDER}/challenge\\?scope=fresh`, "u"),
  );
  await expect(page).toHaveURL(`${PROVIDER}/key/profile`, { timeout: 30_000 });
  await expectSignedIn(page, who.change.user);

  await change.click();
  await expect(
    view(page, "profile").getByText(
      `We sent a reset link to ${who.change.email}. It lasts 15 minutes.`,
    ),
  ).toBeVisible({ timeout: 20_000 });

  const link = linkFor(who.change, "PASSWORD_RESET");
  await page.goto(link);
  await view(page, "reset").getByLabel("New password").fill(NEW_PASSWORD);
  await goKey(page).click();
  await expect(view(page, "reset")).toContainText("Password updated.", {
    timeout: 30_000,
  });
  await submitPassword(page, PROVIDER, who.change.email, NEW_PASSWORD);
  await expectSignedIn(page, who.change.user);
});
