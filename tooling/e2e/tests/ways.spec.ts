import { expect, test } from "@playwright/test";

import {
  clearRateLimits,
  confirmByCode,
  expectSignedIn,
  freshAccount,
  goKey,
  passSql,
  PROBE_PASSWORD,
  PROVIDER,
  skipOffer,
  view,
} from "./pass-account";

test("a new key: the name is checked once typing stops, twelve teeth fill, then the tab waits for the link and moves on when it is opened", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  clearRateLimits();
  const stamp = Date.now().toString().slice(-6);
  const username = `probeway${stamp}`;
  const email = `probeway-${stamp}@example.com`;
  const names: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/api/username")) names.push(request.url());
  });

  await page.goto(`${PROVIDER}/`);
  await view(page, "methods")
    .getByRole("button", { name: "Create one" })
    .click();
  const who = view(page, "register");
  await who.locator('input[name="username"]').pressSequentially(username, {
    delay: 40,
  });
  await expect(who).toContainText("✓ Free.", { timeout: 10_000 });
  expect(names).toHaveLength(1);
  await who.locator('input[name="email"]').fill(email);
  await goKey(page).click();

  const key = view(page, "register-key");
  await key.locator('input[name="password"]').fill(PROBE_PASSWORD);
  await expect(
    key.locator('[data-part="rack"] [data-part="tooth"][data-state="done"]'),
  ).toHaveCount(12);
  await expect(key).toContainText("✓ Twelve or more.");
  await goKey(page).click();
  await expect(view(page, "waiting")).toBeVisible({ timeout: 20_000 });
  await expect(view(page, "waiting")).toContainText(`Sent to ${email}.`);
  await expect(view(page, "waiting")).toContainText(
    "Opened it on another device? Come back and sign in.",
  );

  passSql(
    `UPDATE users SET email_verified_at = datetime('now') WHERE email = '${email}'`,
  );
  const link = await context.newPage();
  await link.goto(`${PROVIDER}/health`);
  await link.evaluate(() =>
    new BroadcastChannel("pawl").postMessage({ type: "verified" }),
  );
  await expect(view(page, "password")).toBeVisible({ timeout: 20_000 });
  await expect(view(page, "password")).toContainText(
    "Link opened. Sign in to go on.",
  );
  await expect(view(page, "password")).not.toContainText(/verified/iu);
  await expect(view(page, "password").getByLabel("Email")).toHaveValue(email);
});

test("a taken name gets a revision cloud", async ({ page }) => {
  const account = await freshAccount(page, "probetaken");
  await page.goto(`${PROVIDER}/`);
  await view(page, "methods")
    .getByRole("button", { name: "Create one" })
    .click();
  const who = view(page, "register");
  await who.locator('input[name="username"]').fill(account.user);
  await expect(who).toContainText("Taken.", { timeout: 10_000 });
  await expect(who.locator('[data-part="cloud"]')).toBeVisible();
  await expect(goKey(page)).toHaveAttribute("aria-disabled", "true");
});

test("the wrong address is corrected from the same browser: the name stays free, the new address gets the link and the key is finished", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  clearRateLimits();
  await skipOffer(page);
  const stamp = Date.now().toString().slice(-6);
  const username = `probewrong${stamp}`;
  const typo = `typo-${stamp}@example.com`;
  const email = `probewrong-${stamp}@example.com`;

  await page.goto(`${PROVIDER}/`);
  await view(page, "methods")
    .getByRole("button", { name: "Create one" })
    .click();
  const who = view(page, "register");
  await who.locator('input[name="username"]').fill(username);
  await who.locator('input[name="email"]').fill(typo);
  await goKey(page).click();
  await view(page, "register-key")
    .locator('input[name="password"]')
    .fill(PROBE_PASSWORD);
  await goKey(page).click();
  await expect(view(page, "waiting")).toContainText(`Sent to ${typo}.`, {
    timeout: 20_000,
  });

  await view(page, "waiting")
    .getByRole("button", { name: /Wrong address/ })
    .click();
  await expect(who).toBeVisible();
  await expect(who.getByLabel("Email")).toBeFocused();
  await expect(who.getByLabel("Username")).toHaveValue(username);
  await expect(who).toContainText("✓ Free.", { timeout: 10_000 });
  await who.locator('input[name="email"]').fill(email);
  await goKey(page).click();
  await view(page, "register-key")
    .locator('input[name="password"]')
    .fill(PROBE_PASSWORD);
  await goKey(page).click();
  await expect(view(page, "waiting")).toContainText(`Sent to ${email}.`, {
    timeout: 20_000,
  });

  passSql(
    `UPDATE users SET email_verified_at = datetime('now') WHERE email = '${email}'`,
  );
  const link = await context.newPage();
  await link.goto(`${PROVIDER}/health`);
  await link.evaluate(() =>
    new BroadcastChannel("pawl").postMessage({ type: "verified" }),
  );
  const again = view(page, "password");
  await expect(again).toBeVisible({ timeout: 20_000 });
  await expect(again.getByLabel("Email")).toHaveValue(email);
  await again.locator('input[name="password"]').fill(PROBE_PASSWORD);
  await goKey(page).click();
  await expectSignedIn(page, username);
});

test("a passkey is offered once after a password sign-in, and Not now is remembered for thirty days", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const account = await freshAccount(page, "probeoffer");
  await page.goto(`${PROVIDER}/`);
  await view(page, "methods").locator("[data-method='password']").click();
  const form = view(page, "password");
  await form.locator('input[name="email"]').fill(account.email);
  await form.locator('input[name="password"]').fill(PROBE_PASSWORD);
  await goKey(page).click();

  const offer = view(page, "offer");
  await expect(offer).toBeVisible({ timeout: 20_000 });
  await expect(
    offer.getByRole("heading", { name: "Make it one touch." }),
  ).toBeVisible();
  await offer.getByRole("button", { name: /Not now/ }).click();
  await expectSignedIn(page, account.user);
  const until = await page.evaluate(() =>
    Number(localStorage.getItem("pawl.passkey-offer")),
  );
  expect(until).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);
});

test("Add a passkey in the offer registers it, stamps KEY CUT and goes on", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const account = await freshAccount(page, "probecut");
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send(
    "WebAuthn.addVirtualAuthenticator",
    {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
      },
    },
  );
  await page.goto(`${PROVIDER}/`);
  await view(page, "methods").locator("[data-method='password']").click();
  const form = view(page, "password");
  await form.locator('input[name="email"]').fill(account.email);
  await form.locator('input[name="password"]').fill(PROBE_PASSWORD);
  await goKey(page).click();

  const offer = view(page, "offer");
  await expect(offer).toBeVisible({ timeout: 20_000 });
  await page.evaluate(() => {
    const seen = window as unknown as { stamped: boolean };
    seen.stamped = false;
    new MutationObserver(() => {
      if (document.querySelector('[data-kind="key-cut"]')) seen.stamped = true;
    }).observe(document.body, { childList: true, subtree: true });
  });
  await confirmByCode(page, account, () =>
    offer.getByRole("button", { name: /Add a passkey/ }).click(),
  );
  await expectSignedIn(page, account.user);
  expect(
    await page.evaluate(
      () => (window as unknown as { stamped: boolean }).stamped,
    ),
    "the KEY CUT stamp was drawn before the hand-off",
  ).toBe(true);
  const added = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
  expect(added.credentials).toHaveLength(1);
});
