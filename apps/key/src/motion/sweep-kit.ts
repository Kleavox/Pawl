import type { vi } from "vitest";
import {
  DETAIL_D,
  edgeHoles,
  engaged,
  pawlOutline,
  slideMoves,
  slideTransform,
  spanAt,
  WHEEL,
  WHEEL_PATH,
  type Slide,
} from "@pawl/ui";

import { degreesOf, slideOf } from "./parts";

export interface Bar {
  el: Element;
  keys: Keyframe[];
  opts: KeyframeAnimationOptions;
  off?: boolean;
  born?: number;
}

interface Pt {
  x: number;
  y: number;
}

const HUB: Pt = { x: WHEEL.cx, y: WHEEL.cy };

function about(p: Pt, centre: Pt, degrees: number): Pt {
  const turn = (degrees * Math.PI) / 180;
  const dx = p.x - centre.x;
  const dy = p.y - centre.y;
  return {
    x: centre.x + dx * Math.cos(turn) - dy * Math.sin(turn),
    y: centre.y + dx * Math.sin(turn) + dy * Math.cos(turn),
  };
}

const corners: Pt[] = [...WHEEL_PATH.matchAll(/[MLA]([^MLAZ]*)/gu)].flatMap(
  ([, rest]) => {
    const v = (rest?.match(/-?\d*\.?\d+/gu) ?? []).map(Number);
    return [{ x: v.at(-2)!, y: v.at(-1)! }];
  },
);

function enclosed(polygon: readonly Pt[], p: Pt): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (
      a.y > p.y !== b.y > p.y &&
      p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x
    ) {
      inside = !inside;
    }
  }
  return inside;
}

function toEdge(polygon: readonly Pt[], p: Pt): number {
  let nearest = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    const a = polygon[j]!;
    const b = polygon[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const span = dx * dx + dy * dy;
    const t =
      span === 0
        ? 0
        : Math.max(
            0,
            Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / span),
          );
    nearest = Math.min(
      nearest,
      Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy),
    );
  }
  return nearest;
}

export function overlap(wheel: number, lift: number): number {
  const pawl = pawlOutline(lift);
  let deepest = 0;
  for (const p of pawl) {
    if (Math.hypot(p.x - HUB.x, p.y - HUB.y) >= WHEEL.tip) continue;
    const seen = about(p, HUB, -wheel);
    if (enclosed(corners, seen)) {
      deepest = Math.max(deepest, toEdge(corners, seen));
    }
  }
  const xs = pawl.map((p) => p.x);
  const ys = pawl.map((p) => p.y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  for (const corner of corners) {
    const seen = about(corner, HUB, wheel);
    if (seen.x < left || seen.x > right || seen.y < top || seen.y > bottom) {
      continue;
    }
    if (enclosed(pawl, seen)) deepest = Math.max(deepest, toEdge(pawl, seen));
  }
  return deepest;
}

function bezier(css: string | undefined): (x: number) => number {
  const v = (css?.match(/-?\d*\.?\d+/gu) ?? []).map(Number);
  if (v.length !== 4) return (x) => x;
  const [x1, y1, x2, y2] = v as [number, number, number, number];
  const at = (a: number, b: number, s: number): number =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  return (x) => {
    let low = 0;
    let high = 1;
    for (let step = 0; step < 40; step += 1) {
      const middle = (low + high) / 2;
      if (at(x1, x2, middle) < x) low = middle;
      else high = middle;
    }
    return at(y1, y2, (low + high) / 2);
  };
}

type Read = (key: Keyframe) => number;

const turnOf: Read = (key) => degreesOf(String(key.transform))!;
const opacityOf: Read = (key) => Number(key.opacity);
const SLIDE = /translateY\((-?[\d.e+-]+)px\)/u;
const STRETCH = /scaleY\((-?[\d.e+-]+)\)/u;
const shiftOf: Read = (key) =>
  Number(SLIDE.exec(String(key.transform))?.[1] ?? NaN);
const stretchOf: Read = (key) => {
  const css = String(key.transform);
  if (!SLIDE.test(css)) return NaN;
  return Number(STRETCH.exec(css)?.[1] ?? 1);
};

function valueOf(bar: Bar, progress: number, read: Read): number {
  const keys = bar.keys;
  const offsets = keys.map((key, at) =>
    typeof key.offset === "number" ? key.offset : at / (keys.length - 1),
  );
  const p = bezier(String(bar.opts.easing ?? "linear"))(progress);
  let at = 0;
  while (at < keys.length - 2 && p > offsets[at + 1]!) at += 1;
  const from = read(keys[at]!);
  const to = read(keys[at + 1]!);
  const span = offsets[at + 1]! - offsets[at]!;
  const local = span === 0 ? 1 : (p - offsets[at]!) / span;
  return from + (to - from) * bezier(keys[at]!.easing)(local);
}

function progressOf(bar: Bar, t: number): number | undefined {
  const start = (bar.born ?? 0) + Number(bar.opts.delay ?? 0);
  const end = start + Number(bar.opts.duration);
  if (bar.opts.iterations === Infinity && t >= start) {
    return ((t - start) / (end - start)) % 1;
  }
  const fill = bar.opts.fill ?? "none";
  if (t < start) {
    return fill === "both" || fill === "backwards" ? 0 : undefined;
  }
  if (t >= end) {
    return fill === "both" || fill === "forwards" ? 1 : undefined;
  }
  return (t - start) / (end - start);
}

const counts = (bar: Bar, el: Element, read: Read): boolean =>
  bar.el === el &&
  bar.keys.length >= 2 &&
  !bar.off &&
  bar.keys.every((key) => !Number.isNaN(read(key)));

function angleAt(
  bars: readonly Bar[],
  el: Element,
  base: number,
  t: number,
  read: Read = turnOf,
): number {
  let angle = base;
  for (const bar of bars) {
    if (!counts(bar, el, read)) continue;
    const progress = progressOf(bar, t);
    if (progress === undefined) continue;
    const value = valueOf(bar, progress, read);
    angle = bar.opts.composite === "add" ? angle + value : value;
  }
  return angle;
}

interface Slid {
  t: number;
  k: number;
}

function slidAt(
  bars: readonly Bar[],
  el: Element,
  base: Slid,
  now: number,
): Slid {
  let { t, k } = base;
  for (const bar of bars) {
    if (!counts(bar, el, shiftOf)) continue;
    const progress = progressOf(bar, now);
    if (progress === undefined) continue;
    const by = valueOf(bar, progress, shiftOf);
    const times = valueOf(bar, progress, stretchOf);
    [t, k] =
      bar.opts.composite === "add" ? [t + k * by, k * times] : [by, times];
  }
  return { t, k };
}

export interface Worst {
  at: number;
  wheel: number;
  lift: number;
  overlap: number;
}

export function worstPose(
  bars: readonly Bar[],
  parts: { wheel: Element; pawl: Element },
  from: { wheel: number; pawl: number },
  step = 2,
): Worst {
  const ends = bars.map(
    (bar) => Number(bar.opts.delay ?? 0) + Number(bar.opts.duration),
  );
  const last = Math.max(0, ...ends);
  const worst: Worst = {
    at: 0,
    wheel: from.wheel,
    lift: from.pawl,
    overlap: 0,
  };
  for (let t = 0; t <= last + step; t += step) {
    const wheel = angleAt(bars, parts.wheel, from.wheel, t);
    const lift = angleAt(bars, parts.pawl, from.pawl, t);
    const deep = overlap(wheel, lift);
    if (deep > worst.overlap)
      Object.assign(worst, { at: t, wheel, lift, overlap: deep });
  }
  return worst;
}

const poseOf = (el: Element): number =>
  degreesOf((el as HTMLElement).style.transform) ?? 0;

const slidFrom = (el: Element): Slid => {
  const css = (el as HTMLElement).style.transform;
  return {
    t: Number(SLIDE.exec(css)?.[1] ?? 0),
    k: Number(STRETCH.exec(css)?.[1] ?? 1),
  };
};

export const FAKED: NonNullable<
  Parameters<typeof vi.useFakeTimers>[0]
>["toFake"] = [
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "Date",
  "performance",
  "queueMicrotask",
];

export interface Timeline {
  readonly bars: Bar[];
  now: () => number;
  pose: (el: Element) => number;
  shown: (el: Element) => number;
  slid: (el: Element) => Slid;
  run: (until: number, watch?: (now: number, settled: boolean) => void) => void;
  idle: () => boolean;
}

export function timeline(advance: (ms: number) => void): Timeline {
  let now = 0;
  const bars: Bar[] = [];
  const due: { at: number; bar: Bar; finish: () => void }[] = [];
  const pose = (el: Element, upTo = bars.length): number =>
    angleAt(bars.slice(0, upTo), el, poseOf(el), now);
  const shown = (el: Element, upTo = bars.length): number =>
    angleAt(
      bars.slice(0, upTo),
      el,
      Number((el as HTMLElement).style.opacity || 1),
      now,
      opacityOf,
    );
  const slid = (el: Element, upTo = bars.length): Slid =>
    slidAt(bars.slice(0, upTo), el, slidFrom(el), now);
  Element.prototype.animate = function animate(
    this: Element,
    keys: Keyframe[] | PropertyIndexedKeyframes | null,
    opts?: number | KeyframeAnimationOptions,
  ): Animation {
    const el = this as HTMLElement;
    const timing = opts as KeyframeAnimationOptions;
    const bar: Bar = { el, keys: keys as Keyframe[], opts: timing, born: now };
    const index = bars.push(bar);
    const listeners: Record<string, (() => void)[]> = {};
    let done = false;
    const fire = (type: string): void => {
      for (const listener of listeners[type] ?? []) listener();
    };
    const animation = {
      id: "",
      get currentTime(): number {
        return now - bar.born!;
      },
      cancel: () => {
        if (bar.off) return;
        bar.off = true;
        fire("cancel");
      },
      commitStyles: () => {
        if (bar.off) return;
        if (bar.keys.every((key) => key.transform === undefined)) {
          el.style.opacity = String(shown(el, index));
        } else if (bar.keys.every((key) => !Number.isNaN(shiftOf(key)))) {
          const { t, k } = slid(el, index);
          const stretched = bar.keys.some((key) =>
            STRETCH.test(String(key.transform)),
          );
          el.style.transform = stretched
            ? `translateY(${t}px) scaleY(${k})`
            : `translateY(${t}px)`;
        } else {
          el.style.transform = `rotate(${pose(el, index)}deg)`;
        }
      },
      finish: () => {
        if (done || bar.off) return;
        done = true;
        fire("finish");
      },
      addEventListener: (type: string, listener: () => void) => {
        (listeners[type] ??= []).push(listener);
      },
    };
    if (timing.iterations === Infinity) {
      return animation as unknown as Animation;
    }
    due.push({
      at: now + Number(timing.delay ?? 0) + Number(timing.duration),
      bar,
      finish: animation.finish,
    });
    return animation as unknown as Animation;
  };
  return {
    bars,
    now: () => now,
    pose: (el) => pose(el),
    shown: (el) => shown(el),
    slid: (el) => slid(el),
    idle: () => due.length === 0,
    run: (until, watch) => {
      while (now < until) {
        now += 1;
        watch?.(now, false);
        advance(1);
        for (const item of due.filter((each) => each.at <= now)) {
          due.splice(due.indexOf(item), 1);
          if (!item.bar.off) item.finish();
        }
        watch?.(now, true);
      }
    },
  };
}

export interface Jumps {
  lift: number;
  wheel: number;
  liftAt: number;
  wheelAt: number;
}

export type Step = readonly [at: number, act: () => void];

export interface Detailed {
  overlap: number;
  drift: number;
  lag: number;
  slide: number;
}

interface Slider {
  el: Element;
  slide: Slide;
  driver: "wheel" | "pawl";
}

function detailOf(wheel: Element) {
  const scope = wheel.closest("[data-world]") ?? wheel.ownerDocument;
  const find = (selector: string): Element => {
    const found = scope.querySelector(`[data-part="detail-d"] ${selector}`);
    if (found === null) throw new Error(`Detail D has no ${selector}`);
    return found;
  };
  return {
    wheel: find('[data-follows="wheel"]'),
    pawl: find('[data-follows="pawl"]'),
    engaged: find('[data-shows="engaged"]'),
    clear: find('[data-shows="clear"]'),
    sliders: sliders(scope),
  };
}

function sliders(scope: ParentNode): Slider[] {
  const found = Array.from(scope.querySelectorAll("[data-slide]"), (el) => ({
    el,
    slide: slideOf(el)!,
    driver: el.getAttribute("data-follows") as "wheel" | "pawl",
  }));
  for (const driver of ["wheel", "pawl"] as const) {
    if (!found.some((one) => one.driver === driver)) {
      throw new Error(`View X has nothing sliding with the ${driver}`);
    }
  }
  return found;
}

function shownMoves(slide: Slide, { t, k }: Slid): number[] {
  if (slide.plate === null || slide.edge !== null) return [t];
  const rest = spanAt(slide.plate, 0);
  return [t, t + (k - 1) * (rest.bottom - rest.top)];
}

export function sweep(
  line: Timeline,
  parts: { wheel: Element; pawl: Element },
  steps: readonly Step[],
  settle: () => boolean,
): Worst & { jumps: Jumps; detail: Detailed } {
  const start = line.now();
  const jumps: Jumps = { lift: 0, wheel: 0, liftAt: 0, wheelAt: 0 };
  const shown = detailOf(parts.wheel);
  const detail: Detailed = { overlap: 0, drift: 0, lag: 0, slide: 0 };
  let wrong = 0;
  const worst: Worst = { at: 0, wheel: 0, lift: 0, overlap: 0 };
  const seen = new Map<string, number>();
  let before = { wheel: 0, lift: 0 };
  const watch = (now: number, settled: boolean): void => {
    const wheel = line.pose(parts.wheel);
    const lift = line.pose(parts.pawl);
    if (!settled) {
      before = { wheel, lift };
      return;
    }
    if (Math.abs(lift - before.lift) > jumps.lift) {
      jumps.lift = Math.abs(lift - before.lift);
      jumps.liftAt = now - start;
    }
    if (Math.abs(wheel - before.wheel) > jumps.wheel) {
      jumps.wheel = Math.abs(wheel - before.wheel);
      jumps.wheelAt = now - start;
    }
    const key = `${wheel.toFixed(4)} ${lift.toFixed(4)}`;
    const deep = seen.get(key) ?? overlap(wheel, lift);
    seen.set(key, deep);
    if (deep > worst.overlap) {
      Object.assign(worst, { at: now - start, wheel, lift, overlap: deep });
    }
    const near = line.pose(shown.wheel);
    const far = line.pose(shown.pawl);
    detail.drift = Math.max(
      detail.drift,
      Math.abs(near - wheel),
      Math.abs(far - lift),
    );
    for (const { el, slide, driver } of shown.sliders) {
      const want = slideMoves(slide, driver === "wheel" ? wheel : lift);
      shownMoves(slide, line.slid(el)).forEach((value, at) => {
        detail.slide = Math.max(detail.slide, Math.abs(value - want[at]!));
      });
    }
    const there = `${near.toFixed(4)} ${far.toFixed(4)}`;
    const cut = seen.get(there) ?? overlap(near, far);
    seen.set(there, cut);
    detail.overlap = Math.max(detail.overlap, cut * DETAIL_D.scale);
    const reads = [line.shown(shown.engaged), line.shown(shown.clear)];
    const right = engaged(lift) ? [1, 0] : [0, 1];
    wrong = reads.every((value, at) => value === right[at]) ? 0 : wrong + 1;
    detail.lag = Math.max(detail.lag, wrong);
  };
  const queue = [...steps].sort((a, b) => a[0] - b[0]);
  watch(start, false);
  watch(start, true);
  for (const [at, act] of queue) {
    line.run(start + at, watch);
    watch(line.now(), false);
    act();
    watch(line.now(), true);
  }
  let guard = 0;
  while (!settle() && guard < 100) {
    line.run(line.now() + 50, watch);
    guard += 1;
  }
  line.run(line.now() + 50, watch);
  return { ...worst, jumps, detail };
}

export function viewX(): string {
  const holes = edgeHoles().map(
    ({ at, phase }) =>
      `<path data-part="edge-hole" data-follows="wheel" data-slide="" data-ratio="${at}" data-phase="${phase}" style="transform: ${slideTransform({ ratio: at, phase, plate: null, edge: null }, 0)}"></path>`,
  );
  const plates = (["pawl", "spring"] as const).flatMap((plate) => [
    `<g data-part="edge-${plate}" data-follows="pawl" data-slide="" data-plate="${plate}" style="transform: translateY(0px) scaleY(1)"></g>`,
    ...(["top", "bottom"] as const).map(
      (edge) =>
        `<path data-part="edge-${plate}-edge" data-follows="pawl" data-slide="" data-plate="${plate}" data-edge="${edge}" style="transform: translateY(0px)"></path>`,
    ),
  ]);
  return `<g data-part="edge-view">${[...holes, ...plates].join("")}</g>`;
}
