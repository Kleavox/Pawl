import { expect } from "@playwright/test";

import {
  backKey,
  confirmByCode,
  expectSignedIn,
  goKey,
  openSection,
  PROBE_PASSWORD,
  PROVIDER,
  reachCode,
  setCode,
  signIn,
  typeCode,
  view,
} from "./pass-account";
import {
  confirmationLapsed,
  keyAdded,
  person,
  seed,
  signedOutHere,
} from "./support/accounts";
import { test } from "./support/authenticator";

const who = {
  offered: person("offered"),
  kept: person("kept"),
  called: person("called"),
  table: person("table"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

test("the offer after a password sign-in adds a passkey, and Security lists it", async ({
  page,
  authenticator,
}) => {
  test.setTimeout(180_000);
  await page.goto(`${PROVIDER}/`);
  await view(page, "methods").locator("[data-method='password']").click();
  const form = view(page, "password");
  await form.locator('input[name="email"]').fill(who.offered.email);
  await form.locator('input[name="password"]').fill(PROBE_PASSWORD);
  await goKey(page).click();

  const offer = view(page, "offer");
  await expect(offer).toBeVisible({ timeout: 20_000 });
  await confirmByCode(page, who.offered, () =>
    offer.getByRole("button", { name: "Add a passkey" }).click(),
  );
  await expectSignedIn(page, who.offered.user);
  expect(await authenticator.credentials()).toHaveLength(1);

  await openSection(page, "Security");
  await expect(
    view(page, "security").locator("li").filter({ hasText: "Passkey ·" }),
  ).toHaveCount(1);
  const listed = await page.request.get(`${PROVIDER}/api/passkeys`);
  expect(
    ((await listed.json()) as { passkeys: unknown[] }).passkeys,
  ).toHaveLength(1);
});

test("Security calls a person with no passkey to add one, and the passkey it adds signs them in", async ({
  page,
  authenticator,
}) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    PublicKeyCredential.isConditionalMediationAvailable = async () => false;
  });
  await signIn(page, who.called);
  await openSection(page, "Security");
  const security = view(page, "security");
  const call = security.locator('[data-part="banner"]');
  await expect(call).toContainText("fingerprint, face or PIN", {
    timeout: 20_000,
  });
  const add = security.getByRole("button", { name: "Add a passkey" });
  await expect(add).toHaveAttribute("data-kind", "primary");
  const firstRow = security.locator("li").first();
  expect(
    (await add.boundingBox())!.y,
    "the call to action sits above the list",
  ).toBeLessThan((await firstRow.boundingBox())!.y);

  await confirmByCode(page, who.called, () => add.click());
  await expect(security.getByText("Passkey added.")).toBeVisible({
    timeout: 20_000,
  });
  await expect(call).toHaveCount(0);
  await expect(
    security.locator("li").filter({ hasText: "Passkey ·" }),
  ).toHaveCount(1);
  expect(await authenticator.credentials()).toHaveLength(1);

  await signedOutHere(page);
  const before = await authenticator.signCount();
  await page.goto(`${PROVIDER}/`);
  await view(page, "methods").locator("[data-method='passkey']").click();
  await expectSignedIn(page, who.called.user);
  expect(await authenticator.signCount()).toBeGreaterThan(before);
});

test("a passkey is added from Security, and removing it asks for the safety catch, then goes through once", async ({
  page,
  authenticator,
}) => {
  test.setTimeout(240_000);
  await keyAdded(page, who.kept);
  expect(await authenticator.credentials()).toHaveLength(1);
  const security = view(page, "security");
  const keys = security.locator("li").filter({ hasText: "Passkey ·" });
  await expect(keys).toHaveCount(1);

  confirmationLapsed(who.kept);
  const removals: number[] = [];
  page.on("response", (response) => {
    if (
      response.request().method() === "DELETE" &&
      response.url().startsWith(`${PROVIDER}/api/passkeys/`)
    ) {
      removals.push(response.status());
    }
  });
  await keys.getByRole("button", { name: /^Remove passkey/u }).click();
  const asked = view(page, "catch");
  await expect(asked).toBeVisible({ timeout: 20_000 });
  await expect(asked).toContainText(
    "This can’t be undone, so we ask again. Good for 5 minutes.",
  );
  expect(removals, "the first try was refused").toEqual([409]);
  await asked.getByRole("button", { name: "Use a passkey" }).click();

  await expect(security.getByText("Passkey removed.")).toBeVisible({
    timeout: 20_000,
  });
  await expect(keys).toHaveCount(0);
  expect(removals, "then the same action ran once").toEqual([409, 200]);
  const listed = await page.request.get(`${PROVIDER}/api/passkeys`);
  expect(await listed.json()).toEqual({ passkeys: [] });
});

test("recent sign-ins are shown in the revision table, newest first", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  await signIn(page, who.table);
  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  await reachCode(other, who.table.email);
  setCode(who.table.email);
  await typeCode(other, "123456");
  await expectSignedIn(other, who.table.user);
  await elsewhere.close();

  await openSection(page, "Security");
  const security = view(page, "security");
  const latest = security.locator("li").filter({ hasText: "Recent sign-ins" });
  await expect(latest).toContainText(/ · email code · /u, { timeout: 20_000 });
  await latest.getByRole("button", { name: "Revisions" }).click();

  const rows = page.locator('[data-part="revisions"] tbody tr');
  await expect(rows.nth(0).locator("td")).toHaveText([
    "B",
    / · email code$/u,
    /\S/u,
  ]);
  await expect(rows.nth(1).locator("td")).toHaveText([
    "A",
    / · password$/u,
    /\S/u,
  ]);
  await expect(rows.nth(2).locator("td")).toHaveText(["", "", ""]);

  await backKey(page, "revisions").click();
  await expect(security).toBeVisible();
});
