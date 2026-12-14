import { expect, test, type Dialog, type Page } from "@playwright/test";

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
import { dejaVu } from "./support/fonts";

const who = {
  owner: person("registrar", { role: "ADMIN" }),
  setter: person("settings", { role: "ADMIN" }),
  member: person("member"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

test.beforeEach(async ({ context }) => {
  await dejaVu(context);
});

interface Listed {
  id: string;
  name: string;
  trust: string;
  confidential: boolean;
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  backchannelLogoutUri: string | null;
  allowedScopes: string[];
  pkceExemptUntil: string | null;
  access: string;
  allowedEmails: string[];
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function utcDay(iso: string): string {
  const at = new Date(iso);
  return `${at.getUTCDate()} ${MONTHS[at.getUTCMonth()]}`;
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
  await expect(back.getByLabel("Return address", { exact: true })).toHaveValue(
    `${address}/auth/callback`,
  );
  return { address, back };
}

async function spill(page: Page, name: string): Promise<number> {
  return page.evaluate((each) => {
    const panel = document.querySelector<HTMLElement>(
      `[data-view-panel="${each}"]`,
    )!;
    const card = panel.closest<HTMLElement>("[data-detail]")!;
    if (innerWidth < 700) return card.scrollWidth - card.clientWidth;
    let top = 0;
    for (
      let el: HTMLElement | null = panel;
      el !== null && el !== card;
      el = el.offsetParent as HTMLElement | null
    ) {
      top += el.offsetTop;
    }
    return top + panel.offsetHeight - card.clientHeight;
  }, name);
}

async function fits(page: Page, name: string): Promise<void> {
  await expect
    .poll(() => spill(page, name), { message: `${name} ends inside its card` })
    .toBeLessThanOrEqual(0);
  if ((page.viewportSize()?.width ?? 0) < 700) {
    await goKey(page).scrollIntoViewIfNeeded();
    await expect(goKey(page)).toBeInViewport({ ratio: 1 });
  }
}

async function canSpill(page: Page, name: string): Promise<void> {
  await page.evaluate((each) => {
    const probe = document.createElement("div");
    probe.id = "probe";
    probe.style.cssText = "width:3000px;height:3000px";
    document.querySelector(`[data-view-panel="${each}"]`)!.append(probe);
  }, name);
  expect(await spill(page, name), "a wide, tall probe is seen").toBeGreaterThan(
    0,
  );
  await page.evaluate(() => document.getElementById("probe")!.remove());
}

async function toAccess(page: Page, editing = false) {
  const lead = editing ? "Edit app" : "New app";
  await goKey(page).click();
  const more = view(page, "registry-more");
  await expect(more).toContainText(`${lead} — more.`);
  await fits(page, "registry-more");
  await goKey(page).click();
  const access = view(page, "registry-access");
  await expect(access).toContainText(`${lead} — access.`);
  await fits(page, "registry-access");
  return { more, access };
}

async function onWho(page: Page, editing = false) {
  const lead = editing ? "Edit app" : "New app";
  await goKey(page).click();
  const rule = view(page, "registry-who");
  await expect(rule).toContainText(`${lead} — who.`);
  await fits(page, "registry-who");
  return rule;
}

async function toWho(page: Page, editing = false) {
  const steps = await toAccess(page, editing);
  return { ...steps, rule: await onWho(page, editing) };
}

test("the owner registers an app in seven steps; the secret is shown once, copyable, and gone after Done", async ({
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
  await fits(page, "registry-return");
  const { access, rule } = await toWho(page);
  await expect(
    rule.locator('[data-card="everyone"] [data-current]'),
  ).toBeVisible();
  await expect(rule.getByLabel("People and domains")).toHaveCount(0);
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
    access: "everyone",
    allowedEmails: [],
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
  await expect(access).toBeHidden();
  await expect(rule).toBeHidden();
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
  await toWho(page);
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

test("a secret that is on screen is asked about before the page is left, and a refusal keeps it", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.owner);
  await openSection(page, "Registry");
  const name = person("asked").user;
  await register(page, name, "Outside");
  await toWho(page);
  await confirmByCode(page, who.owner, () => goKey(page).click());

  const shown = view(page, "registry-secret");
  await expect(shown).toBeVisible({ timeout: 20_000 });
  const [, secret] = await shown.locator("dd span").allTextContents();
  expect(await secretIsOnPage(page, secret!)).toBe(true);

  const asked: Dialog[] = [];
  page.on("dialog", (dialog) => {
    asked.push(dialog);
    void dialog.dismiss();
  });
  await page
    .goto(`${PROVIDER}/privacy`, { timeout: 5_000 })
    .catch(() => undefined);
  expect(asked.map((dialog) => dialog.type())).toEqual(["beforeunload"]);
  expect(page.url()).toBe(`${PROVIDER}/key/registry`);
  await expect(shown).toBeVisible();
  expect(await secretIsOnPage(page, secret!), "a refusal keeps it").toBe(true);

  await shown.getByRole("button", { name: "Done" }).click();
  await expect(view(page, "registry")).toBeVisible();
  await page.goto(`${PROVIDER}/privacy`);
  expect(asked, "nothing asks once the secret is gone").toHaveLength(1);
  await expect(page).toHaveURL(`${PROVIDER}/privacy`);
});

test("Edit changes the name and return address, and trust is read-only", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.owner);
  await openSection(page, "Registry");
  const name = person("editable").user;
  await register(page, name, "First-party");
  await toWho(page);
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
  await back.getByLabel("Return address", { exact: true }).fill(returnTo);
  await toWho(page, true);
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

test("More, Access and Who set the other addresses, the scopes and who may sign in, and Edit shows them", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.setter);
  await openSection(page, "Registry");
  const name = person("moreset").user;
  const { address, back } = await register(page, name, "Outside");
  const second = `${address}/second`;
  const bye = `${address}/signed-out`;
  const hook = "https://hooks.example.test/backchannel";
  await fits(page, "registry-return");
  await canSpill(page, "registry-return");
  await back.getByLabel("Other return addresses").fill(second);
  await goKey(page).click();
  const more = view(page, "registry-more");
  await expect(more).toContainText("New app — more.");
  await more.getByLabel("Post-logout addresses").fill(bye);
  await more.getByLabel("Back-channel logout address").fill(hook);
  await fits(page, "registry-more");
  await goKey(page).click();
  const access = view(page, "registry-access");
  await expect(access).toContainText("New app — access.");
  await access.getByRole("checkbox", { name: "profile" }).uncheck();
  await fits(page, "registry-access");
  const rule = await onWho(page);
  await expect(rule.getByLabel("People and domains")).toHaveCount(0);
  await rule.getByRole("button", { name: "Choose Only these people" }).click();
  const people = rule.getByLabel("People and domains");
  await people.fill("Sam@Example.org\n\n  @Example.net  \nsam@example.org");
  await fits(page, "registry-who");
  await canSpill(page, "registry-who");
  await confirmByCode(page, who.setter, () => goKey(page).click());

  const shown = view(page, "registry-secret");
  await expect(shown).toBeVisible({ timeout: 20_000 });
  const [clientId] = await shown.locator("dd span").allTextContents();
  await shown.getByRole("button", { name: "Done" }).click();

  expect(
    (await listed(page)).find((each) => each.id === clientId),
  ).toMatchObject({
    confidential: true,
    redirectUris: [`${address}/auth/callback`, second],
    postLogoutRedirectUris: [bye],
    backchannelLogoutUri: hook,
    allowedScopes: ["openid", "email"],
    pkceExemptUntil: null,
    access: "listed",
    allowedEmails: ["sam@example.org", "@example.net"],
  });
  await reveal(page, name);
  await expect(
    view(page, "registry").locator('[data-part="row"]', { hasText: name }),
  ).toContainText("2 listed");

  await (await reveal(page, name)).click();
  await goKey(page).click();
  await goKey(page).click();
  await expect(
    view(page, "registry-return").getByLabel("Other return addresses"),
  ).toHaveValue(second);
  await goKey(page).click();
  const editMore = view(page, "registry-more");
  await expect(editMore).toContainText("Edit app — more.");
  await expect(editMore.getByLabel("Post-logout addresses")).toHaveValue(bye);
  await expect(editMore.getByLabel("Back-channel logout address")).toHaveValue(
    hook,
  );
  await goKey(page).click();
  const edit = view(page, "registry-access");
  await expect(edit).toContainText("Edit app — access.");
  await fits(page, "registry-access");
  await expect(edit.getByRole("checkbox", { name: "email" })).toBeChecked();
  await expect(
    edit.getByRole("checkbox", { name: "profile" }),
  ).not.toBeChecked();
  await expect(edit.getByRole("button", { name: /^Choose/u })).toHaveCount(0);
  await expect(
    edit.locator('[data-card="confidential"] [data-current]'),
  ).toBeVisible();
  await expect(edit.getByRole("checkbox", { name: /Test suite/u })).toHaveCount(
    0,
  );
  await expect(edit).toContainText("PKCE is required.");

  const editWho = await onWho(page, true);
  await expect(
    editWho.locator('[data-card="listed"] [data-current]'),
  ).toBeVisible();
  await expect(editWho.getByLabel("People and domains")).toHaveValue(
    "sam@example.org\n@example.net",
  );
  await editWho.getByRole("button", { name: "Choose Only the owner" }).click();
  await expect(editWho.getByLabel("People and domains")).toHaveCount(0);
  confirmationLapsed(who.setter);
  await confirmByCode(page, who.setter, () => goKey(page).click());
  const saved = view(page, "registry-secret");
  await expect(saved).toBeVisible({ timeout: 20_000 });
  await expect(saved).toContainText("Edit app — saved.");
  await saved.getByRole("button", { name: "Done" }).click();
  expect(
    (await listed(page)).find((each) => each.id === clientId),
  ).toMatchObject({ access: "owner", allowedEmails: [] });
  await reveal(page, name);
  await expect(
    view(page, "registry").locator('[data-part="row"]', { hasText: name }),
  ).toContainText("owner only");
});

test("a test-suite app is marked for seven days, the list says until when, and only an outside, confidential app is offered the mark", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const suite = "Test suite client: no PKCE for 7 days";
  await signIn(page, who.setter);
  await openSection(page, "Registry");
  const name = person("suiteapp").user;
  await register(page, name, "Outside");
  const { access } = await toAccess(page);
  await expect(access.getByRole("checkbox", { name: suite })).not.toBeChecked();
  await access.getByRole("button", { name: "Choose Public" }).click();
  await expect(access.getByRole("checkbox", { name: suite })).toHaveCount(0);
  await access.getByRole("button", { name: "Choose Confidential" }).click();
  await access.getByRole("checkbox", { name: suite }).check();
  await fits(page, "registry-access");
  await onWho(page);
  await confirmByCode(page, who.setter, () => goKey(page).click());

  const shown = view(page, "registry-secret");
  await expect(shown).toBeVisible({ timeout: 20_000 });
  const [clientId] = await shown.locator("dd span").allTextContents();
  await shown.getByRole("button", { name: "Done" }).click();

  const made = (await listed(page)).find((each) => each.id === clientId);
  expect(made?.pkceExemptUntil).not.toBeNull();
  const days = (Date.parse(made!.pkceExemptUntil!) - Date.now()) / 86_400_000;
  expect(days).toBeGreaterThan(6.9);
  expect(days).toBeLessThan(7.1);
  await reveal(page, name);
  await expect(view(page, "registry")).toContainText(
    `no PKCE until ${utcDay(made!.pkceExemptUntil!)}`,
  );

  const forced = await page.request.patch(
    `${PROVIDER}/api/registry/clients/${clientId}`,
    { data: { testSuite: true } },
  );
  expect(forced.status()).toBe(400);

  const own = person("firstparty").user;
  await register(page, own, "First-party");
  const first = (await toAccess(page)).access;
  await expect(first.getByRole("checkbox", { name: suite })).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the return, more, access and who cards keep inside the phone's card, and the button to go on is reachable", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await signIn(page, who.setter);
    await openSection(page, "Registry");
    await register(page, person("phoneapp").user, "Outside");
    await fits(page, "registry-return");
    await canSpill(page, "registry-return");
    const { access } = await toAccess(page);
    await expect(
      access.getByRole("checkbox", {
        name: "Test suite client: no PKCE for 7 days",
      }),
    ).toBeVisible();
    const rule = await onWho(page);
    await expect(rule.getByLabel("People and domains")).toHaveCount(0);
    await rule
      .getByRole("button", { name: "Choose Only these people" })
      .click();
    await rule
      .getByLabel("People and domains")
      .fill("one@example.org\ntwo@example.org");
    await fits(page, "registry-who");
    await canSpill(page, "registry-who");
  });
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
