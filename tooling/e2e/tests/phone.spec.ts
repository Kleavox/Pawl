import { expect, test, type Browser, type Page } from "@playwright/test";

import {
  goKey,
  openSection,
  PROVIDER,
  reachCode,
  RELYING_PARTY,
  signIn,
  typeCode,
  view,
} from "./pass-account";
import { person, seed } from "./support/accounts";
import { still } from "./support/motion";
import {
  BAD,
  breakClient,
  FAULT,
  mendClient,
  OUTSIDE_LOGIN,
} from "./support/pages";

const SIZES = [
  { name: "small", width: 360, height: 640 },
  { name: "tall", width: 390, height: 844 },
  { name: "large", width: 430, height: 932 },
  { name: "flat", width: 844, height: 390 },
] as const;

type Size = (typeof SIZES)[number];

const who = Object.fromEntries(
  SIZES.map(({ name }) => [name, person(`phone${name}`, { role: "ADMIN" })]),
) as Record<Size["name"], ReturnType<typeof person>>;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

async function open(browser: Browser, size: Size) {
  const context = await browser.newContext({
    viewport: { width: size.width, height: size.height },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  });
  return { context, page: await context.newPage() };
}

async function faults(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const say = (wrong: boolean, what: string): void => {
      if (wrong) found.push(what);
    };
    const root = document.documentElement;
    const flat = innerHeight < 500;
    const cards = [
      ...document.querySelectorAll<HTMLElement>("[data-detail]"),
    ].filter((each) => getComputedStyle(each).display !== "none");
    say(cards.length !== 1, `${cards.length} cards are shown`);
    const card = cards[0]!;
    const box = card.getBoundingClientRect();
    const near = (a: number, b: number): boolean => Math.abs(a - b) < 1;
    say(
      root.scrollWidth > innerWidth || root.scrollHeight > innerHeight,
      "the page itself scrolls",
    );
    say(
      !near(box.right, innerWidth) || !near(box.bottom, innerHeight),
      "the card stops short of the right or the bottom edge",
    );
    say(flat ? !near(box.top, 0) : !near(box.left, 0), "the card is inset");
    say(
      card.scrollWidth > card.clientWidth,
      `the card is ${card.scrollWidth - card.clientWidth}px too wide`,
    );
    say(card.scrollTop !== 0, `the card opens scrolled by ${card.scrollTop}`);
    const share = flat ? box.left / innerWidth : box.top / innerHeight;
    const reading = ["SHEET", "OFF", "N"].includes(root.dataset.framing!);
    const sheet = document.querySelector("[data-sheet]")!;
    say(
      (getComputedStyle(sheet).visibility === "hidden") !== reading,
      "the drawing is hidden under a drawing's card, or shown under a page to read",
    );
    if (reading) say(share !== 0, `the drawing has ${share} of a page to read`);
    else {
      say(
        share < 0.2 || share > 0.42,
        `the drawing has ${share} of the screen`,
      );
    }

    for (const [x, y] of reading
      ? []
      : flat
        ? [
            [2, 2],
            [box.left - 3, 2],
            [2, innerHeight - 3],
            [box.left - 3, innerHeight - 3],
          ]
        : [
            [2, 2],
            [innerWidth - 3, 2],
            [2, box.top - 3],
            [innerWidth - 3, box.top - 3],
          ]) {
      const hit = document.elementFromPoint(x!, y!);
      say(
        hit?.closest("[data-detail]") != null,
        `the card lies over the drawing at ${x},${y}`,
      );
    }

    const seen = (el: Element): boolean =>
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility !== "hidden";
    const { paddingLeft, paddingRight } = getComputedStyle(card);
    const room =
      card.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
    for (const each of card.querySelectorAll<HTMLElement>(
      "[data-kind='primary'], [data-kind='secondary'], [data-kind='danger'], [data-kind='signal']",
    )) {
      if (!seen(each) || each.matches("[data-part='stamp']")) continue;
      say(
        Math.abs(each.offsetWidth - room) > 1,
        `${each.textContent} is ${each.offsetWidth} of ${room} wide`,
      );
    }
    const tabs = [...card.querySelectorAll("[role='tab']")].filter(seen);
    say(
      new Set(tabs.map((tab) => Math.round(tab.getBoundingClientRect().top)))
        .size > 1,
      "the tabs take more than one row",
    );
    const title = [...card.querySelectorAll("h1, h2")].find(seen);
    if (title !== undefined) {
      const at = title.getBoundingClientRect();
      say(
        at.top < box.top || at.bottom > innerHeight,
        "the title is not in view",
      );
    }
    for (const stamp of card.querySelectorAll("[data-part='stamp']")) {
      if (!seen(stamp)) continue;
      const on = stamp.getBoundingClientRect();
      for (const row of card.querySelectorAll("[data-part='row'] span")) {
        if (!seen(row) || row.matches("[data-part='strike']")) continue;
        const at = row.getBoundingClientRect();
        say(
          on.left < at.right &&
            at.left < on.right &&
            on.top < at.bottom &&
            at.top < on.bottom &&
            !row.contains(stamp) &&
            !stamp.contains(row),
          `a stamp covers ${row.textContent}`,
        );
      }
    }
    return found;
  });
}

async function pawlOut(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const flat = innerHeight < 500;
    const card = [
      ...document.querySelectorAll<HTMLElement>("[data-detail]"),
    ].find((each) => getComputedStyle(each).display !== "none")!;
    const limit = card.getBoundingClientRect();
    const right = flat ? limit.left : innerWidth;
    const bottom = flat ? innerHeight : limit.top;
    return ["pawl", "hub"].flatMap((name) => {
      const at = document
        .querySelector(`[data-part="${name}"]`)!
        .getBoundingClientRect();
      return at.left >= 0 &&
        at.top >= 0 &&
        at.right <= right + 1 &&
        at.bottom <= bottom + 1
        ? []
        : [
            `${name} at ${at.left},${at.top} to ${at.right},${at.bottom} of ${right}x${bottom}`,
          ];
    });
  });
}

for (const size of SIZES) {
  test.describe(`a ${size.name} phone, ${size.width} x ${size.height}`, () => {
    test("every sign-in view: the card meets the drawing and the edges, from its top, with the pawl and the hub in view", async ({
      browser,
    }) => {
      test.setTimeout(180_000);
      const { context, page } = await open(browser, size);
      const check = async (name: string): Promise<void> => {
        await expect(view(page, name)).toBeVisible({ timeout: 20_000 });
        await still(page);
        expect(await faults(page), name).toEqual([]);
        expect(await pawlOut(page), name).toEqual([]);
      };
      await page.goto(`${PROVIDER}/`);
      await check("methods");
      await view(page, "methods").locator("[data-method='email']").click();
      await check("email");
      await reachCode(page);
      await check("code");
      await typeCode(page, "000000");
      await expect(
        view(page, "code").getByRole("button", { name: "Try again" }),
      ).toBeVisible();
      await check("code");
      await page.goto(`${PROVIDER}/`);
      await view(page, "methods").locator("[data-method='password']").click();
      await check("password");
      await page.goto(`${PROVIDER}/`);
      await view(page, "methods")
        .getByRole("button", { name: "Create one" })
        .click();
      await check("register");
      await context.close();
    });

    test("every key view and every step of a new app, one after the other, each from its top", async ({
      browser,
    }) => {
      test.setTimeout(240_000);
      const { context, page } = await open(browser, size);
      await signIn(page, who[size.name]);
      const check = async (name: string): Promise<void> => {
        await expect(view(page, name)).toBeVisible({ timeout: 20_000 });
        await still(page);
        expect(await faults(page), name).toEqual([]);
        if (name !== "catch") expect(await pawlOut(page), name).toEqual([]);
      };
      await check("profile");
      for (const name of ["Devices", "Apps", "Security", "Registry"] as const) {
        await openSection(page, name);
        await check(name.toLowerCase());
      }
      await view(page, "registry")
        .getByRole("button", { name: "Register an app" })
        .click();
      await check("registry-name");
      const form = view(page, "registry-name");
      await form.getByLabel("Name").fill("Phone app");
      await form.getByLabel("Address").fill(`${RELYING_PARTY}/phone`);
      for (const name of [
        "registry-trust",
        "registry-return",
        "registry-more",
        "registry-access",
        "registry-who",
        "catch",
      ]) {
        await goKey(page).click();
        await check(name);
      }
      await context.close();
    });

    test("the Worker's own pages, and the consent page opens on who is asking", async ({
      browser,
    }) => {
      test.setTimeout(180_000);
      const { context, page } = await open(browser, size);
      const check = async (
        path: string,
        origin: string = PROVIDER,
      ): Promise<void> => {
        await page.goto(`${origin}${path}`);
        await still(page);
        expect(await faults(page), path).toEqual([]);
      };
      for (const path of [
        "/privacy",
        "/terms",
        "/no/such/page",
        BAD,
        "/oauth/logout",
      ]) {
        await check(path);
      }
      breakClient();
      try {
        await check(FAULT);
      } finally {
        mendClient();
      }
      await signIn(page, who[size.name]);
      await check("/oauth/logout?client_id=fixture-app");
      await check("/listed/login", RELYING_PARTY);
      await expect(page.locator("html[data-page='refused']")).toHaveCount(1);
      await page.goto(OUTSIDE_LOGIN);
      await expect(page.locator("html[data-page='consent']")).toHaveCount(1);
      await still(page);
      expect(await faults(page), "consent").toEqual([]);
      await expect(page.getByRole("button", { name: "Allow" })).toBeFocused();
      await context.close();
    });

    test("with the keyboard up, the field in use is over it and the drawing never shows under the card", async ({
      browser,
    }) => {
      const { context, page } = await open(browser, size);
      await page.goto(`${PROVIDER}/`);
      await view(page, "methods").locator("[data-method='password']").click();
      await expect(view(page, "password")).toBeVisible();
      await still(page);
      const up = size.height < 500 ? 200 : Math.round(size.height * 0.42);
      const keyboard = (covered: number): Promise<void> =>
        page.evaluate((covered) => {
          const viewport = window.visualViewport!;
          Object.defineProperty(viewport, "height", {
            configurable: true,
            get: () => innerHeight - covered,
          });
          viewport.dispatchEvent(new Event("resize"));
        }, covered);
      const before = await page
        .locator("[data-sheet]")
        .evaluate((el) => getComputedStyle(el).transform);
      await page.locator("#password-password").focus();
      await keyboard(up);
      await still(page);
      const at = await page.evaluate(() => {
        const field = document.activeElement!.getBoundingClientRect();
        const card = document
          .activeElement!.closest("[data-detail]")!
          .getBoundingClientRect();
        return {
          id: document.activeElement!.id,
          top: field.top - card.top,
          bottom: field.bottom,
          card: card.bottom,
          above: card.top,
        };
      });
      expect(at.id).toBe("password-password");
      expect(at.top).toBeGreaterThanOrEqual(0);
      expect(at.bottom).toBeLessThanOrEqual(size.height - up);
      expect(at.card).toBeCloseTo(size.height, 0);
      expect(at.above).toBeLessThanOrEqual(88);
      expect(
        await page
          .locator("[data-sheet]")
          .evaluate((el) => getComputedStyle(el).transform),
        "the drawing stays where it was",
      ).toBe(before);
      await keyboard(0);
      await still(page);
      await page.evaluate(() => {
        document.activeElement!.closest("[data-detail]")!.scrollTop = 0;
      });
      expect(await faults(page)).toEqual([]);
      await context.close();
    });
  });
}
