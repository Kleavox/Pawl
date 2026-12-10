import { expect, test, type Page } from "@playwright/test";

import {
  expectSignedIn,
  goKey,
  PROVIDER,
  setCode,
  stamp,
  typeCode,
  view,
} from "./pass-account";
import { person, seed, type Provider } from "./support/accounts";
import { fakeProvider } from "./support/client";
import { still } from "./support/motion";

const who = {
  code: person("offercode"),
  google: person("offergoogle", { linked: ["google"] }),
  github: person("offergithub", { linked: ["github"] }),
};

const SNOOZE = "pawl.passkey-offer";

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

async function codeFor(page: Page, email: string): Promise<void> {
  await page.goto(`${PROVIDER}/`);
  await expect(view(page, "methods")).toBeVisible({ timeout: 20_000 });
  await view(page, "methods").locator("[data-method='email']").click();
  await view(page, "email").getByLabel("Email").fill(email);
  await view(page, "email").getByRole("button", { name: "Send code" }).click();
  await expect(view(page, "code")).toBeVisible({ timeout: 20_000 });
  setCode(email);
  await typeCode(page, "123456");
}

async function expectNoOffer(page: Page): Promise<void> {
  await still(page);
  await expect(view(page, "offer")).toBeHidden();
  expect(await page.evaluate((key) => localStorage.getItem(key), SNOOZE)).toBe(
    null,
  );
}

test("an email code sign-in offers a passkey once, and Not now goes on to the key", async ({
  page,
}) => {
  await codeFor(page, who.code.email);
  const offer = view(page, "offer");
  await expect(offer).toBeVisible({ timeout: 20_000 });
  await expect(
    offer.getByRole("heading", { name: "Make it one touch." }),
  ).toBeVisible();
  await offer.getByRole("button", { name: /Not now/ }).click();
  await expectSignedIn(page, who.code.user);
  expect(
    Number(await page.evaluate((key) => localStorage.getItem(key), SNOOZE)),
  ).toBeGreaterThan(Date.now() + 29 * 24 * 60 * 60 * 1000);
});

test("a new key's welcome step ends at the key, with no passkey offer", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await codeFor(page, `offerwelcome-${stamp()}@example.com`);
  const welcome = view(page, "welcome");
  await expect(welcome).toBeVisible({ timeout: 20_000 });
  const username = `offerwelcome${stamp()}`;
  await welcome.locator('input[name="username"]').fill(username);
  await goKey(page).click();
  const skip = view(page, "welcome-key").getByRole("button", { name: "Skip" });
  const profile = view(page, "profile");
  await expect(skip.or(profile)).toBeVisible({ timeout: 20_000 });
  if (await skip.isVisible()) await skip.click();
  await expectSignedIn(page, username);
  await expectNoOffer(page);
});

for (const provider of [
  "google",
  "github",
] as const satisfies readonly Provider[]) {
  test(`a ${provider} return goes straight to the key, with no passkey offer`, async ({
    page,
    context,
  }) => {
    const member = who[provider];
    await fakeProvider(context, provider, {
      subject: member.subject,
      email: member.email,
      name: `Offer ${provider}`,
    });
    await page.goto(`${PROVIDER}/`);
    await expect(view(page, "methods")).toBeVisible({ timeout: 20_000 });
    await view(page, "methods").locator(`[data-method='${provider}']`).click();
    await expectSignedIn(page, member.user);
    await expectNoOffer(page);
  });
}
