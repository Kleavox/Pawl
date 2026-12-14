import { BAR, DUR, EASE, MOVE } from "./motion";
import {
  CALLOUT,
  CUT,
  DETAIL_D,
  EDGE_VIEW,
  PAWL_TIP,
  SAFETY_PIN,
  WORLD,
} from "./world/geometry";

export type Framing =
  | "WHOLE"
  | "A"
  | "A2"
  | "B"
  | "LOCK"
  | "C"
  | "N"
  | "OFF"
  | "TABLE"
  | "SHEET"
  | "MAIN"
  | "D"
  | "X"
  | "PARTS"
  | "OVERVIEW";

export interface Pose {
  s: number;
  x: number;
  y: number;
}

export interface Viewport {
  width: number;
  height: number;
  keyboard?: boolean;
}

export interface Fit {
  phone: boolean;
  fit: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

const DESIGN = { w: 1440, h: 900 } as const;
const PHONE = {
  w: 390,
  h: 290,
  below: 700,
  s0: 0.42,
  maxFit: 1.0206,
  keyboard: { h: 120, lift: 90 },
} as const;

const CARD_TOP: Readonly<Partial<Record<Framing, number>>> = {
  A2: 200,
  WHOLE: 340,
};

export function cardTop(framing: Framing): number {
  return CARD_TOP[framing] ?? PHONE.h;
}

export const FRAMINGS: Readonly<Record<Framing, Pose>> = {
  WHOLE: { s: 0.45, x: -200, y: 0 },
  A: { s: 0.857, x: 700, y: 60 },
  A2: { s: 1, x: 840, y: 20 },
  B: { s: 0.857, x: 700, y: 860 },
  LOCK: { s: 0.857, x: 700, y: 370 },
  C: { s: 0.857, x: 60, y: 950 },
  N: { s: 1.6, x: 2120, y: 430 },
  OFF: { s: 0.857, x: 2500, y: 1300 },
  TABLE: { s: 1.2, x: 1970, y: -105 },
  SHEET: { s: 0.8, x: 4127, y: -60 },
  MAIN: { s: 0.85, x: -232, y: 320 },
  D: { s: 1.6, x: 1445, y: 1479 },
  X: { s: 0.96, x: 460, y: 396 },
  PARTS: { s: 1.6, x: 2120, y: 834 },
  OVERVIEW: { s: 0.43, x: -40, y: -46.5 },
};

function phoneCam(
  s: number,
  focus: { x: number; y: number },
  at: { x: number; y: number },
): Pose {
  return { s, x: focus.x - at.x / s, y: focus.y - at.y / s };
}

const HUB = { x: CALLOUT.B.cx, y: CALLOUT.B.cy };
const PIN = { x: SAFETY_PIN.cx, y: SAFETY_PIN.cy };
const CUT_LINE = { x: HUB.x, y: CUT.y };
const NOTES_MIDDLE = { x: 2570, y: 600 };
const REVISIONS_MIDDLE = { x: 2570, y: 270 };
const WINDOW_MIDDLE = { x: PHONE.w / 2, y: 145 };
const DETAIL_D_MIDDLE = { x: DETAIL_D.cx, y: DETAIL_D.cy };
const EDGE_MIDDLE = { x: EDGE_VIEW.axis.x1 + 54, y: EDGE_VIEW.axis.y };
const PARTS_MIDDLE = { x: 2570, y: 1120 };

export const PHONE_FRAMINGS: Readonly<Record<Framing, Pose>> = {
  WHOLE: { s: PHONE.w / WORLD.w, x: 0, y: -40 },
  A: phoneCam(PHONE.s0, PAWL_TIP, { x: 215, y: 150 }),
  A2: phoneCam(0.5, PAWL_TIP, { x: 215, y: 150 }),
  B: phoneCam(PHONE.s0, HUB, { x: 120, y: 150 }),
  LOCK: phoneCam(PHONE.s0, PIN, { x: 110, y: 130 }),
  C: phoneCam(PHONE.s0, CUT_LINE, { x: 195, y: 170 }),
  N: phoneCam(PHONE.s0, NOTES_MIDDLE, WINDOW_MIDDLE),
  OFF: { s: PHONE.s0, x: 2500, y: 1300 },
  TABLE: phoneCam(0.9, REVISIONS_MIDDLE, WINDOW_MIDDLE),
  SHEET: phoneCam(PHONE.s0, NOTES_MIDDLE, WINDOW_MIDDLE),
  MAIN: phoneCam(PHONE.s0, HUB, WINDOW_MIDDLE),
  D: phoneCam(PHONE.s0, DETAIL_D_MIDDLE, WINDOW_MIDDLE),
  X: phoneCam(PHONE.s0, EDGE_MIDDLE, WINDOW_MIDDLE),
  PARTS: phoneCam(PHONE.s0, PARTS_MIDDLE, WINDOW_MIDDLE),
  OVERVIEW: { s: PHONE.w / WORLD.w, x: 0, y: -40 },
};

export function fitOf(viewport: Viewport): Fit {
  const { width, height } = viewport;
  if (width < PHONE.below) {
    const fit = Math.min(width / PHONE.w, PHONE.maxFit);
    return {
      phone: true,
      fit,
      x: (width - PHONE.w * fit) / 2,
      y: 0,
      w: width,
      h: PHONE.h,
    };
  }
  const fit = Math.min(width / DESIGN.w, height / DESIGN.h);
  return {
    phone: false,
    fit,
    x: (width - DESIGN.w * fit) / 2,
    y: (height - DESIGN.h * fit) / 2,
    w: width,
    h: height,
  };
}

function round(value: number): number {
  return Number(value.toFixed(6)) || 0;
}

export function transformFor(framing: Framing, viewport: Viewport): string {
  const { phone, fit, x: left, y: top } = fitOf(viewport);
  const { s, x, y } = (phone ? PHONE_FRAMINGS : FRAMINGS)[framing];
  const lift = phone && viewport.keyboard === true ? PHONE.keyboard.lift : 0;
  return `translate(${round(left - x * s * fit)}px, ${round(top - y * s * fit - lift * fit)}px) scale(${round(s * fit)})`;
}

const PAIRS: Readonly<Record<string, number>> = MOVE.pairs;
const OUT_OF: Readonly<Partial<Record<Framing, number>>> = MOVE.from;
const INTO: Readonly<Partial<Record<Framing, number>>> = MOVE.into;

function centre(pose: Pose): { x: number; y: number } {
  return {
    x: pose.x + DESIGN.w / (2 * pose.s),
    y: pose.y + DESIGN.h / (2 * pose.s),
  };
}

export function durationOf(from: Framing, to: Framing): number {
  const named = PAIRS[`${from}>${to}`] ?? OUT_OF[from] ?? INTO[to];
  if (named !== undefined) return named;
  const a = centre(FRAMINGS[from]);
  const b = centre(FRAMINGS[to]);
  const distance = Math.hypot(a.x - b.x, a.y - b.y);
  return DUR.panMin + (DUR.panMax - DUR.panMin) * Math.min(1, distance / 2000);
}

const running = new WeakMap<HTMLElement, Animation>();
const sliding = new WeakMap<Element, Animation>();

export function moving(layer: HTMLElement): boolean {
  return running.has(layer);
}

function sheetOf(layer: HTMLElement): HTMLElement {
  return layer.querySelector<HTMLElement>("[data-sheet]") ?? layer;
}

function offsetOf(el: Element): number {
  const css = el.ownerDocument.defaultView?.getComputedStyle(el).transform;
  const matrix = /^matrix\(([^)]*)\)$/.exec(css ?? "");
  const f = matrix?.[1]?.split(",")[5];
  return f === undefined ? 0 : Number(f);
}

function shift(
  el: Element,
  start: number,
  end: number,
  timing: KeyframeAnimationOptions,
  moved = 0,
): void {
  const held = sliding.get(el);
  const begin = held === undefined ? start : offsetOf(el) + moved;
  held?.cancel();
  sliding.delete(el);
  if (begin === end) return;
  const animation = el.animate(
    [
      { transform: `translateY(${begin}px)` },
      { transform: `translateY(${end}px)` },
    ],
    timing,
  );
  sliding.set(el, animation);
  animation.addEventListener("finish", () => {
    if (sliding.get(el) === animation) sliding.delete(el);
  });
}

function hold(layer: HTMLElement, move: Animation): void {
  running.set(layer, move);
  move.addEventListener("finish", () => {
    if (running.get(layer) !== move) return;
    running.delete(layer);
    layer.style.removeProperty("transform");
    sheetOf(layer).style.removeProperty("transform");
    move.cancel();
  });
}

export function commitIfRendered(animation: Animation): void {
  try {
    animation.commitStyles();
  } catch (error) {
    if (
      !(error instanceof DOMException) ||
      error.name !== "InvalidStateError"
    ) {
      throw error;
    }
  }
}

function take(layer: HTMLElement, target: HTMLElement, start: string): string {
  const active = running.get(layer);
  if (active === undefined) return start;
  const current =
    layer.ownerDocument.defaultView?.getComputedStyle(target).transform;
  commitIfRendered(active);
  active.cancel();
  return current !== undefined && current !== "" && current !== "none"
    ? current
    : start;
}

export function moveTo(
  layer: HTMLElement,
  from: Framing,
  to: Framing,
  viewport: Viewport,
  delay = 0,
): Animation | null {
  const document = layer.ownerDocument;
  if (from === to && !running.has(layer)) {
    setFraming(layer, to);
    return null;
  }
  const { phone } = fitOf(viewport);
  const target = phone ? sheetOf(layer) : layer;
  const start = take(layer, target, transformFor(from, viewport));
  document.documentElement.dataset.framing = to;
  const duration = durationOf(from, to);
  const move = target.animate(
    [{ transform: start }, { transform: transformFor(to, viewport) }],
    {
      delay,
      duration,
      easing: EASE.draft,
      fill: delay > 0 ? "both" : "forwards",
    },
  );
  hold(layer, move);
  if (phone) {
    for (const card of layer.querySelectorAll("[data-detail]")) {
      const moved = cardTop(from) - cardTop(to);
      shift(
        card,
        moved,
        0,
        {
          delay,
          duration,
          easing: EASE.draft,
          fill: delay > 0 ? "backwards" : "none",
        },
        moved,
      );
    }
  }
  return move;
}

export function setFraming(layer: HTMLElement, framing: Framing): void {
  running.get(layer)?.cancel();
  running.delete(layer);
  layer.style.removeProperty("transform");
  sheetOf(layer).style.removeProperty("transform");
  for (const card of layer.querySelectorAll("[data-detail]")) {
    sliding.get(card)?.cancel();
    sliding.delete(card);
  }
  layer.ownerDocument.documentElement.dataset.framing = framing;
}

export function setKeyboard(
  layer: HTMLElement,
  open: boolean,
  viewport: Viewport,
): void {
  const root = layer.ownerDocument.documentElement;
  if (!fitOf(viewport).phone || root.hasAttribute("data-keyboard") === open) {
    return;
  }
  const framing = (root.dataset.framing as Framing | undefined) ?? "A";
  const target = sheetOf(layer);
  const [delay, duration] = BAR.window.shrink;
  const timing = { delay, duration, easing: EASE.out } as const;
  const start = take(
    layer,
    target,
    transformFor(framing, { ...viewport, keyboard: !open }),
  );
  root.toggleAttribute("data-keyboard", open);
  hold(
    layer,
    target.animate(
      [
        { transform: start },
        { transform: transformFor(framing, { ...viewport, keyboard: open }) },
      ],
      timing,
    ),
  );
  const curtain = layer.querySelector("[data-curtain]");
  if (curtain !== null) {
    const shut = PHONE.h - PHONE.keyboard.h;
    shift(curtain, open ? shut : 0, open ? 0 : shut, timing);
  }
}
