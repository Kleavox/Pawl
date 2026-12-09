import { expect, test, type Page } from "@playwright/test";

import {
  confirmByCode,
  goKey,
  openSection,
  PROVIDER,
  RELYING_PARTY,
  signIn,
  view,
} from "./pass-account";
import { confirmationLapsed, person, seed } from "./support/accounts";

const who = {
  owner: person("registrar", { role: "ADMIN" }),
  member: person("member"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

interface Listed {
  id: string;
  name: string;
  trust: string;
  redirectUris: string[];
}

async function listed(page: Page): Promise<Listed[]> {
  const found = await page.request.get(`${PROVIDER}/api/registry/clients`);
  expect(found.status()).toBe(200);
  return ((await found.json()) as { clients: Listed[] }).clients;
}

async function reveal(page: Page, name: string) {
  const registry = view(page, "registry");
  const edit = registry.getByRole("button", { name: `Edit ${name}` });
  const next = registry.getByRole("button", { name: "Next page" });
  for (let step = 0; step < 20; step += 1) {
    if (await edit.isVisible()) break;
    if (
      (await next.count()) === 0 ||
      (await next.getAttribute("aria-disabled")) === "true"
    ) {
      break;
    }
    await next.click();
  }
  await expect(edit).toBeVisible();
  return edit;
}

async function secretIsOnPage(page: Page, secret: string): Promise<boolean> {
  return page.evaluate(
    (text) => document.documentElement.outerHTML.includes(text),
    secret,
  );
}

async function register(
  page: Page,
  name: string,
  trust: "First-party" | "Outside",
) {
  const address = `${RELYING_PARTY}/${name.toLowerCase().replaceAll(" ", "-")}`;
  await view(page, "registry")
    .getByRole("button", { name: "Register an app" })
    .click();
  const identity = view(page, "registry-name");
  await expect(identity).toContainText("New app — name.");
  await identity.getByLabel("Name").fill(name);
  await identity.getByLabel("Address").fill(address);
  await goKey(page).click();

  const kind = view(page, "registry-trust");
  await expect(kind).toContainText("New app — trust.");
  await expect(
    kind.locator('[data-card="outside"] [data-current]'),
  ).toBeVisible();
  if (trust === "First-party") {
    await kind.getByRole("button", { name: "Choose First-party" }).click();
    await expect(
      kind.locator('[data-card="first_party"] [data-current]'),
    ).toBeVisible();
  }
  await goKey(page).click();

  const back = view(page, "registry-return");
  await expect(back).toContainText("New app — return.");
  await expect(back.getByLabel("Return address")).toHaveValue(
    `${address}/auth/callback`,
  );
  return { address, back };
}

test("the owner registers an app in four steps; the secret is shown once, copyable, and gone after Done", async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, who.owner);
  await expect(page.getByRole("tab", { name: "05 REGISTRY" })).toBeVisible();
  await openSection(page, "Registry");

  const name = person("shownonce").user;
  const { address, back } = await register(page, name, "First-party");
  await confirmByCode(page, who.owner, () => goKey(page).click());

  const shown = view(page, "registry-secret");
  await expect(shown).toBeVisible({ timeout: 20_000 });
  await expect(shown).toContainText("New app — the secret.");
  await expect(shown).toContainText("It is not shown again.");
  const [clientId, secret] = await shown.locator("dd span").allTextContents();
  expect(clientId).toMatch(/^[a-z2-7]{12}$/u);
  expect(secret!.length).toBeGreaterThan(30);

  await shown.getByRole("button", { name: "Copy secret" }).click();
  await expect(shown).toContainText("Copied to the clipboard at ");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
    secret,
  );

  const made = (await listed(page)).find((each) => each.id === clientId);
  expect(made).toMatchObject({
    name,
    trust: "first_party",
    redirectUris: [`${address}/auth/callback`],
  });
  expect(
    JSON.stringify(await listed(page)),
    "the list never carries a secret",
  ).not.toContain(secret);
  expect(await secretIsOnPage(page, secret!)).toBe(true);

  await shown.getByRole("button", { name: "Done" }).click();
  await expect(view(page, "registry")).toBeVisible();
  expect(
    await secretIsOnPage(page, secret!),
    "the secret is not in the page after Done",
  ).toBe(false);
  await reveal(page, name);
  await expect(back).toBeHidden();
});

test("a secret that is on screen is wiped when the page is hidden, and cannot be shown again", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.owner);
  await openSection(page, "Registry");
  const name = person("wiped").user;
  await register(page, name, "Outside");
  await confirmByCode(page, who.owner, () => goKey(page).click());

  const shown = view(page, "registry-secret");
  await expect(shown).toBeVisible({ timeout: 20_000 });
  const [, secret] = await shown.locator("dd span").allTextContents();
  expect(await secretIsOnPage(page, secret!)).toBe(true);

  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(shown).toContainText(
    "The secret was not kept when this page was left, and it cannot be shown again.",
  );
  expect(await secretIsOnPage(page, secret!)).toBe(false);
  await expect(shown.getByRole("button", { name: "Copy secret" })).toHaveCount(
    0,
  );
  await shown.getByRole("button", { name: "Done" }).click();
  await expect(view(page, "registry")).toBeVisible();
  expect(await secretIsOnPage(page, secret!)).toBe(false);
  await reveal(page, name);
});

test("Edit changes the name and return address, and trust is read-only", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.owner);
  await openSection(page, "Registry");
  const name = person("editable").user;
  await register(page, name, "First-party");
  await confirmByCode(page, who.owner, () => goKey(page).click());
  const shown = view(page, "registry-secret");
  await expect(shown).toBeVisible({ timeout: 20_000 });
  const [clientId] = await shown.locator("dd span").allTextContents();
  await shown.getByRole("button", { name: "Done" }).click();

  await (await reveal(page, name)).click();
  const identity = view(page, "registry-name");
  await expect(identity).toContainText("Edit app — name.");
  const renamed = `${name}_b`;
  await identity.getByLabel("Name").fill(renamed);
  await goKey(page).click();

  const kind = view(page, "registry-trust");
  await expect(kind).toContainText("Edit app — trust.");
  await expect(kind.getByRole("button", { name: /^Choose/u })).toHaveCount(0);
  await expect(
    kind.locator('[data-card="first_party"] [data-current]'),
  ).toBeVisible();
  await expect(
    kind.locator('[data-card="outside"] [data-current]'),
  ).toHaveCount(0);
  await expect(kind).toContainText(
    "Trust cannot change once an app is registered. Register a new app to change it.",
  );
  await goKey(page).click();

  const back = view(page, "registry-return");
  await expect(back).toContainText("Edit app — return.");
  const returnTo = `${RELYING_PARTY}/${name}/elsewhere`;
  await back.getByLabel("Return address").fill(returnTo);
  confirmationLapsed(who.owner);
  await confirmByCode(page, who.owner, () => goKey(page).click());

  await expect(shown).toBeVisible({ timeout: 20_000 });
  await expect(shown).toContainText("Edit app — saved.");
  await expect(shown).toContainText("Its secret is unchanged.");
  await expect(shown).not.toContainText("Client secret");
  await shown.getByRole("button", { name: "Done" }).click();

  const changed = (await listed(page)).find((each) => each.id === clientId);
  expect(changed).toMatchObject({
    name: renamed,
    trust: "first_party",
    redirectUris: [returnTo],
  });
  const forced = await page.request.patch(
    `${PROVIDER}/api/registry/clients/${clientId}`,
    { data: { trust: "outside" } },
  );
  expect(forced.status()).toBe(400);
  expect((await listed(page)).find((each) => each.id === clientId)?.trust).toBe(
    "first_party",
  );
});

test.describe("a member who is not the owner", () => {
  test("never sees the registry, and the server refuses its API", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, who.member);
    await expect(page.getByRole("tab")).toHaveCount(4);
    await expect(page.getByRole("tab", { name: "05 REGISTRY" })).toHaveCount(0);
    await page.goto(`${PROVIDER}/key/registry`);
    await expect(view(page, "registry")).toHaveCount(0);
    await expect(page.locator("[data-view-panel]:visible")).toHaveCount(1);
    await expect(page.getByRole("tab", { name: "05 REGISTRY" })).toHaveCount(0);

    const body = {
      name: "Sneaky",
      redirectUris: [`${RELYING_PARTY}/sneaky/callback`],
    };
    const refused = [
      await page.request.get(`${PROVIDER}/api/registry/clients`),
      await page.request.post(`${PROVIDER}/api/registry/clients`, {
        data: body,
      }),
      await page.request.patch(`${PROVIDER}/api/registry/clients/fixture-app`, {
        data: { name: "Taken over" },
      }),
      await page.request.delete(
        `${PROVIDER}/api/registry/clients/fixture-app`,
        {
          data: {},
        },
      ),
    ];
    for (const answer of refused) {
      expect(answer.status(), answer.url()).toBe(403);
      expect(await answer.json()).toMatchObject({ code: "forbidden" });
    }

    const guest = [
      await request.get(`${PROVIDER}/api/registry/clients`),
      await request.post(`${PROVIDER}/api/registry/clients`, { data: body }),
    ];
    for (const answer of guest) {
      expect(answer.status(), answer.url()).toBe(401);
    }
  });
});
