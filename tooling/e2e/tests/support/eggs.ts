import { type Page } from "@playwright/test";

export interface Dial {
  cx: number;
  cy: number;
  r: number;
  from: number;
}

export async function dialOf(page: Page): Promise<Dial> {
  return page.evaluate(() => {
    const wheel = document.querySelector('[data-part="wheel"]')!;
    const hub = wheel.querySelector("[data-hub]")!.getBoundingClientRect();
    const cx = hub.left + hub.width / 2;
    const cy = hub.top + hub.height / 2;
    const r = (hub.width / 2) * 1.3;
    const inside = (x: number, y: number): boolean =>
      x > 4 && y > 4 && x < innerWidth - 4 && y < innerHeight - 4;
    for (let degrees = 0; degrees < 360; degrees += 5) {
      const turn = (degrees * Math.PI) / 180;
      const x = cx + r * Math.cos(turn);
      const y = cy + r * Math.sin(turn);
      if (!inside(x, y)) continue;
      const found = document.elementFromPoint(x, y);
      if (found !== null && wheel.contains(found)) {
        return { cx, cy, r, from: turn };
      }
    }
    throw new Error("no point of the wheel can be pressed");
  });
}

export async function pivotOf(page: Page): Promise<{ x: number; y: number }> {
  return page.evaluate(() => {
    const pivot = document
      .querySelector('[data-part="pawl"] [data-pivot]')!
      .getBoundingClientRect();
    return { x: pivot.left + pivot.width / 2, y: pivot.top + pivot.height / 2 };
  });
}

export async function dragWheel(
  page: Page,
  degrees: number,
  how: "mouse" | "touch" = "mouse",
  step = 3,
): Promise<void> {
  const dial = await dialOf(page);
  const at = (turned: number) => {
    const angle = dial.from + (turned * Math.PI) / 180;
    return {
      x: dial.cx + dial.r * Math.cos(angle),
      y: dial.cy + dial.r * Math.sin(angle),
    };
  };
  const sign = Math.sign(degrees);
  const count = Math.ceil(Math.abs(degrees) / step);
  if (how === "mouse") {
    const start = at(0);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let index = 1; index <= count; index += 1) {
      const next = at(sign * index * step);
      await page.mouse.move(next.x, next.y);
    }
    await page.mouse.up();
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const start = at(0);
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [start],
  });
  for (let index = 1; index <= count; index += 1) {
    await cdp.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [at(sign * index * step)],
    });
  }
  await cdp.send("Input.dispatchTouchEvent", {
    type: "touchEnd",
    touchPoints: [],
  });
  await cdp.detach();
}

export async function wheelTurn(page: Page): Promise<number> {
  return page.evaluate(() => {
    const css = getComputedStyle(
      document.querySelector('[data-part="wheel"]')!,
    ).transform;
    const matrix = /^matrix\(([^)]+)\)$/u.exec(css);
    if (matrix === null) return 0;
    const [a = 0, b = 0] = matrix[1]!.split(",").map(Number);
    return Math.round(((Math.atan2(b, a) * 180) / Math.PI) * 100) / 100;
  });
}

export async function hubText(page: Page): Promise<string> {
  return (
    (await page.locator('[data-part="hub-bottom"]').first().textContent()) ?? ""
  );
}

export async function tapPawl(
  page: Page,
  times: number,
  before: () => Promise<void> = async () => undefined,
): Promise<void> {
  const at = await pivotOf(page);
  for (let index = 0; index < times; index += 1) {
    await before();
    await page.mouse.click(at.x, at.y);
  }
}

export async function pressKeys(
  page: Page,
  keys: readonly string[],
): Promise<void> {
  for (const key of keys) await page.keyboard.press(key);
}

export const KONAMI = [
  "ArrowUp",
  "ArrowUp",
  "ArrowDown",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowLeft",
  "ArrowRight",
  "b",
  "a",
] as const;
