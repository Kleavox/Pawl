import { expect, test, type Locator, type Page } from "@playwright/test";

import {
  goKey,
  openSection,
  PROVIDER,
  RELYING_PARTY,
  signIn,
  view,
} from "./pass-account";
import { person, seed } from "./support/accounts";
import { dejaVu } from "./support/fonts";
import { still } from "./support/motion";

const SIZES = [
  { name: "desktop", width: 1440, height: 900, phone: false },
  { name: "phone", width: 390, height: 844, phone: true },
] as const;

const SECTIONS = [
  "Profile",
  "Devices",
  "Apps",
  "Security",
  "Registry",
] as const;

const SENTENCE =
  "By making a key or signing in, you accept the terms and the privacy note.";

const SHEETS = [
  { text: "SHEET 2 · PRIVACY", path: "/privacy" },
  { text: "SHEET 3 · TERMS", path: "/terms" },
] as const;

const AGREED = [
  { name: "terms", path: "/terms" },
  { name: "privacy note", path: "/privacy" },
] as const;

const owner = person("legal", { role: "ADMIN" });

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed([owner]);
});

async function sitsInItsCard(link: Locator, label: string): Promise<void> {
  await link.scrollIntoViewIfNeeded();
  await expect(link, label).toBeVisible();
  await link.click({ trial: true });
  const box = await link.evaluate((el) => {
    const card = el.closest("[data-detail]")!.getBoundingClientRect();
    const own = el.getBoundingClientRect();
    return {
      height: (el as HTMLElement).offsetHeight,
      left: own.left - card.left,
      right: card.right - own.right,
      top: own.top - card.top,
      bottom: card.bottom - own.bottom,
    };
  });
  expect(
    box.height,
    `${label} is at least 24 CSS px high`,
  ).toBeGreaterThanOrEqual(24);
  for (const side of ["left", "right", "top", "bottom"] as const) {
    expect(
      box[side],
      `${label} stays inside its card (${side})`,
    ).toBeGreaterThanOrEqual(-0.5);
  }
}

async function inThisTab(link: Locator, path: string): Promise<void> {
  await expect(link).toHaveAttribute("href", path);
  await expect(link).not.toHaveAttribute("target");
  await expect(link).not.toHaveAttribute("rel");
}

async function goesThere(
  page: Page,
  link: Locator,
  path: string,
): Promise<void> {
  const open = page.context().pages().length;
  await inThisTab(link, path);
  await link.click();
  await expect(page).toHaveURL(`${PROVIDER}${path}`);
  expect(page.context().pages(), "no tab was opened").toHaveLength(open);
}

async function noTarget(page: Page): Promise<number> {
  return page
    .locator('a[href="/privacy"], a[href="/terms"]')
    .evaluateAll((links) => {
      for (const link of links) {
        if (link.hasAttribute("target") || link.hasAttribute("rel")) {
          throw new Error(`${link.outerHTML} opens apart`);
        }
      }
      return links.length;
    });
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test.beforeEach(async ({ context }) => {
      await dejaVu(context);
    });

    test("sign-in says the agreement under its actions, and each link goes to its sheet in this tab", async ({
      page,
    }) => {
      for (const { name, path } of AGREED) {
        await page.goto(`${PROVIDER}/`);
        const methods = view(page, "methods");
        await expect(methods).toBeVisible();
        await still(page);
        await expect(methods.getByText(SENTENCE)).toBeVisible();
        const link = methods.getByRole("link", { name, exact: true });
        await sitsInItsCard(link, `sign-in: ${name}`);
        await goesThere(page, link, path);
      }
    });

    test("the new-key step says it too, and each link goes to its sheet in this tab", async ({
      page,
    }) => {
      for (const { name, path } of AGREED) {
        await page.goto(`${PROVIDER}/`);
        await view(page, "methods")
          .getByRole("button", { name: "Create one" })
          .click();
        const key = view(page, "register");
        await expect(key).toBeVisible();
        await still(page);
        await expect(key.getByText(SENTENCE)).toBeVisible();
        const link = key.getByRole("link", { name, exact: true });
        await sitsInItsCard(link, `new key: ${name}`);
        await goesThere(page, link, path);
      }
    });

    test("no other signed-out step says it", async ({ page }) => {
      await page.goto(`${PROVIDER}/`);
      await expect(view(page, "methods")).toBeVisible();
      await view(page, "methods").locator("[data-method='password']").click();
      await expect(view(page, "password")).toBeVisible();
      await expect(
        page.locator("p:visible", { hasText: SENTENCE }),
      ).toHaveCount(0);
    });

    test("the five key sections end with the sheet line on a phone, and show none on a desktop", async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await signIn(page, owner);
      let last: Locator | undefined;
      for (const section of SECTIONS) {
        await openSection(page, section);
        await still(page);
        const line = view(page, section.toLowerCase()).locator(
          '[data-part="sheet-links"]',
        );
        if (!size.phone) {
          await expect(line, `${section} on a desktop`).toBeHidden();
          continue;
        }
        await expect(line, section).toBeVisible();
        expect(
          await line.evaluate(
            (el) => el === el.closest("[data-view-panel]")!.lastElementChild,
          ),
          `${section}: the line is the last thing in the card`,
        ).toBe(true);
        for (const { text, path } of SHEETS) {
          const link = line.getByRole("link", { name: text, exact: true });
          await inThisTab(link, path);
          await sitsInItsCard(link, `${section}: ${text}`);
          last = link;
        }
      }
      if (last !== undefined) await goesThere(page, last, SHEETS[1].path);
    });

    test("the cards reached from a section end with the sheet line too", async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await signIn(page, owner);
      const steps = [
        {
          name: "profile-name",
          reach: async () => {
            await openSection(page, "Profile");
            await view(page, "profile")
              .getByRole("button", { name: "Change username" })
              .click();
          },
        },
        {
          name: "delete",
          reach: async () => {
            await openSection(page, "Security");
            await view(page, "security")
              .getByRole("button", { name: "Delete…" })
              .click();
          },
        },
        {
          name: "registry-name",
          reach: async () => {
            await openSection(page, "Registry");
            await view(page, "registry")
              .getByRole("button", { name: "Register an app" })
              .click();
          },
        },
        {
          name: "registry-trust",
          reach: async () => {
            const form = view(page, "registry-name");
            await form.getByLabel("Name").fill("Legal check");
            await form
              .getByLabel("Address")
              .fill(`${RELYING_PARTY}/legal-check`);
            await goKey(page).click();
          },
        },
        {
          name: "registry-more",
          reach: async () => {
            await goKey(page).click();
            await goKey(page).click();
          },
        },
        {
          name: "registry-access",
          reach: async () => {
            await goKey(page).click();
          },
        },
        {
          name: "registry-who",
          reach: async () => {
            await goKey(page).click();
          },
        },
      ];
      let last: Locator | undefined;
      for (const { name, reach } of steps) {
        await reach();
        await expect(view(page, name), name).toBeVisible();
        await still(page);
        const line = view(page, name).locator('[data-part="sheet-links"]');
        if (!size.phone) {
          await expect(line, `${name} on a desktop`).toBeHidden();
          continue;
        }
        await expect(line, name).toBeVisible();
        expect(
          await line.evaluate(
            (el) => el === el.closest("[data-view-panel]")!.lastElementChild,
          ),
          `${name}: the line is the last thing in the card`,
        ).toBe(true);
        for (const { text, path } of SHEETS) {
          const link = line.getByRole("link", { name: text, exact: true });
          await inThisTab(link, path);
          await sitsInItsCard(link, `${name}: ${text}`);
          last = link;
        }
      }
      if (last !== undefined) await goesThere(page, last, SHEETS[1].path);
    });

    test("the consent card ends with the sheet line on a phone, none on a desktop, and its links stay in this tab", async ({
      page,
    }) => {
      test.setTimeout(180_000);
      await signIn(page, owner);
      await page.goto(`${RELYING_PARTY}/outside/login`);
      await expect(
        page.getByRole("heading", { name: "Outside app wants to know you." }),
      ).toBeVisible();
      await still(page);
      const line = page.locator('[data-detail="C"] [data-part="sheet-links"]');
      expect(await noTarget(page)).toBeGreaterThanOrEqual(4);
      if (!size.phone) {
        await expect(line).toBeHidden();
        return;
      }
      await expect(line).toBeVisible();
      for (const { text, path } of SHEETS) {
        const link = line.getByRole("link", { name: text, exact: true });
        await inThisTab(link, path);
        await sitsInItsCard(link, `consent: ${text}`);
      }
      await line.getByRole("link", { name: SHEETS[0].text }).click();
      await expect(page).toHaveURL(`${PROVIDER}${SHEETS[0].path}`);
    });

    test("no link to a sheet opens apart, on the sign-in page or on the Worker's sheets", async ({
      page,
    }) => {
      await page.goto(`${PROVIDER}/`);
      await expect(view(page, "methods")).toBeVisible();
      expect(await noTarget(page)).toBeGreaterThanOrEqual(8);
      for (const path of ["/privacy", "/terms"]) {
        await page.goto(`${PROVIDER}${path}`);
        expect(await noTarget(page), path).toBeGreaterThan(0);
      }
    });
  });
}
