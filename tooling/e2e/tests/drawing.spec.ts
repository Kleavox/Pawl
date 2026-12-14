import { expect, test, type Page } from "@playwright/test";

import { PROVIDER } from "./pass-account";

function projected(page: Page): Promise<number> {
  return page.evaluate(() => {
    const ys = (el: Element, points: DOMPoint[]): number[] => {
      const m = (el as SVGGraphicsElement).getCTM()!;
      return points.map((p) => p.matrixTransform(m).y);
    };
    const along = (el: Element): DOMPoint[] => {
      const path = el as SVGGeometryElement;
      const length = path.getTotalLength();
      return Array.from({ length: 401 }, (_, at) => {
        const p = path.getPointAtLength((length * at) / 400);
        return new DOMPoint(p.x, p.y);
      });
    };
    const lines = (el: Element): number[] =>
      ys(
        el,
        [
          ...(el.getAttribute("d") ?? "").matchAll(/M(-?[\d.]+) (-?[\d.]+)H/gu),
        ].map((found) => new DOMPoint(Number(found[1]), Number(found[2]))),
      );
    const centre = (el: Element): number => {
      const [top, bottom] = lines(el);
      return (top! + bottom!) / 2;
    };
    let worst = 0;
    const near = (a: number, b: number): void => {
      worst = Math.max(worst, Math.abs(a - b));
    };
    const circles = [
      ...document.querySelectorAll(
        '[data-part="wheel"] circle[r="50"], [data-part="wheel"] circle[data-index]',
      ),
    ];
    const holes = [...document.querySelectorAll('[data-part="edge-hole"]')];
    for (const index of [false, true]) {
      const main = circles
        .filter((el) => el.hasAttribute("data-index") === index)
        .map((el) => {
          const c = el as SVGCircleElement;
          return ys(el, [
            new DOMPoint(c.cx.baseVal.value, c.cy.baseVal.value),
          ])[0]!;
        })
        .sort((a, b) => a - b);
      const side = holes
        .filter((el) => el.hasAttribute("data-index") === index)
        .map(centre)
        .sort((a, b) => a - b);
      if (main.length !== side.length) return Infinity;
      main.forEach((y, at) => near(side[at]!, y));
    }
    const pawl = document.querySelector('[data-part="pawl"]')!;
    const outline = [
      ...ys(pawl.querySelector("path")!, along(pawl.querySelector("path")!)),
      ...ys(
        pawl.querySelector("[data-pivot]")!,
        along(pawl.querySelector("[data-pivot]")!),
      ),
    ];
    const plate = document.querySelector('[data-part="edge-pawl"] rect')!;
    const r = plate as SVGRectElement;
    const [top, bottom] = ys(plate, [
      new DOMPoint(r.x.baseVal.value, r.y.baseVal.value),
      new DOMPoint(
        r.x.baseVal.value,
        r.y.baseVal.value + r.height.baseVal.value,
      ),
    ]);
    near(top!, Math.min(...outline));
    near(bottom!, Math.max(...outline));
    for (const edge of document.querySelectorAll(
      '[data-part="edge-pawl-edge"]',
    )) {
      const [y] = lines(edge);
      near(y!, edge.getAttribute("data-edge") === "top" ? top! : bottom!);
    }
    return worst;
  });
}

test("View X projects the wheel's holes and the pawl's extent from the main view at rest", async ({
  page,
}) => {
  await page.goto(`${PROVIDER}/`);
  await expect.poll(() => projected(page), { timeout: 10_000 }).toBeLessThan(1);
});

test("View X holds the released pose on the Worker's page, with no script", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`${PROVIDER}/oauth/logout`);
  await expect.poll(() => projected(page), { timeout: 10_000 }).toBeLessThan(1);
  await context.close();
});

function pinState(page: Page): Promise<{
  hole: number;
  rod: number;
  holeOpacity: string;
  pin: string;
  edge: string;
}> {
  return page.evaluate(() => {
    const middle = (el: Element): number => {
      const box = el.getBoundingClientRect();
      return box.top + box.height / 2;
    };
    const hole = document.querySelector('[data-part="pin-hole"]')!;
    const pin = document.querySelector('[data-part="pin"]')!;
    const rod = document.querySelector('[data-part="edge-pin"]')!;
    return {
      hole: middle(hole),
      rod: middle(rod.querySelector("[data-shaft]")!),
      holeOpacity: getComputedStyle(hole).opacity,
      pin: getComputedStyle(pin).opacity,
      edge: getComputedStyle(rod).opacity,
    };
  });
}

test("the safety pin's hole is drawn at rest, level with the rod, and the pin and the rod are not", async ({
  page,
}) => {
  await page.goto(`${PROVIDER}/`);
  await expect
    .poll(() => pinState(page), { timeout: 10_000 })
    .toMatchObject({
      holeOpacity: "1",
      pin: "0",
      edge: "0",
    });
  const at = await pinState(page);
  expect(Math.abs(at.hole - at.rod)).toBeLessThan(0.5);
});

test("the Worker's page shows the hole too, and never the pin", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`${PROVIDER}/oauth/logout`);
  await expect
    .poll(() => pinState(page), { timeout: 10_000 })
    .toMatchObject({
      holeOpacity: "1",
      pin: "0",
      edge: "0",
    });
  await context.close();
});
