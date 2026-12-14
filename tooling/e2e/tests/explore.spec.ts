import { expect, test, type Locator, type Page } from "@playwright/test";
import { type Framing } from "@pawl/ui/camera";

import { openSection, PROVIDER, signIn, view } from "./pass-account";
import { person, seed } from "./support/accounts";
import { apart, expectedPose, poseOf } from "./support/drawing";
import {
  dialOf,
  dragWheel,
  holdWheel,
  speedOf,
  wheelTurn,
} from "./support/eggs";
import { still } from "./support/motion";

const DESK = { width: 1440, height: 900 } as const;

const REGIONS = [
  { stop: "A", name: "Detail A" },
  { stop: "B", name: "Detail B" },
  { stop: "MAIN", name: "Main view" },
  { stop: "D", name: "Detail D" },
  { stop: "C", name: "Section C–C" },
  { stop: "N", name: "Notes" },
  { stop: "PARTS", name: "Parts list" },
  { stop: "TABLE", name: "Revisions" },
] as const;

const CONTROL = "Zoom out";

const SIGNAL = "rgb(255, 90, 31)";

const MUTED = "rgb(122, 116, 106)";

const INK = "rgb(23, 21, 15)";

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

function region(page: Page, name: string): Locator {
  return page.getByRole("button", { name, exact: true });
}

async function atSignIn(page: Page): Promise<void> {
  await page.goto(`${PROVIDER}/`);
  await expect(view(page, "methods")).toBeVisible();
  await still(page);
}

async function enter(page: Page): Promise<void> {
  await control(page).click();
  await expect(page.locator("[data-region]")).toHaveCount(8);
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

async function cardsHeld(page: Page, held: boolean): Promise<void> {
  const cards = await page.locator("[data-detail]").evaluateAll((els) =>
    els.map((el) => ({
      at: (el as HTMLElement).dataset.detail,
      inert: (el as HTMLElement).inert,
      aria: el.getAttribute("aria-hidden"),
      opacity: getComputedStyle(el).opacity,
      transform: getComputedStyle(el).transform,
      visibility: getComputedStyle(el).visibility,
      display: getComputedStyle(el).display,
    })),
  );
  expect(cards.length).toBeGreaterThanOrEqual(4);
  for (const card of cards) {
    expect(card, `card ${card.at}`).toMatchObject({
      inert: held,
      aria: held ? "true" : null,
      opacity: "1",
      transform: "none",
      visibility: "visible",
    });
    expect(card.display, `card ${card.at}`).not.toBe("none");
  }
}

test("offers ZOOM OUT in the settled views, and not in a step, on a phone or on the Worker's pages", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await atSignIn(page);
  await expect(control(page)).toBeVisible();
  await expect(page.locator("[data-region]")).toHaveCount(0);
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
    await expect(page.locator("[data-region]"), path).toHaveCount(0);
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await atSignIn(page);
  await expect(control(page)).toBeHidden();
  await page.setViewportSize({ width: 699, height: 844 });
  await expect(control(page)).toBeHidden();
  await page.setViewportSize({ width: 700, height: 844 });
  await expect(control(page)).toBeVisible();
  await page.setViewportSize({ width: 932, height: 499 });
  await expect(control(page)).toBeHidden();
  await page.setViewportSize({ width: 932, height: 500 });
  await expect(control(page)).toBeVisible();
});

test("zooming out glides to the whole sheet and keeps every card drawn, but inert: nothing in it takes focus or typing", async ({
  page,
}) => {
  await atSignIn(page);
  const field = view(page, "methods").getByLabel("Email or passkey");
  await field.fill("someone@example.com");
  await cardsHeld(page, false);
  await enter(page);
  await landedAt(page, "OVERVIEW");
  await cardsHeld(page, true);
  await expect(page.locator("[data-detail='A']")).toBeInViewport({
    ratio: 0.99,
  });
  await expect(field).toBeVisible();
  const drawn = await field.evaluate((el) => {
    const box = el.getBoundingClientRect();
    const at = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return { width: box.width, onTop: at?.closest("[data-region]") !== null };
  });
  expect(drawn.width).toBeGreaterThan(50);
  expect(drawn.onTop, "a region lies over the card").toBe(true);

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

test("there is no index: two controls at the top right, then one button over each view, named by the view", async ({
  page,
}) => {
  await atSignIn(page);
  await enter(page);
  await expect(page.locator("[data-explore]").getByRole("button")).toHaveText([
    "ZOOM OUT ⤢",
    "BACK TO SIGN-IN",
  ]);
  await expect(page.locator("[data-explore] a")).toHaveCount(0);
  await expect(
    page.getByRole("navigation", { name: "Views on the sheet" }),
  ).toHaveCount(0);
  await expect(page.locator("[data-stop-label]")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /view sheet/iu })).toHaveCount(
    0,
  );
  await expect(page.locator("[data-region]")).toHaveCount(8);
  const named = await page
    .locator("[data-region]")
    .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
  expect(named).toEqual(REGIONS.map((each) => each.name));
  for (const { name } of REGIONS) {
    await expect(region(page, name), name).toHaveCount(1);
  }
  for (const label of ["Zoom out", "Back to sign-in"]) {
    await expect(
      page.getByRole("button", { name: label, exact: true }),
    ).toHaveCount(1);
  }
});

test("each button lies over its own view, holds that view's label and meets no other", async ({
  page,
}) => {
  await atSignIn(page);
  await enter(page);
  const seen = await page.evaluate(() => {
    const boxes = [...document.querySelectorAll<HTMLElement>("[data-region]")];
    return boxes.map((el) => {
      const stop = el.dataset.region!;
      const own = el.getBoundingClientRect();
      const text = document
        .querySelector(`text[data-stop="${stop}"]`)!
        .getBoundingClientRect();
      return {
        stop,
        left: text.left - own.left,
        top: text.top - own.top,
        right: own.right - text.right,
        bottom: own.bottom - text.bottom,
        box: { l: own.left, t: own.top, r: own.right, b: own.bottom },
      };
    });
  });
  expect(seen.map((each) => each.stop)).toEqual(
    REGIONS.map((each) => each.stop),
  );
  for (const each of seen) {
    for (const side of ["left", "top", "right", "bottom"] as const) {
      expect(each[side], `${each.stop}: ${side} of its label`).toBeGreaterThan(
        -2,
      );
    }
  }
  for (const a of seen) {
    for (const b of seen) {
      if (a.stop >= b.stop) continue;
      const overlap =
        Math.min(a.box.r, b.box.r) - Math.max(a.box.l, b.box.l) > 0.5 &&
        Math.min(a.box.b, b.box.b) - Math.max(a.box.t, b.box.t) > 0.5;
      expect(overlap, `${a.stop} and ${b.stop} overlap`).toBe(false);
    }
  }
});

test("at rest every button has a quiet dashed outline and only the card's own shows its tag; hover and focus outline in signal and show the tag, in screen pixels", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await atSignIn(page);
  await enter(page);
  const look = (
    name: string,
  ): Promise<{
    outline: string;
    style: string;
    fill: string;
    px: number;
    tag: string;
    opacity: string;
    tagHeight: number;
    tagText: string;
  }> =>
    region(page, name).evaluate((el) => {
      const own = getComputedStyle(el);
      const tag = el.querySelector("[data-tag]") as HTMLElement;
      const scale =
        el.getBoundingClientRect().width / (el as HTMLElement).offsetWidth;
      return {
        outline: own.outlineColor,
        style: own.outlineStyle,
        fill: own.backgroundColor,
        px: parseFloat(own.outlineWidth) * scale,
        tag: getComputedStyle(tag).backgroundColor,
        opacity: getComputedStyle(tag).opacity,
        tagHeight: tag.getBoundingClientRect().height,
        tagText: tag.textContent ?? "",
      };
    });

  await page.mouse.move(5, 450);
  for (const { name } of REGIONS) {
    const rest = await look(name);
    expect(rest, `${name} at rest`).toMatchObject({
      style: "dashed",
      outline: MUTED,
      fill: "rgba(0, 0, 0, 0)",
    });
    expect(rest.px, `${name}: dashed outline in screen pixels`).toBeGreaterThan(
      0.5,
    );
    expect(rest.px, `${name}: dashed outline in screen pixels`).toBeLessThan(
      1.6,
    );
    expect(rest.opacity, `${name}: its tag at rest`).toBe(
      name === "Detail A" ? "1" : "0",
    );
  }
  const own = await look("Detail A");
  expect(own).toMatchObject({
    tag: INK,
    tagText: "BACK TO SIGN-IN ←",
  });
  expect(own.tagHeight).toBeGreaterThan(14);
  expect(own.tagHeight).toBeLessThan(26);

  await region(page, "Detail D").hover();
  const hovered = await look("Detail D");
  expect(hovered).toMatchObject({
    outline: SIGNAL,
    style: "solid",
    tag: SIGNAL,
    opacity: "1",
    tagText: "GO TO DETAIL D →",
  });
  expect(hovered.fill).not.toBe("rgba(0, 0, 0, 0)");
  expect(hovered.fill).not.toBe("transparent");
  expect(hovered.px).toBeGreaterThan(1.4);
  expect(hovered.px).toBeLessThan(2.6);
  expect(hovered.tagHeight).toBeGreaterThan(14);
  expect(hovered.tagHeight).toBeLessThan(26);
  expect((await look("Detail B")).opacity).toBe("0");

  await page.mouse.move(5, 450);
  const after = await look("Detail D");
  expect(after).toMatchObject({ style: "dashed", opacity: "0" });

  await region(page, "Notes").focus();
  await page.keyboard.press("ArrowDown");
  const focused = await look("Notes");
  expect(focused).toMatchObject({
    outline: SIGNAL,
    style: "solid",
    opacity: "1",
    tagText: "GO TO NOTES →",
  });
  expect(focused.px).toBeGreaterThan(1.4);
  expect(focused.px).toBeLessThan(2.6);
});

test("every line of text a view draws lies inside its button, Detail D's notes and both states included", async ({
  page,
}) => {
  await atSignIn(page);
  await enter(page);
  const seen = await page.evaluate(() => {
    const lines = (selector: string, stop: string) => {
      const own = document
        .querySelector<HTMLElement>(`[data-region="${stop}"]`)!
        .getBoundingClientRect();
      return [...document.querySelectorAll(selector)].map((el) => {
        const box = el.getBoundingClientRect();
        return {
          text: (el.textContent ?? "").slice(0, 40),
          left: box.left - own.left,
          top: box.top - own.top,
          right: own.right - box.right,
          bottom: own.bottom - box.bottom,
        };
      });
    };
    return {
      D: lines('[data-part="detail-d"] text', "D"),
      N: lines('[data-part="notes"] text', "N"),
      PARTS: lines('[data-part="parts-list"] text', "PARTS"),
    };
  });
  expect(seen.D.length).toBeGreaterThanOrEqual(6);
  for (const [stop, lines] of Object.entries(seen)) {
    for (const line of lines) {
      for (const side of ["left", "top", "right", "bottom"] as const) {
        expect(
          line[side],
          `${stop}: "${line.text}" ${side} of its button`,
        ).toBeGreaterThanOrEqual(-0.5);
      }
    }
  }
});

test("the button over the card is outlined and tagged the way back, and the others the way there", async ({
  page,
}) => {
  await atSignIn(page);
  await enter(page);
  const tags = await page
    .locator("[data-region]")
    .evaluateAll((els) =>
      els.map((el) => [
        (el as HTMLElement).dataset.region,
        el.querySelector("[data-tag]")?.textContent,
        getComputedStyle(el.querySelector("[data-tag]")!).backgroundColor,
      ]),
    );
  expect(tags).toEqual([
    ["A", "BACK TO SIGN-IN ←", "rgb(23, 21, 15)"],
    ["B", "GO TO DETAIL B →", SIGNAL],
    ["MAIN", "GO TO MAIN VIEW →", SIGNAL],
    ["D", "GO TO DETAIL D →", SIGNAL],
    ["C", "GO TO SECTION C–C →", SIGNAL],
    ["N", "GO TO NOTES →", SIGNAL],
    ["PARTS", "GO TO PARTS LIST →", SIGNAL],
    ["TABLE", "GO TO REVISIONS →", SIGNAL],
  ]);
});

test("a button glides to its view and rests at its framing; the cards stay drawn all the way, and no button is left on the sheet while it is there", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await atSignIn(page);
  await enter(page);
  for (const { stop, name } of REGIONS.filter((each) => each.stop !== "A")) {
    await region(page, name).click();
    await landedAt(page, stop);
    await cardsHeld(page, true);
    await expect(page.locator("[data-region]"), name).toHaveCount(0);
    await expect(control(page), name).toBeFocused();
    await control(page).click();
    await landedAt(page, "OVERVIEW");
    await expect(page.locator("[data-region]")).toHaveCount(8);
    await expect(
      region(page, name),
      `${name}: where it came from`,
    ).toBeFocused();
    await cardsHeld(page, true);
  }
});

test("inside a view nothing lies over the drawing: no button, so a neighbour on screen is not a tap, and the notes' links work with a mouse, in the same tab", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await atSignIn(page);
  await enter(page);
  await region(page, "Main view").click();
  await landedAt(page, "MAIN");
  await expect(page.locator("[data-region]")).toHaveCount(0);
  const over = await page.evaluate(() => {
    const x = document.querySelector('[data-part="edge-pawl"]')!;
    const box = x.getBoundingClientRect();
    const at = document.elementFromPoint(
      box.left + box.width / 2,
      box.top + box.height / 2,
    );
    return {
      onScreen: box.right < innerWidth && box.left > 0,
      region: at?.closest("[data-region]") !== null,
    };
  });
  expect(over.onScreen, "View X lies on the screen at the main view").toBe(
    true,
  );
  expect(over.region, "no button lies over View X").toBe(false);
  await control(page).click();
  await landedAt(page, "OVERVIEW");

  for (const [name, path] of [
    ["See sheet 2: privacy", "/privacy"],
    ["See sheet 3: terms of use", "/terms"],
  ] as const) {
    await atSignIn(page);
    await enter(page);
    await region(page, "Notes").click();
    await landedAt(page, "N");
    await expect(page.locator("[data-region]")).toHaveCount(0);
    const link = page.getByRole("link", { name, exact: true });
    await expect(link).not.toHaveAttribute("target");
    await link.click();
    await page.waitForURL(`**${path}`);
    expect(new URL(page.url()).pathname).toBe(path);
  }
});

test("Escape goes to the whole sheet and back to the region it came from, then leaves back on the control; Enter on a button goes and moves the focus to ZOOM OUT", async ({
  page,
}) => {
  await atSignIn(page);
  await enter(page);
  await region(page, "Detail B").focus();
  await page.keyboard.press("Enter");
  await landedAt(page, "B");
  await expect(page.locator("[data-region]")).toHaveCount(0);
  await expect(control(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await landedAt(page, "OVERVIEW");
  await expect(region(page, "Detail B")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-region]")).toHaveCount(0);
  await landedAt(page, "A");
  await expect(view(page, "methods")).toBeVisible();
  await cardsHeld(page, false);
  await expect(control(page)).toBeFocused();
});

const TAB_ORDER = [
  "See sheet 2: privacy",
  "See sheet 3: terms of use",
  "cell proj",
  "cell privacy",
  "cell terms",
  "cell rev",
  ...REGIONS.map((each) => each.stop),
  "Zoom out",
  "Back to sign-in",
];

test("by keyboard alone: ZOOM OUT is not the page's first stop; zoomed out, Tab walks the drawing's links, every button in reading order, ZOOM OUT and Back, none in a card; Enter goes, Escape and Escape come back", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await atSignIn(page);
  await expect(control(page)).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement)?.blur());
  const onCard = (): Promise<boolean> =>
    page.evaluate(
      () => document.activeElement?.closest("[data-detail]") !== null,
    );
  await page.keyboard.press("Tab");
  expect(
    await control(page).evaluate((el) => el === document.activeElement),
    "the first Tab does not land on ZOOM OUT",
  ).toBe(false);
  for (let press = 0; press < 40; press += 1) {
    if (await control(page).evaluate((el) => el === document.activeElement)) {
      break;
    }
    await page.keyboard.press("Tab");
  }
  await expect(control(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-region]")).toHaveCount(8);
  await landedAt(page, "OVERVIEW");
  await expect(control(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(page.locator("[data-region]")).toHaveCount(8);
  await landedAt(page, "OVERVIEW");
  await expect(control(page)).toBeFocused();

  await page.mouse.click(5, 5);
  const walked: string[] = [];
  for (let press = 0; press < 40; press += 1) {
    await page.keyboard.press("Tab");
    expect(await onCard(), `Tab ${press + 1} stays out of the cards`).toBe(
      false,
    );
    const at = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement;
      const tag = el.querySelector("[data-tag]");
      return {
        stop:
          el.dataset.region ??
          (el.dataset.cell === undefined
            ? el.getAttribute("aria-label")
            : `cell ${el.dataset.cell}`),
        region: el.dataset.region !== undefined,
        name: el.getAttribute("aria-label"),
        ring: getComputedStyle(el).outlineStyle,
        tag: tag === null ? null : getComputedStyle(tag).opacity,
      };
    });
    walked.push(at.stop ?? "?");
    if (at.region) {
      expect(at.ring, `${at.name} shows its outline on focus`).toBe("solid");
      expect(at.tag, `${at.name} shows its tag on focus`).toBe("1");
    }
    if (at.name === "Back to sign-in") break;
  }
  expect(walked).toEqual(TAB_ORDER);

  await region(page, "Detail D").focus();
  await page.keyboard.press("Enter");
  await landedAt(page, "D");
  await expect(control(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await landedAt(page, "OVERVIEW");
  await expect(region(page, "Detail D")).toBeFocused();
  await region(page, "Revisions").focus();
  await page.keyboard.press("Space");
  await landedAt(page, "TABLE");
  await page.keyboard.press("Escape");
  await landedAt(page, "OVERVIEW");
  await expect(region(page, "Revisions")).toBeFocused();
  await page.keyboard.press("Escape");
  await landedAt(page, "A");
  await expect(page.locator("[data-region]")).toHaveCount(0);
  await expect(control(page)).toBeFocused();
  await cardsHeld(page, false);
});

test("the arrow keys turn no tab behind the zoomed-out sheet", async ({
  page,
}) => {
  await atSignIn(page);
  await signIn(page, owner);
  await openSection(page, "Devices");
  await still(page);
  await enter(page);
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowLeft");
  await still(page);
  await expect(view(page, "devices")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/key/devices");
  await expect(page.locator("[data-region]")).toHaveCount(8);
});

test("the button over the card goes back to it: Detail A to the same sign-in step with what was typed, Detail B to the same section", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await atSignIn(page);
  const field = view(page, "methods").getByLabel("Email or passkey");
  await field.fill("kept@example.com");
  await enter(page);
  await region(page, "Parts list").click();
  await landedAt(page, "PARTS");
  await control(page).click();
  await landedAt(page, "OVERVIEW");
  await region(page, "Detail A").click();
  await landedAt(page, "A");
  await expect(page.locator("[data-region]")).toHaveCount(0);
  await cardsHeld(page, false);
  await expect(view(page, "methods")).toBeVisible();
  await expect(field).toHaveValue("kept@example.com");
  await expect(control(page)).toBeFocused();

  await signIn(page, owner);
  await openSection(page, "Devices");
  await still(page);
  await enter(page);
  await region(page, "Detail A").click();
  await landedAt(page, "A");
  await expect(page.locator("[data-region]")).toHaveCount(0);
  await control(page).click();
  await landedAt(page, "OVERVIEW");
  await region(page, "Detail B").click();
  await landedAt(page, "B");
  await expect(page.locator("[data-region]")).toHaveCount(0);
  await expect(view(page, "devices")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/key/devices");
  await cardsHeld(page, false);
});

test("Back to sign-in returns to the same step with what was typed; Back to your key to the same section", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await atSignIn(page);
  const field = view(page, "methods").getByLabel("Email or passkey");
  await field.fill("kept@example.com");
  await enter(page);
  await region(page, "Parts list").click();
  await landedAt(page, "PARTS");
  await page.getByRole("button", { name: "Back to sign-in" }).click();
  await landedAt(page, "A");
  await cardsHeld(page, false);
  await expect(view(page, "methods")).toBeVisible();
  await expect(field).toHaveValue("kept@example.com");
  await expect(control(page)).toBeFocused();

  await signIn(page, owner);
  await openSection(page, "Devices");
  await still(page);
  await enter(page);
  await region(page, "Main view").click();
  await landedAt(page, "MAIN");
  await expect(
    page.getByRole("button", { name: "Back to sign-in" }),
  ).toHaveCount(0);
  await expect(page.locator("[data-explore]").getByRole("button")).toHaveText([
    "ZOOM OUT ⤢",
    "BACK TO YOUR KEY",
  ]);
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
  for (const name of ["Main view", "Detail D", "Parts list"]) {
    await region(page, name).click();
    await still(page);
    await control(page).click();
    await still(page);
  }
  await control(page).click();
  await still(page);
  await region(page, "Detail A").click();
  await still(page);
  await page.getByRole("button", { name: "Zoom out" }).click();
  await still(page);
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
    for (const at of ["MAIN", "D", "PARTS", "OVERVIEW"] as const) {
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

test("the tag the card's own button shows at rest hangs inside its top edge and covers no view's heading at any desktop width, and no text of the card at 1280 px and wider, signed out and signed in", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const covered = (
    own: "A" | "B",
  ): Promise<{
    tag: { left: number; top: number; right: number; bottom: number };
    inside: boolean;
    headings: { text: string; hit: boolean }[];
    texts: { text: string; hit: boolean }[];
  }> =>
    page.evaluate((stop) => {
      const region = document.querySelector<HTMLElement>(
        `[data-region="${stop}"]`,
      )!;
      const tag = region.querySelector<HTMLElement>("[data-tag]")!;
      const t = tag.getBoundingClientRect();
      const r = region.getBoundingClientRect();
      const meets = (b: DOMRect | DOMRectReadOnly): boolean =>
        Math.min(t.right, b.right) - Math.max(t.left, b.left) > 0.5 &&
        Math.min(t.bottom, b.bottom) - Math.max(t.top, b.top) > 0.5;
      const card = document.querySelector<HTMLElement>(
        `[data-detail="${stop}"]`,
      )!;
      const texts: { text: string; hit: boolean }[] = [];
      const walker = document.createTreeWalker(card, NodeFilter.SHOW_TEXT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const text = (node.textContent ?? "").trim();
        if (text === "") continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const box of range.getClientRects()) {
          if (box.width > 0 && box.height > 0) {
            texts.push({ text: text.slice(0, 30), hit: meets(box) });
          }
        }
      }
      const headings = [
        ...document.querySelectorAll<SVGTextElement>("text[data-stop]"),
      ].map((el) => ({
        text: `${el.dataset.stop}: ${(el.textContent ?? "").slice(0, 30)}`,
        hit: meets(el.getBoundingClientRect()),
      }));
      return {
        tag: { left: t.left, top: t.top, right: t.right, bottom: t.bottom },
        inside:
          t.left >= r.left - 0.5 &&
          t.top >= r.top - 0.5 &&
          t.right <= r.right + 0.5 &&
          t.bottom <= r.bottom + 0.5,
        headings,
        texts,
      };
    }, own);
  const check = async (
    own: "A" | "B",
    where: string,
    clearOfText: boolean,
  ): Promise<void> => {
    await expect(
      region(page, own === "A" ? "Detail A" : "Detail B"),
    ).toBeVisible();
    const seen = await covered(own);
    expect(seen.inside, `${where}: the tag lies inside Detail ${own}`).toBe(
      true,
    );
    expect(seen.headings.length, where).toBeGreaterThanOrEqual(8);
    expect(
      seen.headings.filter((each) => each.hit),
      `${where}: the tag covers a view's heading`,
    ).toEqual([]);
    if (!clearOfText) return;
    expect(seen.texts.length, where).toBeGreaterThan(3);
    expect(
      seen.texts.filter((each) => each.hit),
      `${where}: the tag covers text of the card`,
    ).toEqual([]);
  };
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    await atSignIn(page);
    await enter(page);
    await check(
      "A",
      `signed out at ${size.width} x ${size.height}`,
      size.width >= 1280,
    );
  }
  await signIn(page, owner);
  for (const size of WIDTHS) {
    await page.setViewportSize(size);
    await page.goto(`${PROVIDER}/key/profile`);
    await expect(view(page, "profile")).toBeVisible();
    await still(page);
    await enter(page);
    await check(
      "B",
      `signed in at ${size.width} x ${size.height}`,
      size.width >= 1280,
    );
  }
});

test("at the whole sheet the controls cover no view and fit the window, at every desktop width", async ({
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
        heights: [...box.querySelectorAll<HTMLElement>("button")].map(
          (each) => each.offsetHeight,
        ),
      };
    });
    expect(
      seen.left,
      `${where}: the controls lie right of the sheet's border`,
    ).toBeGreaterThan(seen.sheetRight);
    expect(seen.right, where).toBeLessThanOrEqual(size.width);
    expect(seen.bottom, where).toBeLessThanOrEqual(size.height);
    expect(seen.sheetLeft, where).toBeGreaterThanOrEqual(0);
    expect(seen.sheetTop, where).toBeGreaterThanOrEqual(0);
    expect(seen.sheetBottom, where).toBeLessThanOrEqual(size.height + 0.5);
    for (const height of seen.heights) {
      expect(height, where).toBeGreaterThanOrEqual(24);
    }
    await control(page).click();
    await still(page);
  }
});

test("the focus ring of both controls shows whole", async ({ page }) => {
  test.setTimeout(60_000);
  for (const size of [DESK, { width: 700, height: 500 }]) {
    await page.setViewportSize(size);
    await atSignIn(page);
    await enter(page);
    const items = page.locator("[data-explore] button");
    expect(await items.count()).toBe(2);
    for (let at = 0; at < 2; at += 1) {
      const item = items.nth(at);
      await item.focus();
      await page.keyboard.press("ArrowDown");
      const ring = await item.evaluate((el) => {
        const style = getComputedStyle(el);
        const reach =
          parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
        const own = el.getBoundingClientRect();
        return {
          shown: el.matches(":focus-visible") && style.outlineStyle !== "none",
          left: own.left - reach,
          right: innerWidth - (own.right + reach),
          top: own.top - reach,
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
      expect(ring.top, `${name}: top of the ring`).toBeGreaterThanOrEqual(-0.5);
    }
  }
});

function apartBy(from: number, to: number): number {
  return ((((to - from + 180) % 360) + 360) % 360) - 180;
}

for (const how of ["mouse", "touch"] as const) {
  test(`zoomed out, a ${how} drag on the wheel turns it tooth by tooth, the pawl still stops it backwards, and the camera stays`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      viewport: DESK,
      hasTouch: how === "touch",
    });
    const page = await context.newPage();
    await atSignIn(page);
    await enter(page);
    const rest = await wheelTurn(page);
    await dragWheel(page, 45, how);
    await still(page);
    expect(apartBy(rest, await wheelTurn(page))).toBeCloseTo(45, 0);
    await landedAt(page, "OVERVIEW");
    await expect(page.locator("[data-region]")).toHaveCount(8);
    await cardsHeld(page, true);
    const turned = await wheelTurn(page);
    await dragWheel(page, -45, how);
    await still(page);
    expect(apartBy(turned, await wheelTurn(page))).toBeCloseTo(0, 1);
    await landedAt(page, "OVERVIEW");
    await context.close();
  });
}

test("zoomed out, a plain click on the wheel still goes to the main view and turns nothing; there the wheel turns too, and a drag never goes anywhere", async ({
  page,
}) => {
  await atSignIn(page);
  await enter(page);
  const rest = await wheelTurn(page);
  const dial = await dialOf(page);
  const x = dial.cx + dial.r * Math.cos(dial.from);
  const y = dial.cy + dial.r * Math.sin(dial.from);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 1, y + 1);
  await page.mouse.up();
  await landedAt(page, "MAIN");
  expect(await wheelTurn(page)).toBe(rest);
  await dragWheel(page, 30);
  await still(page);
  expect(apartBy(rest, await wheelTurn(page))).toBeCloseTo(30, 0);
  await landedAt(page, "MAIN");
  await control(page).click();
  await landedAt(page, "OVERVIEW");
  await dragWheel(page, 30);
  await still(page);
  await landedAt(page, "OVERVIEW");
  await region(page, "Main view").press("Enter");
  await landedAt(page, "MAIN");
});

test("signed in and zoomed out, the wheel runs by itself, stands under a hand and turns with it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, owner);
  await still(page);
  await enter(page);
  await expect.poll(() => speedOf(page)).toBeCloseTo(-15, 0);
  const hand = await holdWheel(page);
  const rest = await wheelTurn(page);
  expect(await speedOf(page)).toBe(0);
  await hand.turn(-42);
  expect(apartBy(rest, await wheelTurn(page))).toBeCloseTo(-42, 0);
  await hand.release();
  await expect.poll(() => speedOf(page)).toBeCloseTo(-15, 0);
  await landedAt(page, "OVERVIEW");

  const dial = await dialOf(page);
  const at = (turned: number) =>
    [
      dial.cx + dial.r * Math.cos(dial.from + turned),
      dial.cy + dial.r * Math.sin(dial.from + turned),
    ] as const;
  await page.mouse.move(...at(0));
  await page.mouse.down();
  await page.mouse.move(...at(0.3));
  const held = await wheelTurn(page);
  await page.keyboard.press("Escape");
  await page.mouse.move(...at(0.6));
  await page.mouse.move(...at(0.9));
  await still(page);
  await page.mouse.move(...at(1.2));
  expect(
    apartBy(held, await wheelTurn(page)),
    "leaving lets go of the wheel, which runs on left",
  ).toBeLessThanOrEqual(0);
  await page.mouse.up();
});
