import { type Page } from "@playwright/test";
import { transformFor, type Framing } from "@pawl/ui/camera";

export interface Pose {
  s: number;
  x: number;
  y: number;
}

export interface Frame {
  t: number;
  framing: string;
  transform: string;
  moving: number;
}

export const DESKTOPS = [
  { width: 1440, height: 900 },
  { width: 1280, height: 720 },
  { width: 2560, height: 1080 },
] as const;

export const PHONES = [
  { width: 390, height: 844 },
  { width: 360, height: 640 },
] as const;

export function poseOf(transform: string): Pose {
  const matrix = /^matrix\(([^)]+)\)$/u.exec(transform);
  if (matrix === null) {
    if (transform === "none" || transform === "") return { s: 1, x: 0, y: 0 };
    throw new Error(`not a 2D transform: ${transform}`);
  }
  const [a, , , , e, f] = matrix[1]!.split(",").map(Number);
  return { s: a!, x: e!, y: f! };
}

export function expectedPose(
  framing: Framing,
  viewport: { width: number; height: number },
): Pose {
  const css = transformFor(framing, viewport);
  const parts =
    /^translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\((-?[\d.]+)\)$/u.exec(css);
  if (parts === null) throw new Error(`unreadable camera transform: ${css}`);
  return { x: Number(parts[1]), y: Number(parts[2]), s: Number(parts[3]) };
}

export function apart(a: Pose, b: Pose): number {
  return Math.max(
    Math.abs(a.x - b.x),
    Math.abs(a.y - b.y),
    Math.abs(a.s - b.s) * 1000,
  );
}

export async function watchFrames(page: Page): Promise<() => Promise<Frame[]>> {
  await page.addInitScript(() => {
    const frames: unknown[] = [];
    (window as unknown as { frames: unknown[] }).frames = frames;
    const tick = (): void => {
      const world = document.querySelector<HTMLElement>("[data-world]");
      if (world !== null) {
        const phone = window.innerWidth < 700;
        const layer = phone
          ? (world.querySelector<HTMLElement>("[data-sheet]") ?? world)
          : world;
        frames.push({
          t: performance.now(),
          framing: document.documentElement.dataset.framing ?? "",
          transform: getComputedStyle(layer).transform,
          moving: layer.getAnimations().length,
        });
      }
      if (frames.length < 60 && performance.now() < 4000) {
        requestAnimationFrame(tick);
      }
    };
    requestAnimationFrame(tick);
  });
  return () =>
    page.evaluate(() =>
      (window as unknown as { frames: Frame[] }).frames.slice(),
    );
}

export async function startSampling(page: Page): Promise<void> {
  await page.evaluate(() => {
    const world = document.querySelector<HTMLElement>("[data-world]")!;
    const phone = window.innerWidth < 700;
    const layer = phone
      ? (world.querySelector<HTMLElement>("[data-sheet]") ?? world)
      : world;
    const samples: unknown[] = [];
    const box = window as unknown as {
      samples: unknown[];
      sampling: boolean;
    };
    box.samples = samples;
    box.sampling = true;
    const tick = (frame: number): void => {
      samples.push({
        t: frame,
        transform: getComputedStyle(layer).transform,
        framing: document.documentElement.dataset.framing ?? "",
      });
      if (box.sampling) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

export async function stopSampling(
  page: Page,
): Promise<{ t: number; transform: string; framing: string }[]> {
  return page.evaluate(() => {
    const box = window as unknown as {
      samples: { t: number; transform: string; framing: string }[];
      sampling: boolean;
    };
    box.sampling = false;
    return box.samples.slice();
  });
}
