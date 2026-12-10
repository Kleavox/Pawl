import type { vi } from "vitest";
import { DETAIL_D, engaged, pawlOutline, WHEEL, WHEEL_PATH } from "@pawl/ui";

import { degreesOf } from "./parts";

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
const slideOf: Read = (key) =>
  Number(SLIDE.exec(String(key.transform))?.[1] ?? NaN);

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

function angleAt(
  bars: readonly Bar[],
  el: Element,
  base: number,
  t: number,
  read: Read = turnOf,
): number {
  let angle = base;
  for (const bar of bars) {
    if (bar.el !== el || bar.keys.length < 2 || bar.off) continue;
    if (bar.keys.some((key) => Number.isNaN(read(key)))) continue;
    const start = (bar.born ?? 0) + Number(bar.opts.delay ?? 0);
    const end = start + Number(bar.opts.duration);
    const fill = bar.opts.fill ?? "none";
    let value: number | undefined;
    if (t < start) {
      if (fill === "both" || fill === "backwards") {
        value = valueOf(bar, 0, read);
      }
    } else if (t >= end) {
      if (fill === "both" || fill === "forwards") {
        value = valueOf(bar, 1, read);
      }
    } else {
      value = valueOf(bar, (t - start) / (end - start), read);
    }
    if (value === undefined) continue;
    angle = bar.opts.composite === "add" ? angle + value : value;
  }
  return angle;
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

const slidFrom = (el: Element): number =>
  Number(SLIDE.exec((el as HTMLElement).style.transform)?.[1] ?? 0);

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
  slid: (el: Element) => number;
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
  const slid = (el: Element, upTo = bars.length): number =>
    angleAt(bars.slice(0, upTo), el, slidFrom(el), now, slideOf);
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
      cancel: () => {
        if (bar.off) return;
        bar.off = true;
        fire("cancel");
      },
      commitStyles: () => {
        if (bar.off) return;
        if (bar.keys.every((key) => key.transform === undefined)) {
          el.style.opacity = String(shown(el, index));
        } else if (bar.keys.every((key) => !Number.isNaN(slideOf(key)))) {
          el.style.transform = `translateY(${slid(el, index)}px)`;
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
    slide: slider(scope),
  };
}

function slider(scope: ParentNode): Element {
  const found = scope.querySelector('[data-follows="pawl"][data-slide]');
  if (found === null) throw new Error("View X has no sliding pawl");
  return found;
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
  const scale = Number(shown.slide.getAttribute("data-ratio"));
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
    detail.slide = Math.max(
      detail.slide,
      Math.abs(
        line.slid(shown.slide) - scale * Math.sin((lift * Math.PI) / 180),
      ),
    );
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
