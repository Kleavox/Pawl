import { expect, test, type Page } from "@playwright/test";

import { PROVIDER } from "./pass-account";

const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
] as const;

const SHEETS = ["/privacy", "/terms"] as const;

async function settled(page: Page, path: string): Promise<void> {
  await page.goto(`${PROVIDER}${path}`);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((each) => each.finished)),
  );
}

test("on a phone each sheet ends 20 px above the edge of the screen", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const path of SHEETS) {
    await settled(page, path);
    const left = await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>(
        '[data-detail="SHEET"]',
      )!;
      card.scrollTop = card.scrollHeight;
      const sheet = card.querySelector("article")!.lastElementChild!;
      return innerHeight - sheet.getBoundingClientRect().bottom;
    });
    expect(left, path).toBeCloseTo(20, 0);
  }
});

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    for (const path of SHEETS) {
      test(`${path}: every line of body text reads at 16 CSS px or more`, async ({
        page,
      }) => {
        await settled(page, path);
        const small = await page.evaluate(() => {
          const sheet = document.querySelector<HTMLElement>(
            "[data-sheet-no]:not([data-under])",
          )!;
          const scale = sheet.getBoundingClientRect().width / sheet.offsetWidth;
          const found: string[] = [];
          let read = 0;
          for (const el of sheet.querySelectorAll<HTMLElement>("*")) {
            const style = getComputedStyle(el);
            if (!style.fontFamily.includes("IBM Plex Sans")) continue;
            const own = [...el.childNodes].some(
              (node) =>
                node.nodeType === Node.TEXT_NODE &&
                (node.textContent ?? "").trim() !== "",
            );
            if (!own) continue;
            read += 1;
            const px = Number.parseFloat(style.fontSize) * scale;
            if (px < 16) {
              found.push(`${px.toFixed(2)}px: ${el.textContent!.slice(0, 40)}`);
            }
          }
          return { found, read };
        });
        expect(small.read, "body text was found").toBeGreaterThan(20);
        expect(small.found).toEqual([]);
        const cut = await page.evaluate(() =>
          [
            ...document.querySelectorAll<HTMLElement>(
              '[data-sheet-no]:not([data-under]) [data-part="title-block"] [data-value]',
            ),
          ]
            .filter((value) => value.scrollWidth > value.clientWidth)
            .map((value) => value.textContent),
        );
        expect(cut, "the sheet's title block is shown whole").toEqual([]);
      });
    }

    if (size.name === "phone") {
      test("/privacy: every dimension's arrows and lines stay inside the card's padding, clear of its edge", async ({
        page,
      }) => {
        await settled(page, "/privacy");
        const reach = await page.evaluate(() => {
          const card = document.querySelector<HTMLElement>(
            '[data-detail="SHEET"]',
          )!;
          const box = card.getBoundingClientRect();
          const left = box.left + card.clientLeft;
          const right = box.right - card.clientLeft;
          const marks = card.querySelectorAll<HTMLElement>(
            '[data-part="retention"] :is([data-arrow], [data-line], [data-open], [data-label])',
          );
          let near = Infinity;
          for (const mark of marks) {
            const rect = mark.getBoundingClientRect();
            near = Math.min(near, rect.left - left, right - rect.right);
          }
          return { near, marks: marks.length };
        });
        expect(reach.marks, "dimension marks were found").toBeGreaterThan(40);
        expect(reach.near).toBeGreaterThanOrEqual(8);
      });
    }
  });
}

test.describe("desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  for (const path of SHEETS) {
    test(`${path}: the other sheet lies under it, 40 down and 40 right, as long as it is`, async ({
      page,
    }) => {
      await settled(page, path);
      const set = await page.evaluate(() => {
        const top = document.querySelector<HTMLElement>(
          "[data-sheet-no]:not([data-under])",
        )!;
        const under = document.querySelector<HTMLElement>("[data-under]")!;
        const scale = top.getBoundingClientRect().width / top.offsetWidth;
        const a = top.getBoundingClientRect();
        const b = under.getBoundingClientRect();
        return {
          dx: (b.left - a.left) / scale,
          dy: (b.top - a.top) / scale,
          w: [top.offsetWidth, under.offsetWidth],
          h: [top.offsetHeight, under.offsetHeight],
          top: a.top,
          left: a.left,
          right: window.innerWidth - b.right,
          scroll: document.documentElement.scrollHeight,
          bottom: b.bottom + window.scrollY,
        };
      });
      expect(set.dx).toBeCloseTo(40, 1);
      expect(set.dy).toBeCloseTo(40, 1);
      expect(set.w[0]).toBe(1414);
      expect(set.w[1]).toBe(1414);
      expect(set.h[1]).toBe(set.h[0]);
      expect(set.h[0]).toBeGreaterThanOrEqual(2000);
      expect(set.top, "first paint shows the top of the sheet").toBeGreaterThan(
        0,
      );
      expect(set.top).toBeLessThan(80);
      expect(set.left).toBeGreaterThan(100);
      expect(set.right).toBeGreaterThan(100);
      expect(
        set.scroll,
        "the page scrolls past the bottom of the set",
      ).toBeGreaterThan(set.bottom);
    });
  }
});
