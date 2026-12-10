import { expect, test, type Locator, type Page } from "@playwright/test";
import { type Framing } from "@pawl/ui/camera";

import { openSection, PROVIDER, signIn, view } from "./pass-account";
import { person, seed } from "./support/accounts";
import { apart, expectedPose, poseOf } from "./support/drawing";
import { still } from "./support/motion";

const DESK = { width: 1440, height: 900 } as const;

const CONTROL = "View sheet";

const STOPS = [
  { stop: "WHOLE", name: "WHOLE SHEET" },
  { stop: "A", name: "DETAIL A" },
  { stop: "B", name: "DETAIL B" },
  { stop: "MAIN", name: "MAIN VIEW" },
  { stop: "D", name: "DETAIL D" },
  { stop: "X", name: "VIEW X" },
  { stop: "C", name: "SECTION C–C" },
  { stop: "N", name: "NOTES" },
  { stop: "PARTS", name: "PARTS LIST" },
  { stop: "TABLE", name: "REVISIONS" },
] as const;

const SECTIONS = [
  "Profile",
  "Devices",
  "Apps",
  "Security",
  "Registry",
] as const;

const owner = person("explore", { role: "ADMIN" });

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed([owner]);
});

test.use({ viewport: DESK });

function control(page: Page): Locator {
  return page.getByRole("button", { name: CONTROL, exact: true });
}

function index(page: Page): Locator {
  return page.getByRole("navigation", { name: "Views on the sheet" });
}

async function atSignIn(page: Page): Promise<void> {
  await page.goto(`${PROVIDER}/`);
  await expect(view(page, "methods")).toBeVisible();
  await still(page);
}

async function enter(page: Page): Promise<void> {
  await control(page).click();
  await expect(control(page)).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveAttribute(
    "data-framing",
    "OVERVIEW",
  );
  await still(page);
}

async function landedAt(page: Page, at: Framing): Promise<void> {
  await expect(page.locator("html")).toHaveAttribute("data-framing", at);
  await still(page);
  const transform = await page
    .locator("[data-world]")
    .evaluate((el) => getComputedStyle(el).transform);
  expect(
    apart(poseOf(transform), expectedPose(at, DESK)),
    `the camera rests at ${at}`,
  ).toBeLessThan(0.05);
}

async function cardsHidden(page: Page, hidden: boolean): Promise<void> {
  const cards = await page.locator("[data-detail]").evaluateAll((els) =>
    els.map((el) => ({
      at: (el as HTMLElement).dataset.detail,
      inert: (el as HTMLElement).inert,
      aria: el.getAttribute("aria-hidden"),
      opacity: getComputedStyle(el).opacity,
      transform: getComputedStyle(el).transform,
    })),
  );
  expect(cards.length).toBeGreaterThanOrEqual(4);
  for (const card of cards) {
    if (hidden) {
      expect(card, `card ${card.at}`).toMatchObject({
        inert: true,
        aria: "true",
        opacity: "0",
      });
      expect(card.transform, `card ${card.at}`).not.toBe("none");
    } else {
      expect(card, `card ${card.at}`).toMatchObject({
        inert: false,
        aria: null,
        opacity: "1",
        transform: "none",
      });
    }
  }
}

test("offers VIEW SHEET in the settled views, and not in a step, on a phone or on the Worker's pages", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await atSignIn(page);
  await expect(control(page)).toBeVisible();
  await expect(control(page)).toHaveAttribute("aria-pressed", "false");
  await view(page, "methods").locator("[data-method='email']").click();
  await expect(view(page, "email")).toBeVisible();
  await expect(control(page)).toHaveCount(0);

  await signIn(page, owner);
  for (const section of SECTIONS) {
    await openSection(page, section);
    await still(page);
    await expect(control(page), section).toBeVisible();
  }
  await openSection(page, "Profile");
  await view(page, "profile").getByRole("button", { name: "Sign out" }).click();
  await expect(view(page, "released")).toBeVisible({ timeout: 20_000 });
  await still(page);
  await expect(control(page)).toBeVisible();

  for (const path of ["/privacy", "/terms", "/no/such/page"]) {
    await page.goto(`${PROVIDER}${path}`);
    await expect(page.locator("[data-world]")).toBeVisible();
    await expect(control(page), path).toHaveCount(0);
    await expect(page.locator("[data-stop-label]"), path).toHaveCount(0);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await atSignIn(page);
  await expect(control(page)).toBeHidden();
  await page.setViewportSize({ width: 699, height: 844 });
  await expect(control(page)).toBeHidden();
  await page.setViewportSize({ width: 700, height: 844 });
  await expect(control(page)).toBeVisible();
});

test("entering glides to the whole sheet; every card is hidden and inert, and nothing in it takes focus or typing", async ({
  page,
}) => {
  await atSignIn(page);
  const field = view(page, "methods").getByLabel("Email or passkey");
  await field.fill("someone@example.com");
  await enter(page);
  await landedAt(page, "OVERVIEW");
  await cardsHidden(page, true);

  for (let press = 0; press < 40; press += 1) {
    await page.keyboard.press("Tab");
    const inCard = await page.evaluate(
      () => document.activeElement?.closest("[data-detail]") !== null,
    );
    expect(inCard, `Tab ${press + 1} stays out of the cards`).toBe(false);
  }
  await page.locator("body").click({ position: { x: 700, y: 450 } });
  await page.keyboard.type("typed into nothing");
  await expect(field).toHaveValue("someone@example.com");
  const typed = await page
    .locator("input, textarea")
    .evaluateAll((els) =>
      els.map((el) => (el as HTMLInputElement).value).filter(Boolean),
    );
  expect(typed).toEqual(["someone@example.com"]);
});

test("the index lists the stops and the other sheets, covers no view at WHOLE, and each label on the sheet goes to its stop", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await atSignIn(page);
  await enter(page);
  const items = index(page).getByRole("listitem");
  await expect(items).toHaveText([
    ...STOPS.map((each) => each.name),
    "SHEET 2 · PRIVACY",
    "SHEET 3 · TERMS",
  ]);
  for (const [name, path] of [
    ["SHEET 2 · PRIVACY", "/privacy"],
    ["SHEET 3 · TERMS", "/terms"],
  ] as const) {
    const link = index(page).getByRole("link", { name });
    await expect(link).toHaveAttribute("href", path);
    await expect(link).toHaveAttribute("target", "_blank");
    await expect(link).toHaveAttribute("rel", "noopener noreferrer");
  }

  const panel = await page.locator("[data-explore]").evaluate((el) => {
    const box = el as HTMLElement;
    const sheet = document
      .querySelector('[data-part="border"]')!
      .getBoundingClientRect();
    const heights = [...box.querySelectorAll<HTMLElement>("button, a")].map(
      (each) => each.offsetHeight,
    );
    return {
      left: box.offsetLeft,
      right: box.offsetLeft + box.offsetWidth,
      bottom: box.offsetTop + box.offsetHeight,
      sheetRight: sheet.right,
      heights,
    };
  });
  expect(
    panel.left,
    "the index lies right of the sheet's border at WHOLE",
  ).toBeGreaterThan(panel.sheetRight);
  expect(panel.right).toBeLessThanOrEqual(DESK.width);
  expect(panel.bottom).toBeLessThanOrEqual(DESK.height);
  for (const height of panel.heights) {
    expect(height).toBeGreaterThanOrEqual(24);
  }

  for (const { stop } of STOPS.filter((each) => each.stop !== "WHOLE")) {
    const label = page.locator(`[data-stop-label="${stop}"]`);
    await expect(label).toHaveCount(1);
    const covers = await label.evaluate((button, at) => {
      const text = document
        .querySelector(`text[data-stop="${at}"]`)!
        .getBoundingClientRect();
      const own = button.getBoundingClientRect();
      return (
        own.left <= text.left + 0.5 &&
        own.top <= text.top + 0.5 &&
        own.right >= text.right - 0.5 &&
        own.bottom >= text.bottom - 0.5
      );
    }, stop);
    expect(covers, `the ${stop} button covers its label`).toBe(true);
  }
  await page.locator('[data-stop-label="D"]').click();
  await landedAt(page, "D");
  await expect(
    index(page).getByRole("button", { name: "DETAIL D" }),
  ).toHaveAttribute("aria-current", "true");
});

test("glides to every stop the index names and rests at its framing", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await atSignIn(page);
  await enter(page);
  for (const { stop, name } of [...STOPS.slice(1), STOPS[0]]) {
    await index(page).getByRole("button", { name, exact: true }).click();
    await landedAt(page, stop === "WHOLE" ? "OVERVIEW" : stop);
    await cardsHidden(page, true);
  }
});

test("arrow keys walk the index; Escape goes to the whole sheet, then leaves", async ({
  page,
}) => {
  await atSignIn(page);
  await enter(page);
  await page.keyboard.press("ArrowDown");
  await expect(
    index(page).getByRole("button", { name: "WHOLE SHEET" }),
  ).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect(
    index(page).getByRole("button", { name: "DETAIL B" }),
  ).toBeFocused();
  await page.keyboard.press("Enter");
  await landedAt(page, "B");
  await page.keyboard.press("Escape");
  await landedAt(page, "OVERVIEW");
  await page.keyboard.press("Escape");
  await expect(control(page)).toHaveAttribute("aria-pressed", "false");
  await landedAt(page, "A");
  await expect(view(page, "methods")).toBeVisible();
  await cardsHidden(page, false);
});

test("Back to sign-in returns to the same step with what was typed; Back to your key to the same section", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await atSignIn(page);
  const field = view(page, "methods").getByLabel("Email or passkey");
  await field.fill("kept@example.com");
  await enter(page);
  await index(page).getByRole("button", { name: "PARTS LIST" }).click();
  await landedAt(page, "PARTS");
  await page.getByRole("button", { name: "Back to sign-in" }).click();
  await landedAt(page, "A");
  await cardsHidden(page, false);
  await expect(view(page, "methods")).toBeVisible();
  await expect(field).toHaveValue("kept@example.com");
  await expect(control(page)).toBeFocused();

  await signIn(page, owner);
  await openSection(page, "Devices");
  await still(page);
  await enter(page);
  await index(page).getByRole("button", { name: "MAIN VIEW" }).click();
  await landedAt(page, "MAIN");
  await expect(
    page.getByRole("button", { name: "Back to sign-in" }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Back to your key" }).click();
  await landedAt(page, "B");
  await expect(view(page, "devices")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/key/devices");
});

test("makes no request on entering, moving or leaving", async ({ page }) => {
  await atSignIn(page);
  const asked: string[] = [];
  page.on("request", (request) => asked.push(request.url()));
  await enter(page);
  for (const name of ["MAIN VIEW", "DETAIL D", "VIEW X", "PARTS LIST"]) {
    await index(page).getByRole("button", { name }).click();
    await still(page);
  }
  await page.getByRole("button", { name: "Back to sign-in" }).click();
  await still(page);
  expect(asked).toEqual([]);
});

test("frames each new stop on the first paint when the document names it", async ({
  page,
}) => {
  for (const size of [DESK, { width: 1280, height: 720 }]) {
    await page.setViewportSize(size);
    await atSignIn(page);
    for (const at of ["MAIN", "D", "X", "PARTS", "OVERVIEW"] as const) {
      const transform = await page.evaluate((name) => {
        document.documentElement.dataset.framing = name;
        return getComputedStyle(document.querySelector("[data-world]")!)
          .transform;
      }, at);
      expect(
        apart(poseOf(transform), expectedPose(at, size)),
        `${at} at ${size.width} x ${size.height}`,
      ).toBeLessThan(0.05);
    }
  }
});

const WIDTHS = [
  { width: 700, height: 500 },
  { width: 1024, height: 768 },
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
] as const;

test("at the whole sheet the index covers no view and fits the window, at every desktop width", async ({
  page,
}) => {
  test.setTimeout(90_000);
  for (const size of WIDTHS) {
    const where = `${size.width} x ${size.height}`;
    await page.setViewportSize(size);
    await atSignIn(page);
    await enter(page);
    const seen = await page.locator("[data-explore]").evaluate((el) => {
      const box = el as HTMLElement;
      const sheet = document
        .querySelector('[data-part="border"]')!
        .getBoundingClientRect();
      return {
        left: box.offsetLeft,
        right: box.offsetLeft + box.offsetWidth,
        bottom: box.offsetTop + box.offsetHeight,
        sheetLeft: sheet.left,
        sheetRight: sheet.right,
        sheetTop: sheet.top,
        sheetBottom: sheet.bottom,
      };
    });
    expect(
      seen.left,
      `${where}: the index lies right of the sheet's border`,
    ).toBeGreaterThan(seen.sheetRight);
    expect(seen.right, where).toBeLessThanOrEqual(size.width);
    expect(seen.bottom, where).toBeLessThanOrEqual(size.height);
    expect(seen.sheetLeft, where).toBeGreaterThanOrEqual(0);
    expect(seen.sheetTop, where).toBeGreaterThanOrEqual(0);
    expect(seen.sheetBottom, where).toBeLessThanOrEqual(size.height + 0.5);
    await control(page).click();
    await still(page);
  }
});

test("every control of the index can be reached on a window 400 px high", async ({
  page,
}) => {
  await page.setViewportSize({ width: 700, height: 400 });
  await atSignIn(page);
  await enter(page);
  const panel = page.locator("[data-explore]");
  const bottom = await panel.evaluate(
    (el) => (el as HTMLElement).offsetTop + (el as HTMLElement).offsetHeight,
  );
  expect(bottom).toBeLessThanOrEqual(400);
  const items = panel.locator("button, a");
  for (let at = 0; at < (await items.count()); at += 1) {
    const item = items.nth(at);
    await item.scrollIntoViewIfNeeded();
    await expect(item).toBeInViewport({ ratio: 1 });
  }
  await index(page).getByRole("button", { name: "REVISIONS" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-framing", "TABLE");
});

test("the focus ring of every control in the panel shows whole", async ({
  page,
}) => {
  test.setTimeout(60_000);
  for (const size of [DESK, { width: 700, height: 400 }]) {
    await page.setViewportSize(size);
    await atSignIn(page);
    await enter(page);
    await page.keyboard.press("ArrowDown");
    const items = page.locator("[data-explore]").locator("button, a");
    for (let at = 0; at < (await items.count()); at += 1) {
      const item = items.nth(at);
      await item.focus();
      const ring = await item.evaluate((el) => {
        const style = getComputedStyle(el);
        const reach =
          parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
        const own = el.getBoundingClientRect();
        const panel = el.closest<HTMLElement>("[data-explore]")!;
        const box = panel.getBoundingClientRect();
        const clips = getComputedStyle(panel).overflowY !== "visible";
        const left = clips ? box.left + panel.clientLeft : 0;
        const right = clips
          ? box.left + panel.clientLeft + panel.clientWidth
          : innerWidth;
        return {
          shown: el.matches(":focus-visible") && style.outlineStyle !== "none",
          left: own.left - reach - Math.max(0, left),
          right: Math.min(innerWidth, right) - (own.right + reach),
        };
      });
      const name = `${size.width} x ${size.height}, control ${at + 1}`;
      expect(ring.shown, name).toBe(true);
      expect(ring.left, `${name}: left of the ring`).toBeGreaterThanOrEqual(
        -0.5,
      );
      expect(ring.right, `${name}: right of the ring`).toBeGreaterThanOrEqual(
        -0.5,
      );
    }
  }
});

test("the labels on the sheet take no Tab and add no second button of the same name", async ({
  page,
}) => {
  await atSignIn(page);
  await enter(page);
  await expect(page.locator("[data-stop-label]")).toHaveCount(9);
  for (const { name } of STOPS.slice(1)) {
    await expect(
      page.getByRole("button", { name, exact: true }),
      name,
    ).toHaveCount(1);
  }
  for (let press = 0; press < 30; press += 1) {
    await page.keyboard.press("Tab");
    const onLabel = await page.evaluate(
      () => document.activeElement?.closest("[data-stop-label]") !== null,
    );
    expect(onLabel, `Tab ${press + 1}`).toBe(false);
  }
});
