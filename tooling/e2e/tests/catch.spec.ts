import { expect, type Browser, type Page } from "@playwright/test";

import {
  backKey,
  confirmByCode,
  openSection,
  PROVIDER,
  signIn,
  view,
} from "./pass-account";
import { confirmationLapsed, keyAdded, person, seed } from "./support/accounts";
import { test } from "./support/authenticator";

const who = {
  plain: person("plain"),
  coded: person("coded"),
  keyed: person("keyed"),
  backed: person("backed"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

interface Seen {
  revokes: number[];
  confirms: number[];
}

function watch(page: Page): Seen {
  const seen: Seen = { revokes: [], confirms: [] };
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname === "/api/sessions/revoke-all") {
      seen.revokes.push(response.status());
    } else if (/^\/api\/confirm\/(otp|passkey)\/verify$/u.test(pathname)) {
      seen.confirms.push(response.status());
    }
  });
  return seen;
}

async function otherDevice(
  browser: Browser,
  who: { user: string; email: string },
) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, who);
  return { context, page };
}

async function aliveElsewhere(page: Page): Promise<boolean> {
  const session = await page.request.get(`${PROVIDER}/api/session`);
  return ((await session.json()) as { authenticated: boolean }).authenticated;
}

test("a password does not confirm: the server asks for a passkey or a code", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, who.plain);
  const asked = await page.request.post(`${PROVIDER}/api/sessions/revoke-all`, {
    data: { keepCurrent: true },
  });
  expect(asked.status()).toBe(409);
  expect(await asked.json()).toMatchObject({
    code: "confirmation_required",
    needs: ["passkey", "code"],
  });
  expect(await aliveElsewhere(page)).toBe(true);
});

test("a stale confirmation asks for a code, then the original action completes exactly once", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.coded);
  const other = await otherDevice(browser, who.coded);
  const seen = watch(page);

  await openSection(page, "Devices");
  await expect(view(page, "devices").locator("li")).toHaveCount(2);
  await confirmByCode(page, who.coded, () =>
    view(page, "devices")
      .getByRole("button", { name: "Sign out everywhere else" })
      .click(),
  );
  await expect(
    view(page, "devices").getByText("Signed out everywhere else."),
  ).toBeVisible({ timeout: 20_000 });
  expect(seen.revokes, "refused once, then done once").toEqual([409, 200]);
  expect(seen.confirms).toEqual([200]);
  expect(await aliveElsewhere(other.page)).toBe(false);
  expect(await aliveElsewhere(page)).toBe(true);
  await other.context.close();
});

test("a stale confirmation asks for a passkey too, and the original action completes exactly once", async ({
  page,
  browser,
  authenticator,
}) => {
  test.setTimeout(300_000);
  await keyAdded(page, who.keyed);
  const other = await otherDevice(browser, who.keyed);
  const before = await authenticator.signCount();
  confirmationLapsed(who.keyed);
  const seen = watch(page);

  await openSection(page, "Devices");
  await expect(view(page, "devices").locator("li")).toHaveCount(2);
  await view(page, "devices")
    .getByRole("button", { name: "Sign out everywhere else" })
    .click();
  const asked = view(page, "catch");
  await expect(asked).toBeVisible({ timeout: 20_000 });
  await expect(asked).toContainText(
    "This one needs a fresh check. Good for 5 minutes.",
  );
  await asked.getByRole("button", { name: "Use a passkey" }).click();
  await expect(
    view(page, "devices").getByText("Signed out everywhere else."),
  ).toBeVisible({ timeout: 20_000 });

  expect(seen.revokes, "refused once, then done once").toEqual([409, 200]);
  expect(seen.confirms).toEqual([200]);
  expect(await authenticator.signCount()).toBeGreaterThan(before);
  expect(await aliveElsewhere(other.page)).toBe(false);
  expect(await aliveElsewhere(page)).toBe(true);
  await other.context.close();
});

test("going back from the catch sends nothing, and the action does not run behind it", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.backed);
  const other = await otherDevice(browser, who.backed);
  const seen = watch(page);

  await openSection(page, "Devices");
  await expect(view(page, "devices").locator("li")).toHaveCount(2);
  await view(page, "devices")
    .getByRole("button", { name: "Sign out everywhere else" })
    .click();
  await expect(view(page, "catch")).toBeVisible({ timeout: 20_000 });
  await backKey(page, "catch").click();
  await expect(view(page, "devices")).toBeVisible();
  await expect(view(page, "devices").locator("li")).toHaveCount(2);
  expect(seen.revokes).toEqual([409]);
  expect(seen.confirms).toEqual([]);
  expect(await aliveElsewhere(other.page)).toBe(true);
  await other.context.close();
});
