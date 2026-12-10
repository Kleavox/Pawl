import { expect, test, type Page } from "@playwright/test";

import { PROVIDER, RELYING_PARTY } from "./pass-account";
import { person, seed } from "./support/accounts";
import { signedInAs } from "./support/client";
import {
  BAD,
  breakClient,
  FAULT,
  mendClient,
  OUTSIDE_LOGIN,
  stateOf,
  type Storage,
} from "./support/pages";

const who = {
  allow: person("plainallow"),
  stay: person("plainstay"),
  leave: person("plainleave"),
};

let allow: Storage;
let stay: Storage;
let leave: Storage;

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  await seed(Object.values(who));
  breakClient();
  allow = await stateOf(browser, who.allow);
  stay = await stateOf(browser, who.stay);
  leave = await stateOf(browser, who.leave);
});

test.afterAll(() => {
  mendClient();
});

const PLAIN = { javaScriptEnabled: false } as const;

async function entered(page: Page, selector: string): Promise<void> {
  for (const el of await page.locator(selector).all()) {
    await expect(el).toHaveCSS("opacity", "1");
  }
}

test("consent is complete with every entrance finished, and Allow goes on", async ({
  browser,
}) => {
  const context = await browser.newContext({ ...PLAIN, storageState: allow });
  const page = await context.newPage();
  await page.goto(OUTSIDE_LOGIN);
  await expect(page.locator("html")).toHaveAttribute("data-framing", "C");
  await expect(
    page.getByRole("heading", { name: "Outside app wants to know you." }),
  ).toBeVisible();
  const rows = page.locator('[data-enter="row"]');
  await expect(rows.getByText(who.allow.user, { exact: true })).toBeVisible();
  await expect(rows.getByText(who.allow.email, { exact: true })).toBeVisible();
  await expect(
    page.getByText(/A private ID, only for Outside app/u),
  ).toBeVisible();
  await entered(page, '[data-enter="row"]');
  await entered(page, '[data-enter="buttons"]');
  await expect(
    page.getByRole("button", { name: "Allow", exact: true }),
  ).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Deny", exact: true }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Allow", exact: true }).click();
  await expect(signedInAs(page, who.allow.user)).toBeVisible({
    timeout: 20_000,
  });
  await context.close();
});

test("the sign-out question is complete, Stay goes back, and Sign out releases and goes on", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const staying = await browser.newContext({ ...PLAIN, storageState: stay });
  const one = await staying.newPage();
  await one.goto(`${RELYING_PARTY}/signout`);
  await one.getByRole("button", { name: "sign out" }).click();
  await expect(
    one.getByRole("heading", { name: "Sign out of Pawl?" }),
  ).toBeVisible();
  await expect(
    one.getByRole("button", { name: "Sign out", exact: true }),
  ).toBeEnabled();
  await one.getByRole("link", { name: "Stay signed in" }).click();
  await expect(one).toHaveURL(`${RELYING_PARTY}/`);
  const alive = await one.request.get(`${PROVIDER}/api/session`);
  expect(await alive.json()).toMatchObject({ authenticated: true });
  await staying.close();

  const leaving = await browser.newContext({ ...PLAIN, storageState: leave });
  const two = await leaving.newPage();
  await two.goto(`${RELYING_PARTY}/signout`);
  await two.getByRole("button", { name: "sign out" }).click();
  await two.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(two.getByRole("heading", { name: "Signed out." })).toBeVisible();
  await expect(two).toHaveURL(`${RELYING_PARTY}/`, { timeout: 10_000 });
  const gone = await two.request.get(`${PROVIDER}/api/session`);
  expect(await gone.json()).toEqual({ authenticated: false });
  await leaving.close();
});

test("the released page, reached with no way on, says so and offers the way back in", async ({
  browser,
}) => {
  const context = await browser.newContext(PLAIN);
  const page = await context.newPage();
  await page.goto(`${PROVIDER}/oauth/logout`);
  await expect(
    page.getByRole("heading", { name: "Signed out." }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: /Sign in again/u }),
  ).toBeVisible();
  await context.close();
});

test("notes 4 and 5 on the drawing are plain links to the sheets", async ({
  browser,
}) => {
  const context = await browser.newContext(PLAIN);
  const page = await context.newPage();
  for (const [name, path, title] of [
    ["See sheet 2: privacy", "/privacy", "Privacy"],
    ["See sheet 3: terms of use", "/terms", "Terms of use"],
  ] as const) {
    await page.goto(`${PROVIDER}/oauth/logout`);
    await expect(
      page.getByRole("heading", { name: "Signed out." }),
    ).toBeVisible();
    await page.getByRole("link", { name }).click();
    await expect(page).toHaveURL(`${PROVIDER}${path}`);
    await expect(
      page.getByRole("heading", { name: title, level: 1 }),
    ).toBeVisible();
  }
  await context.close();
});

test("the 400 page names what the app asked for, and shows no button that needs a script", async ({
  browser,
}) => {
  const context = await browser.newContext(PLAIN);
  const page = await context.newPage();
  const answer = await page.goto(`${PROVIDER}${BAD}`);
  expect(answer?.status()).toBe(400);
  await expect(
    page.getByRole("heading", { name: "An app sent a bad request." }),
  ).toBeVisible();
  await expect(page.getByText("nobody", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("http://127.0.0.1:9/x")).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Copy details/u }),
  ).toBeHidden();
  await context.close();
});

test("the 404 page says what is missing, and the way back is a plain link", async ({
  browser,
}) => {
  const context = await browser.newContext(PLAIN);
  const page = await context.newPage();
  const answer = await page.goto(`${PROVIDER}/settings?x=<b>`);
  expect(answer?.status()).toBe(404);
  await expect(page.getByText("NOT ON THIS DRAWING.")).toBeVisible();
  await expect(
    page.getByText("localhost:8787/settings — no such view"),
  ).toBeVisible();
  await entered(page, '[data-enter="note"]');
  await page.getByRole("link", { name: "Back on the drawing" }).click();
  await expect(page).toHaveURL(`${PROVIDER}/`);
  await context.close();
});

test("the 500 page carries its reference, and Try again is a plain link back to the same address", async ({
  browser,
}) => {
  const context = await browser.newContext(PLAIN);
  const page = await context.newPage();
  const answer = await page.goto(`${PROVIDER}${FAULT}`);
  expect(answer?.status()).toBe(500);
  await expect(
    page.getByRole("heading", { name: "The mechanism stuck." }),
  ).toBeVisible();
  await expect(
    page.getByText(/REFERENCE [0-9A-F]{4}-[0-9A-F]{2}/u),
  ).toBeVisible();
  const again = page.getByRole("link", { name: "Try again" });
  await expect(again).toHaveAttribute("href", `${PROVIDER}${FAULT}`);
  await context.close();
});

test("the sheets read in full on the table, and the link to the other sheet works", async ({
  browser,
}) => {
  const context = await browser.newContext(PLAIN);
  const page = await context.newPage();
  await page.goto(`${PROVIDER}/privacy`);
  await expect(
    page.getByRole("heading", { name: "Privacy", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: /^6 cookies and browser storage$/iu }),
  ).toBeAttached();
  await expect(page.locator('[data-part="parts-list"] tbody tr')).toHaveCount(
    11,
  );
  await expect(
    page.locator('[data-part="retention"] [data-period]'),
  ).toHaveCount(13);
  await page
    .getByRole("link", { name: /^see sheet 3 · terms of use/iu })
    .click();
  await expect(page).toHaveURL(`${PROVIDER}/terms`);
  await expect(
    page.getByRole("heading", { name: "Terms of use", level: 1 }),
  ).toBeVisible();
  await expect(page.locator('[data-part="tolerances"] li')).toHaveCount(12);
  await context.close();
});
