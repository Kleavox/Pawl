import { expect, test, type Page } from "@playwright/test";

import { PROVIDER } from "./pass-account";

interface Seen {
  at: number;
  scale: number;
  height: number;
}

async function watch(page: Page, ms: number): Promise<void> {
  await page.evaluate((until) => {
    const seen: Seen[] = [];
    Object.assign(window, { seen });
    const world = document.querySelector("[data-world]")!;
    let begun: number | null = null;
    const look = (now: number): void => {
      begun ??= now;
      const { a } = new DOMMatrix(getComputedStyle(world).transform);
      seen.push({ at: now - begun, scale: a, height: innerHeight });
      if (now - begun < until) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }, ms);
}

const seen = (page: Page): Promise<Seen[]> =>
  page.evaluate(() => (window as unknown as { seen: Seen[] }).seen);

for (const [bar, from, to] of [
  ["goes", 643, 676],
  ["comes", 676, 643],
] as const) {
  test(`when a browser's bar ${bar} while the camera zooms out, the camera lands on the new size with no second zoom`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1342, height: from });
    await page.goto(`${PROVIDER}/`);
    const zoom = page.getByRole("button", { name: "Zoom out" });
    await expect(zoom).toBeVisible();
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Animation.enable");
    await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.25 });
    await watch(page, 4200);
    await zoom.click();
    await page.waitForTimeout(1000);
    await page.setViewportSize({ width: 1342, height: to });
    await page.waitForTimeout(3800);
    const all = await seen(page);
    const rest = all.at(-1)!;
    expect(rest.height).toBe(to);
    expect(rest.scale).toBeCloseTo((0.43 * to) / 900, 4);
    const moved = all.findIndex((each) => each.height === to);
    const after = all.slice(moved + 1);
    expect(
      after.filter((each) => Math.abs(each.scale - rest.scale) > 0.001).length,
      "the camera was still moving when the window changed",
    ).toBeGreaterThan(10);
    const last = after.findLast(
      (each) => Math.abs(each.scale - rest.scale) > 0.00005,
    )!;
    expect(
      Math.abs(last.scale - rest.scale),
      "the camera eases into its rest instead of jumping to it",
    ).toBeLessThan(0.003);
    for (const each of after) {
      expect(each.scale, "never smaller than where it lands").toBeGreaterThan(
        rest.scale - 0.0005,
      );
    }
  });
}

test("a window that grows with no resize event, as Edge's does from its new-tab page, draws the sheet at its own size", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1358, height: 620 });
  await page.addInitScript(() => {
    window.addEventListener(
      "resize",
      (event) => event.stopImmediatePropagation(),
      true,
    );
  });
  await page.goto(`${PROVIDER}/`);
  await page.setViewportSize({ width: 1358, height: 654 });
  const zoom = page.getByRole("button", { name: "Zoom out" });
  await expect(zoom).toBeVisible();
  await watch(page, 1200);
  await page.waitForTimeout(100);
  await zoom.click();
  await page.waitForTimeout(1400);
  const all = await seen(page);
  expect(all[0]!.scale, "at rest").toBeCloseTo((0.857 * 654) / 900, 3);
  for (const [at, each] of all.slice(1).entries()) {
    expect(each.scale, "the drawing only ever gets smaller").toBeLessThan(
      all[at]!.scale + 0.0005,
    );
  }
  expect(all.at(-1)!.scale).toBeCloseTo((0.43 * 654) / 900, 3);
});
