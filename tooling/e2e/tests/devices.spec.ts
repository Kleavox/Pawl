import { expect, test } from "@playwright/test";

import {
  confirmByCode,
  openSection,
  PROVIDER,
  RELYING_PARTY,
  signIn,
  view,
} from "./pass-account";
import { person, seed } from "./support/accounts";
import {
  arrival,
  arrivedAt,
  guestError,
  logoutFor,
  noLogoutFor,
} from "./support/client";

const who = {
  one: person("one"),
  rest: person("rest"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

test("one device is signed out from the list, and only that one", async ({
  page,
  browser,
}) => {
  test.setTimeout(180_000);
  await signIn(page, who.one);
  const elsewhere = await browser.newContext();
  const other = await elsewhere.newPage();
  await signIn(other, who.one);

  await openSection(page, "Devices");
  const rows = view(page, "devices").locator("li");
  await expect(rows).toHaveCount(2);
  const mine = rows.filter({ hasText: "THIS DEVICE" });
  await expect(mine).toHaveCount(1);
  await expect(mine.locator("[data-sign-out]")).toHaveCount(0);
  await expect(view(page, "devices").locator("[data-sign-out]")).toHaveCount(1);

  await view(page, "devices").locator("[data-sign-out]").click();
  await expect(
    view(page, "devices").getByText("Device signed out."),
  ).toBeVisible({ timeout: 20_000 });
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("THIS DEVICE");

  const gone = await other.request.get(`${PROVIDER}/api/session`);
  expect(await gone.json()).toEqual({ authenticated: false });
  const kept = await page.request.get(`${PROVIDER}/api/session`);
  expect(await kept.json()).toMatchObject({ authenticated: true });
  await page.reload();
  await expect(view(page, "devices").locator("li")).toHaveCount(1);
  await elsewhere.close();
});

test("everywhere else: this device stays, and every other session is ended and told by back-channel logout", async ({
  page,
  context,
  browser,
  request,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.rest);
  const rp = await context.newPage();
  await rp.goto(`${RELYING_PARTY}/login`);
  const mine = await arrival(rp, who.rest.user);
  const first = await browser.newContext();
  const second = await browser.newContext();
  const theirs = [
    await arrivedAt(await first.newPage(), who.rest),
    await arrivedAt(await second.newPage(), who.rest),
  ];
  expect(new Set([mine.sid, ...theirs.map((each) => each.sid)]).size).toBe(3);

  await openSection(page, "Devices");
  await expect(view(page, "devices").locator("li")).toHaveCount(3);
  await confirmByCode(page, who.rest, () =>
    view(page, "devices")
      .getByRole("button", { name: "Sign out everywhere else" })
      .click(),
  );
  await expect(
    view(page, "devices").getByText("Signed out everywhere else."),
  ).toBeVisible({ timeout: 20_000 });
  await expect(view(page, "devices").locator("li")).toHaveCount(1);
  await expect(view(page, "devices").locator("li")).toContainText(
    "THIS DEVICE",
  );

  for (const each of theirs) {
    const told = await logoutFor(request, each.sid);
    expect(told.valid).toBe(true);
    expect(told.claims.sub).toBe(each.sub);
  }
  for (const context of [first, second]) {
    const ended = await context.request.get(`${PROVIDER}/api/session`);
    expect(await ended.json()).toEqual({ authenticated: false });
    const page = context.pages()[0]!;
    await page.goto(`${RELYING_PARTY}/login?prompt=none`);
    await expect(guestError(page)).toHaveText("login_required");
  }
  await noLogoutFor(request, mine.sid);

  const kept = await page.request.get(`${PROVIDER}/api/session`);
  expect(await kept.json()).toMatchObject({ authenticated: true });
  await rp.goto(`${RELYING_PARTY}/login?prompt=none`);
  await arrival(rp, who.rest.user);
  await first.close();
  await second.close();
});
