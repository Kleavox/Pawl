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
      const [top, ...under] = document.elementsFromPoint(x, y);
      const found = top?.matches('[data-region="MAIN"]') ? under[0] : top;
      if (found !== undefined && wheel.contains(found)) {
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
  rest = 0,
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
    if (rest > 0) await page.waitForTimeout(rest);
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

export interface Hand {
  turn: (degrees: number) => Promise<void>;
  release: () => Promise<void>;
}

export async function holdWheel(page: Page): Promise<Hand> {
  const dial = await dialOf(page);
  let turned = 0;
  const go = (): Promise<void> => {
    const angle = dial.from + (turned * Math.PI) / 180;
    return page.mouse.move(
      dial.cx + dial.r * Math.cos(angle),
      dial.cy + dial.r * Math.sin(angle),
    );
  };
  await go();
  await page.mouse.down();
  return {
    turn: async (degrees) => {
      const count = Math.ceil(Math.abs(degrees) / 3);
      for (let index = 0; index < count; index += 1) {
        turned += degrees / count;
        await go();
      }
    },
    release: async () => {
      await page.waitForTimeout(STILL_HAND);
      await page.mouse.up();
    },
  };
}

export async function speedOf(page: Page): Promise<number> {
  return page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const wheel = document.querySelector('[data-part="wheel"]')!;
        const angle = (): number => {
          const { a, b } = new DOMMatrix(getComputedStyle(wheel).transform);
          return (Math.atan2(b, a) * 180) / Math.PI;
        };
        let first: [at: number, angle: number] | undefined;
        const tick = (now: number): void => {
          first ??= [now, angle()];
          if (now - first[0] < 800) {
            requestAnimationFrame(tick);
            return;
          }
          const gone = ((angle() - first[1] + 540) % 360) - 180;
          resolve((1000 * gone) / (now - first[0]));
        };
        requestAnimationFrame(tick);
      }),
  );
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

export interface Turned {
  t: number;
  wheel: number;
  pawl: number;
  detail: number;
  gear: number;
  pinion: number;
  drive: number;
}

export async function startTurning(page: Page): Promise<void> {
  await page.evaluate(() => {
    const angle = (selector: string): number => {
      const css = getComputedStyle(document.querySelector(selector)!).transform;
      const matrix = /^matrix\(([^)]+)\)$/u.exec(css);
      if (matrix === null) return 0;
      const [a = 0, b = 0] = matrix[1]!.split(",").map(Number);
      return (Math.atan2(b, a) * 180) / Math.PI;
    };
    const box = window as unknown as { turned: Turned[]; turning: boolean };
    box.turned = [];
    box.turning = true;
    const tick = (t: number): void => {
      box.turned.push({
        t,
        wheel: angle('[data-part="wheel"]'),
        pawl: angle('[data-part="pawl"]'),
        detail: angle('[data-part="detail-wheel"]'),
        gear: angle('[data-part="train"][data-name="gear-4"]'),
        pinion: angle('[data-part="train"][data-name="pinion-5"]'),
        drive: angle('[data-part="train"][data-name="drive-6"]'),
      });
      if (box.turning) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

export async function stopTurning(page: Page): Promise<Turned[]> {
  return page.evaluate(() => {
    const box = window as unknown as { turned: Turned[]; turning: boolean };
    box.turning = false;
    return box.turned.slice();
  });
}

export const STILL_HAND = 250;

export async function pawlLift(page: Page): Promise<number> {
  return page.evaluate(() => {
    const css = getComputedStyle(
      document.querySelector('[data-part="pawl"]')!,
    ).transform;
    const matrix = /^matrix\(([^)]+)\)$/u.exec(css);
    if (matrix === null) return 0;
    const [a = 0, b = 0] = matrix[1]!.split(",").map(Number);
    return (Math.atan2(b, a) * 180) / Math.PI;
  });
}

export const apartBy = (from: number, to: number): number =>
  ((((to - from) % 360) + 540) % 360) - 180;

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
