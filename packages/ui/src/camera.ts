import { BAR, DUR, EASE, MOVE } from "./motion";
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
}

export interface Fit {
  phone: boolean;
  fit: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const DESIGN = { w: 1440, h: 900 } as const;

const PHONE = {
  below: 700,
  flat: 500,
  beside: 560,
  wide: 0.68,
  tall: 0.31,
  side: 0.4,
  keyboard: 88,
} as const;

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

const GEAR: Box = { x: 40, y: 345, w: 1250, h: 690 };
const SHEET: Box = { x: -60, y: -60, w: 2920, h: 2120 };
const WRITTEN: Box = { x: 2370, y: 455, w: 400, h: 330 };

export const PHONE_BOXES: Readonly<Record<Framing, Box>> = {
  WHOLE: SHEET,
  A: GEAR,
  A2: { x: 240, y: 345, w: 910, h: 690 },
  B: GEAR,
  LOCK: { x: 650, y: 360, w: 620, h: 380 },
  C: { x: 240, y: 690, w: 950, h: 600 },
  N: WRITTEN,
  OFF: { x: 2270, y: 1640, w: 760, h: 440 },
  TABLE: { x: 2370, y: 88, w: 400, h: 340 },
  SHEET: WRITTEN,
  MAIN: GEAR,
  D: GEAR,
  X: GEAR,
  PARTS: GEAR,
  OVERVIEW: SHEET,
};

export function onPhone({ width, height }: Viewport): boolean {
  return width < PHONE.below || height < PHONE.flat;
}

function windowOf({ width, height }: Viewport): {
  beside: boolean;
  w: number;
  h: number;
} {
  if (height < PHONE.flat && width >= PHONE.beside) {
    return { beside: true, w: Math.round(width * PHONE.side), h: height };
  }
  return {
    beside: false,
    w: width,
    h: Math.round(Math.min(width * PHONE.wide, height * PHONE.tall)),
  };
}

export function fitOf(viewport: Viewport): Fit {
  const { width, height } = viewport;
  if (onPhone(viewport)) {
    const { w, h } = windowOf(viewport);
    return { phone: true, fit: 1, x: 0, y: 0, w, h };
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
  if (onPhone(viewport)) {
    const { beside, w, h } = windowOf(viewport);
    const box = PHONE_BOXES[framing];
    const s = Math.min(w / box.w, h / box.h);
    const spare = beside ? (h - box.h * s) / 2 : 0;
    return `translate(${round(w / 2 - (box.x + box.w / 2) * s)}px, ${round(spare - box.y * s)}px) scale(${round(s)})`;
  }
  const { fit, x: left, y: top } = fitOf(viewport);
  const { s, x, y } = FRAMINGS[framing];
  return `translate(${round(left - x * s * fit)}px, ${round(top - y * s * fit)}px) scale(${round(s * fit)})`;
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

export function moving(layer: HTMLElement): boolean {
  return running.has(layer);
}

function sheetOf(layer: HTMLElement): HTMLElement {
  return layer.querySelector<HTMLElement>("[data-sheet]") ?? layer;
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
  const move = target.animate([{ transform: start, offset: 0 }], {
    delay,
    duration,
    easing: EASE.draft,
    fill: delay > 0 ? "both" : "forwards",
  });
  hold(layer, move);
  return move;
}

export function setFraming(layer: HTMLElement, framing: Framing): void {
  running.get(layer)?.cancel();
  running.delete(layer);
  layer.style.removeProperty("transform");
  sheetOf(layer).style.removeProperty("transform");
  layer.ownerDocument.documentElement.dataset.framing = framing;
}

export interface Keyboard {
  covered: number;
  pan: number;
}

export function setKeyboard(
  layer: HTMLElement,
  keyboard: Keyboard | null,
  viewport: Viewport,
): void {
  const root = layer.ownerDocument.documentElement;
  const open = keyboard !== null && onPhone(viewport);
  root.style.setProperty("--kb", `${open ? keyboard.covered : 0}px`);
  root.style.setProperty("--pan", `${open ? keyboard.pan : 0}px`);
  if (root.hasAttribute("data-keyboard") === open) return;
  root.toggleAttribute("data-keyboard", open);
  const { beside, h } = windowOf(viewport);
  if (beside) return;
  const moved = h - Math.min(h, PHONE.keyboard);
  const [delay, duration] = BAR.window.shrink;
  for (const card of layer.querySelectorAll("[data-detail]")) {
    card.animate(
      [{ transform: `translateY(${open ? moved : -moved}px)`, offset: 0 }],
      { delay, duration, easing: EASE.out },
    );
  }
}
