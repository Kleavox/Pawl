import { expect, test, type Locator, type Page } from "@playwright/test";

import { goKey, PROVIDER, stamp, view } from "./pass-account";
import { dejaVu } from "./support/fonts";
import { still } from "./support/motion";

const SIGNAL = "rgb(255, 90, 31)";

const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
] as const;

const LINKS = [
  {
    note: 4,
    name: "See sheet 2: privacy",
    text: "SEE SHEET 2",
    path: "/privacy",
    by: "key",
  },
  {
    note: 5,
    name: "See sheet 3: terms of use",
    text: "SEE SHEET 3",
    path: "/terms",
    by: "pointer",
  },
] as const;

async function atNotes(page: Page): Promise<void> {
  await page.goto(`${PROVIDER}/`);
  await view(page, "methods")
    .getByRole("button", { name: "Create one" })
    .click();
  const who = view(page, "register");
  await who.locator('input[name="username"]').fill(`notes${stamp()}`);
  await who.locator('input[name="email"]').fill(`notes-${stamp()}@example.com`);
  await goKey(page).click();
  await expect(view(page, "register-key")).toBeVisible();
  await page.getByRole("button", { name: "NOTE 1" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-framing", "N");
  await still(page);
}

async function lies(page: Page, note: number) {
  return page.evaluate((n) => {
    const line = document.querySelector<HTMLElement>(`[data-note="${n}"]`)!;
    const link = line.querySelector<HTMLElement>("a")!;
    const at = (id: number): number =>
      Number(
        document
          .querySelector(`[data-note="${id}"]`)!
          .closest("foreignObject")!
          .getAttribute("y"),
      );
    const left = link.offsetLeft - line.offsetLeft;
    const top = link.offsetTop - line.offsetTop;
    return {
      width: link.offsetWidth,
      left,
      right: line.offsetWidth - (left + link.offsetWidth),
      top,
      bottom: line.offsetHeight - (top + link.offsetHeight),
      spill: line.scrollWidth - line.offsetWidth,
      height: line.offsetHeight,
      pitch: at(n + 1) - at(n),
    };
  }, note);
}

async function seen(link: Locator) {
  return link.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      focused: el === document.activeElement,
      visible: el.matches(":focus-visible"),
      outlineStyle: style.outlineStyle,
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
      underline: style.textDecorationColor,
      line: style.textDecorationLine,
      transition: style.transitionDuration,
      moving: el.getAnimations().length,
    };
  });
}

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test.beforeEach(async ({ context }) => {
      await dejaVu(context);
    });

    test("notes 4 and 5 keep their links on their own line, inside the notes, at the first framing and at N", async ({
      page,
    }) => {
      await page.goto(`${PROVIDER}/`);
      await expect(view(page, "methods")).toBeVisible();
      await still(page);
      const first = await page.evaluate(
        () => document.documentElement.dataset.framing,
      );
      for (const { note } of LINKS) {
        const box = await lies(page, note);
        expect(box.width, `note ${note} at ${first}`).toBeGreaterThan(0);
        expect(box.left, `note ${note} at ${first}`).toBeGreaterThan(0);
        expect(box.right, `note ${note} at ${first}`).toBeGreaterThanOrEqual(
          -1,
        );
        expect(box.top, `note ${note} at ${first}`).toBeGreaterThanOrEqual(-1);
        expect(box.bottom, `note ${note} at ${first}`).toBeGreaterThanOrEqual(
          -1,
        );
        expect(box.spill, `note ${note} at ${first}`).toBeLessThanOrEqual(0);
        expect(box.height, `note ${note} is one line`).toBeLessThan(box.pitch);
      }
      await atNotes(page);
      for (const { note } of LINKS) {
        const box = await lies(page, note);
        expect(box.width, `note ${note} at N`).toBeGreaterThan(0);
        expect(box.left, `note ${note} at N`).toBeGreaterThan(0);
        expect(box.right, `note ${note} at N`).toBeGreaterThanOrEqual(-1);
        expect(box.top, `note ${note} at N`).toBeGreaterThanOrEqual(-1);
        expect(box.bottom, `note ${note} at N`).toBeGreaterThanOrEqual(-1);
        expect(box.spill, `note ${note} at N`).toBeLessThanOrEqual(0);
        expect(box.height, `note ${note} at N is one line`).toBeLessThan(
          box.pitch,
        );
      }
    });

    for (const link of LINKS) {
      test(`${link.name}: Tab reaches it at N and shows a ring, hover and focus turn its underline signal without moving, and ${link.by === "key" ? "Enter" : "a click"} opens ${link.path} in a new tab`, async ({
        page,
      }) => {
        await atNotes(page);
        const here = page.getByRole("link", { name: link.name });
        await expect(here).toHaveAttribute("href", link.path);
        await expect(here).toHaveText(link.text);

        const quiet = await seen(here);
        expect(quiet.line).toContain("underline");
        expect(quiet.underline).not.toBe(SIGNAL);

        let reached = false;
        for (let tabs = 0; tabs < 150 && !reached; tabs += 1) {
          await page.keyboard.press("Tab");
          reached = (await seen(here)).focused;
        }
        expect(reached, "Tab arrives at the link").toBe(true);
        const focus = await seen(here);
        expect(focus.visible).toBe(true);
        expect(focus.outlineStyle).toBe("solid");
        expect(focus.outlineWidth).toBe("2px");
        expect(focus.outlineColor).toBe(SIGNAL);
        expect(focus.underline).toBe(SIGNAL);
        expect(focus.transition).toBe("0s");
        expect(focus.moving).toBe(0);

        await here.evaluate((el) => el.blur());
        expect((await seen(here)).underline).not.toBe(SIGNAL);
        await here.hover();
        const hover = await seen(here);
        expect(hover.underline).toBe(SIGNAL);
        expect(hover.transition).toBe("0s");
        expect(hover.moving).toBe(0);

        await expect(here).toHaveAttribute("target", "_blank");
        await expect(here).toHaveAttribute("rel", "noopener noreferrer");
        const before = page.url();
        const opened = page.context().waitForEvent("page");
        if (link.by === "key") {
          await here.focus();
          await page.keyboard.press("Enter");
        } else {
          await here.click();
        }
        const apart = await opened;
        await apart.waitForLoadState("domcontentloaded");
        expect(apart.url()).toBe(`${PROVIDER}${link.path}`);
        expect(page.url()).toBe(before);
        await expect(page.locator("html")).toHaveAttribute("data-framing", "N");
      });
    }
  });
}
