import { expect, test } from "@playwright/test";

import {
  openSection,
  PROVIDER,
  RELYING_PARTY,
  signIn,
  view,
} from "./pass-account";
import { person, seed } from "./support/accounts";
import { arrival, guestError } from "./support/client";

const me = person("apps");

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed([me]);
});

test("a connected outside app is listed, Disconnect removes it, and the app must ask again", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  await signIn(page, me);

  const rp = await context.newPage();
  await rp.goto(`${RELYING_PARTY}/login`);
  await arrival(rp, me.user);
  await rp.goto(`${RELYING_PARTY}/outside/login`);
  await expect(
    rp.getByRole("heading", { name: "Outside app wants to know you." }),
  ).toBeVisible();
  await rp.getByRole("button", { name: "Allow", exact: true }).click();
  const first = await arrival(rp, me.user);
  expect(first.aud).toBe("fixture-outside");

  await openSection(page, "Apps");
  const apps = view(page, "apps");
  const row = apps.locator("li");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Outside app");
  await expect(row).toContainText("127.0.0.1");
  await expect(row).toContainText("openid, email, profile");
  await expect(apps).not.toContainText("Fixture app");
  const listed = await page.request.get(`${PROVIDER}/api/account/grants`);
  expect(
    ((await listed.json()) as { grants: { clientId: string }[] }).grants.map(
      (grant) => grant.clientId,
    ),
  ).toEqual(["fixture-outside"]);

  await apps.getByRole("button", { name: "Disconnect Outside app" }).click();
  await expect(apps.getByText("Outside app disconnected.")).toBeVisible({
    timeout: 20_000,
  });
  await expect(
    apps.getByText("No outside app is connected yet."),
  ).toBeVisible();
  await expect(row).toHaveCount(0);

  const again = await page.request.delete(
    `${PROVIDER}/api/account/grants/fixture-outside`,
    { data: {} },
  );
  expect(again.status()).toBe(404);
  const empty = await page.request.get(`${PROVIDER}/api/account/grants`);
  expect(await empty.json()).toEqual({ grants: [] });

  await rp.goto(`${RELYING_PARTY}/outside/login?prompt=none`);
  await expect(guestError(rp)).toHaveText("consent_required");
  await rp.goto(`${RELYING_PARTY}/outside/login`);
  await expect(
    rp.getByRole("heading", { name: "Outside app wants to know you." }),
  ).toBeVisible();
  await rp.getByRole("button", { name: "Allow", exact: true }).click();
  const back = await arrival(rp, me.user);
  expect(back.sub, "the app's ID for this person is unchanged").toBe(first.sub);

  await openSection(page, "Profile");
  await openSection(page, "Apps");
  await expect(view(page, "apps").locator("li")).toHaveCount(1);
});
