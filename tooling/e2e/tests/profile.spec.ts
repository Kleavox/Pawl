import { expect, test, type Page } from "@playwright/test";

import { PROVIDER, signIn, view } from "./pass-account";
import { person, seed } from "./support/accounts";

const who = {
  renamer: person("renamer"),
  rival: person("rival"),
  linked: person("linked", { linked: ["google", "github"] }),
  plain: person("plain"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

function row(page: Page, title: string) {
  return view(page, "profile").locator("li").filter({ hasText: title });
}

test("the username is changed from Profile, refused when it is taken, and the old one is free again", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const next = person("renamed").user;
  await signIn(page, who.renamer);
  await expect(row(page, "Username")).toContainText(who.renamer.user);

  await page.getByRole("button", { name: "Change username" }).click();
  const form = view(page, "profile-name");
  await expect(form).toBeVisible();
  await expect(form.getByLabel("Username")).toHaveValue(who.renamer.user);

  await form.getByLabel("Username").fill(who.rival.user);
  await form.getByRole("button", { name: "Save" }).click();
  await expect(form).toContainText("This username is already in use.", {
    timeout: 20_000,
  });
  await expect(form).toBeVisible();

  await form.getByLabel("Username").fill(next);
  await form.getByRole("button", { name: "Save" }).click();
  await expect(view(page, "profile")).toBeVisible({ timeout: 20_000 });
  await expect(
    view(page, "profile").getByText("Username updated."),
  ).toBeVisible();
  await expect(row(page, "Username")).toContainText(next);

  await page.reload();
  await expect(row(page, "Username")).toContainText(next);
  const session = await page.request.get(`${PROVIDER}/api/session`);
  expect(await session.json()).toMatchObject({
    authenticated: true,
    user: { username: next, email: who.renamer.email },
  });
  const freed = await page.request.get(
    `${PROVIDER}/api/username?name=${who.renamer.user}`,
  );
  expect(await freed.json()).toEqual({ available: true });
  const held = await page.request.get(`${PROVIDER}/api/username?name=${next}`);
  expect(await held.json()).toEqual({ available: false });
});

test("linked sign-ins are listed, and an account with none says None", async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await signIn(page, who.linked);
  await expect(row(page, "Linked sign-ins")).toContainText("Google");
  await expect(row(page, "Linked sign-ins")).toContainText("GitHub");
  await expect(row(page, "Linked sign-ins")).not.toContainText("None");
  await expect(row(page, "Password")).toContainText(
    "Set · hashed on your device",
  );
  await expect(row(page, "Email")).toContainText(who.linked.email);

  const other = await (await browser.newContext()).newPage();
  await signIn(other, who.plain);
  await expect(row(other, "Linked sign-ins")).toContainText("None");
  await other.context().close();
});
