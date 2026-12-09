import { expect, test, type Page } from "@playwright/test";

import {
  expectSignedIn,
  goKey,
  PROBE_PASSWORD,
  PROVIDER,
  reachCode,
  setCode,
  skipOffer,
  typeCode,
  view,
  type PassAccount,
} from "./pass-account";
import { linkFor, person, seed } from "./support/accounts";

const taken = person("taken");

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed([taken]);
});

async function cutKey(page: Page, who: PassAccount): Promise<void> {
  await skipOffer(page);
  await page.goto(`${PROVIDER}/`);
  await view(page, "methods")
    .getByRole("button", { name: "Create one" })
    .click();
  const form = view(page, "register");
  await form.locator('input[name="username"]').fill(who.user);
  await form.locator('input[name="email"]').fill(who.email);
  await goKey(page).click();
  await view(page, "register-key")
    .locator('input[name="password"]')
    .fill(PROBE_PASSWORD);
  await goKey(page).click();
  await expect(view(page, "waiting")).toContainText(`Sent to ${who.email}.`, {
    timeout: 20_000,
  });
}

async function openLink(page: Page, link: string): Promise<void> {
  await page.goto(link);
  await page.getByRole("button", { name: "Verify", exact: true }).click();
}

test("the username is checked as it is typed: taken, free and refused by the server", async ({
  page,
}) => {
  const free = person("free");
  const asked: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname === "/api/username") {
      asked.push(url.searchParams.get("name") ?? "");
    }
  });
  await page.goto(`${PROVIDER}/`);
  await view(page, "methods")
    .getByRole("button", { name: "Create one" })
    .click();
  const form = view(page, "register");

  await form.locator('input[name="username"]').fill(taken.user);
  await expect(form).toContainText("Taken.", { timeout: 10_000 });
  await expect(form.locator('[data-part="cloud"]')).toBeVisible();
  await expect(goKey(page)).toHaveAttribute("aria-disabled", "true");

  await form.locator('input[name="username"]').fill(free.user);
  await expect(form).toContainText("✓ Free.", { timeout: 10_000 });
  await expect(goKey(page)).not.toHaveAttribute("aria-disabled", "true");
  expect(asked).toEqual([taken.user, free.user]);

  const reserved = await page.request.get(`${PROVIDER}/api/username?name=pawl`);
  expect(reserved.status()).toBe(400);
  const refusal = ((await reserved.json()) as { message: string }).message;
  await form.locator('input[name="username"]').fill("pawl");
  await expect(form).toContainText(refusal, { timeout: 10_000 });
  await expect(goKey(page)).toHaveAttribute("aria-disabled", "true");

  const answers = await Promise.all(
    [taken.user, free.user].map(async (name) =>
      (await page.request.get(`${PROVIDER}/api/username?name=${name}`)).json(),
    ),
  );
  expect(answers).toEqual([{ available: false }, { available: true }]);
});

test("a new key is cut in two steps, and the link opened in this browser says so: sign in, and the password works", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const me = person("same");
  await cutKey(page, me);
  await expect(view(page, "waiting")).toContainText(
    "This tab moves on by itself the moment you open the link in this browser.",
  );

  const link = linkFor(me, "EMAIL");
  const opened = await context.newPage();
  await openLink(opened, link);
  await expect(
    opened.getByText("Email verified. You can now sign in."),
  ).toBeVisible({ timeout: 20_000 });

  const password = view(page, "password");
  await expect(password).toBeVisible({ timeout: 20_000 });
  await expect(password).toContainText("Link opened. Sign in to go on.");
  await expect(password.getByLabel("Email")).toHaveValue(me.email);
  await password.locator('input[name="password"]').fill(PROBE_PASSWORD);
  await goKey(page).click();
  await expectSignedIn(page, me.user);
});

test("a link opened in another browser drops the password, and the way back in is a code", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  const me = person("other");
  await cutKey(page, me);
  const link = linkFor(me, "EMAIL");

  const elsewhere = await browser.newContext();
  const away = await elsewhere.newPage();
  await openLink(away, link);
  await expect(
    away.getByText(
      "This link was not opened in the browser you signed up in, so the password was dropped.",
    ),
  ).toBeVisible({ timeout: 20_000 });
  await elsewhere.close();

  await expect(view(page, "waiting")).toBeVisible();
  await view(page, "waiting").getByRole("button", { name: "Sign in" }).click();
  const password = view(page, "password");
  await password.locator('input[name="email"]').fill(me.email);
  await password.locator('input[name="password"]').fill(PROBE_PASSWORD);
  await goKey(page).click();
  await expect(password).toContainText("Email or password is incorrect.", {
    timeout: 20_000,
  });
  const session = await page.request.get(`${PROVIDER}/api/session`);
  expect(await session.json()).toEqual({ authenticated: false });

  const released = await page.request.get(
    `${PROVIDER}/api/username?name=${me.user}`,
  );
  expect(await released.json()).toEqual({ available: true });

  await page.goto(`${PROVIDER}/`);
  await reachCode(page, me.email);
  setCode(me.email);
  await typeCode(page, "123456");
  const welcome = view(page, "welcome");
  await expect(welcome).toBeVisible({ timeout: 20_000 });
  await welcome.locator('input[name="username"]').fill(me.user);
  await goKey(page).click();
  const key = view(page, "welcome-key");
  await expect(key).toBeVisible({ timeout: 20_000 });
  await key.getByRole("button", { name: "Skip" }).click();
  await expectSignedIn(page, me.user);
});

test("Wrong address? corrects the address, keeps the name, and the old link is dead", async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  const typo = person("typo");
  const right = { ...typo, email: `right-${typo.email}` };
  await cutKey(page, typo);
  const stale = linkFor(typo, "EMAIL");

  await view(page, "waiting")
    .getByRole("button", { name: "Wrong address?" })
    .click();
  const form = view(page, "register");
  await expect(form.getByLabel("Email")).toBeFocused();
  await expect(form.getByLabel("Username")).toHaveValue(typo.user);
  await expect(form).toContainText("✓ Free.", { timeout: 10_000 });
  await form.locator('input[name="email"]').fill(right.email);
  await goKey(page).click();
  await view(page, "register-key")
    .locator('input[name="password"]')
    .fill(PROBE_PASSWORD);
  await goKey(page).click();
  await expect(view(page, "waiting")).toContainText(`Sent to ${right.email}.`, {
    timeout: 20_000,
  });

  const dead = await context.newPage();
  await openLink(dead, stale);
  await expect(dead.getByText("Verification failed")).toBeVisible({
    timeout: 20_000,
  });
  await expect(
    dead.getByText("Verification link is invalid or expired."),
  ).toBeVisible();

  const live = await context.newPage();
  await openLink(live, linkFor(right, "EMAIL"));
  await expect(
    live.getByText("Email verified. You can now sign in."),
  ).toBeVisible({ timeout: 20_000 });
  const password = view(page, "password");
  await expect(password).toBeVisible({ timeout: 20_000 });
  await expect(password.getByLabel("Email")).toHaveValue(right.email);
  await password.locator('input[name="password"]').fill(PROBE_PASSWORD);
  await goKey(page).click();
  await expectSignedIn(page, typo.user);
});
