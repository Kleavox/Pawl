import { commitIfRendered, type Framing, type Viewport } from "@pawl/ui";
import { EASE } from "@pawl/ui/motion";

import { play, type SoundName } from "../sound";

export interface MotionParts {
  world: HTMLElement;
  wheel: Element;
  pawl: Element;
  hub: Element;
  panelOut?: Element | null;
  panelIn?: Element | null;
  rack?: Element | null;
  focus?: Element | null;
  pin?: Element | null;
}

export type Ease = keyof typeof EASE | "linear";
export type Span = readonly [start: number, dur: number];
type Slot = "hub" | "panelOut" | "panelIn";

export const TOOTH = 15;
export const DIGIT = 2.5;
export const LIFT = 6;
export const RIDE = 4;

const SLOTS: readonly Slot[] = ["hub", "panelOut", "panelIn"];

interface Held {
  animation: Animation;
  keep: boolean;
}

interface BarOptions {
  id?: string;
  keep?: boolean;
  hold?: boolean;
  fill?: FillMode;
}

const QUIET = /^(?:egg-|dial$)/u;

const live = new WeakMap<Element, Held[]>();
const timers = new WeakMap<Element, ReturnType<typeof setTimeout>[]>();
const lastEpoch = new WeakMap<Element, number>();
let epoch = 0;
let settles = 0;

export function stepping(): boolean {
  return performance.now() < settles;
}

const styleOf = (el: Element): CSSStyleDeclaration =>
  (el as Element & ElementCSSInlineStyle).style;

const NUMBER = String.raw`-?\d*\.?\d+(?:e[+-]?\d+)?`;
const TURN = new RegExp(String.raw`rotate\((${NUMBER})deg\)`, "u");
const MATRIX = new RegExp(
  String.raw`matrix\(\s*(${NUMBER})\s*,\s*(${NUMBER})`,
  "u",
);
const FLIP = new RegExp(String.raw`rotateX\((${NUMBER})deg\)`, "u");

function release(el: Element, { animation, keep }: Held): void {
  try {
    if (keep && el.isConnected) commitIfRendered(animation);
  } finally {
    animation.cancel();
  }
}

export function degreesOf(css: string): number | undefined {
  const turn = TURN.exec(css);
  if (turn?.[1] !== undefined) return Number(turn[1]);
  const matrix = MATRIX.exec(css);
  if (matrix?.[1] === undefined || matrix[2] === undefined) return undefined;
  return (Math.atan2(Number(matrix[2]), Number(matrix[1])) * 180) / Math.PI;
}

interface Follower {
  el: Element;
  ratio: number;
  id: string;
}

function followersOf(el: Element): Follower[] {
  const part = el.getAttribute("data-part");
  if (part !== "wheel" && part !== "pawl") return [];
  const id = part === "wheel" ? "train" : "spring";
  const scope = el.closest("[data-world]") ?? el.ownerDocument;
  return Array.from(
    scope.querySelectorAll(`[data-follows="${part}"][data-ratio]`),
    (follower) => ({
      el: follower,
      ratio: Number(follower.getAttribute("data-ratio")),
      id,
    }),
  );
}

const turnOf = (key: Keyframe): number | undefined =>
  typeof key.transform === "string" ? degreesOf(key.transform) : undefined;

const turns = (keys: Keyframe[]): boolean =>
  keys.some((key) => turnOf(key) !== undefined);

function mirrored(keys: Keyframe[], ratio: number): Keyframe[] {
  return keys.map((key) => {
    const degrees = turnOf(key);
    return {
      ...(degrees === undefined ? {} : { transform: spin(ratio * degrees) }),
      ...(key.offset === undefined ? {} : { offset: key.offset }),
      ...(key.easing === undefined ? {} : { easing: key.easing }),
    };
  });
}

function follow(el: Element, degrees: number): void {
  for (const { el: follower, ratio } of followersOf(el)) {
    styleOf(follower).transform = spin(ratio * degrees);
  }
}

function launch(
  el: Element,
  keys: Keyframe[],
  [start, dur]: Span,
  ease: Ease,
  id: string,
  { keep = true, hold = false, fill }: BarOptions,
): Animation {
  const animation = el.animate(keys, {
    delay: start,
    duration: dur,
    easing: ease === "linear" ? ease : EASE[ease],
    fill: fill ?? (lastEpoch.get(el) === epoch ? "forwards" : "both"),
    iterations: 1,
  });
  lastEpoch.set(el, epoch);
  animation.id = id;
  const item = { animation, keep };
  live.set(el, [...(live.get(el) ?? []), item]);
  if (!hold) {
    animation.addEventListener("finish", () => {
      live.set(
        el,
        (live.get(el) ?? []).filter((held) => held !== item),
      );
      release(el, item);
    });
  }
  return animation;
}

export function bar(
  el: Element,
  keys: Keyframe[],
  span: Span,
  ease: Ease = "linear",
  options: BarOptions = {},
): Animation {
  const id = options.id ?? "";
  if (!QUIET.test(id)) {
    settles = Math.max(settles, performance.now() + span[0] + span[1]);
  }
  const animation = launch(el, keys, span, ease, id, options);
  for (const follower of turns(keys) ? followersOf(el) : []) {
    launch(
      follower.el,
      mirrored(keys, follower.ratio),
      span,
      ease,
      follower.id,
      options,
    );
  }
  return animation;
}

export function calm(el: Element | null | undefined): boolean {
  if (!el) return false;
  for (const follower of followersOf(el)) calm(follower.el);
  for (const timer of timers.get(el) ?? []) clearTimeout(timer);
  timers.delete(el);
  const held = live.get(el);
  if (!held?.length) return false;
  live.delete(el);
  const failures: unknown[] = [];
  for (const item of held) {
    try {
      release(el, item);
    } catch (error) {
      failures.push(error);
    }
  }
  for (const failure of failures) reportError(failure);
  return true;
}

function land(el: Element | null | undefined): void {
  if (!el) return;
  for (const { animation } of live.get(el) ?? []) animation.finish();
}

export function begin(
  parts?: MotionParts,
  animates: readonly Slot[] = [],
): void {
  epoch += 1;
  if (!parts) return;
  for (const slot of SLOTS) {
    if (animates.includes(slot)) calm(parts[slot]);
    else land(parts[slot]);
  }
}

export function restAngle(el: Element): number {
  const stored = el.getAttribute("data-angle");
  if (stored !== null) return Number(stored);
  return degreesOf(styleOf(el).transform) ?? 0;
}

export function setAngle(el: Element, degrees: number): void {
  calm(el);
  el.setAttribute("data-angle", String(degrees));
  styleOf(el).transform = spin(degrees);
  follow(el, degrees);
}

const spin = (degrees: number): string => `rotate(${degrees}deg)`;

export function rotor(el: Element) {
  let rest = restAngle(el);
  const cut = calm(el);
  const pose = cut ? degreesOf(styleOf(el).transform) : undefined;
  let at =
    pose === undefined ? rest : pose + 360 * Math.round((rest - pose) / 360);
  if (cut) follow(el, at);
  return {
    get at(): number {
      return at;
    },
    get rest(): number {
      return rest;
    },
    by(delta: number, span: Span, ease: Ease = "linear", id = ""): Animation {
      const next = rest + delta;
      const animation = bar(
        el,
        [{ transform: spin(at) }, { transform: spin(next) }],
        span,
        ease,
        { id },
      );
      at = rest = next;
      el.setAttribute("data-angle", String(next));
      return animation;
    },
    kick(
      degrees: number,
      span: Span,
      ease: Ease = "linear",
      id = "",
    ): Animation {
      return bar(
        el,
        [{ transform: spin(rest + degrees) }, { transform: spin(rest) }],
        span,
        ease,
        { id, fill: "forwards" },
      );
    },
    nod(degrees: number, span: Span, id = ""): Animation {
      return bar(
        el,
        [
          { transform: spin(rest) },
          { transform: spin(rest - degrees) },
          { transform: spin(rest) },
        ],
        span,
        "linear",
        { id },
      );
    },
  };
}

export const some = (animation: Animation | null): Animation[] =>
  animation ? [animation] : [];

const shift = (pixels: number): string => `translateX(${pixels}px)`;

export function panels(
  parts: MotionParts,
  direction: 1 | -1,
  out: Span,
  into: Span,
): Animation[] {
  const list: Animation[] = [];
  if (parts.panelOut) {
    list.push(
      bar(
        parts.panelOut,
        [{ transform: shift(-12 * direction), opacity: 0 }],
        out,
        "in",
        { id: "panel-out", keep: false },
      ),
    );
  }
  if (parts.panelIn) {
    list.push(
      bar(
        parts.panelIn,
        [
          { transform: shift(12 * direction), opacity: 0 },
          { transform: shift(0), opacity: 1 },
        ],
        into,
        "out",
        { id: "panel-in" },
      ),
    );
  }
  return list;
}

const tilt = (degrees: number): string =>
  `perspective(240px) rotateX(${degrees}deg)`;

function flipFrom(hub: Element): Keyframe[] {
  const there = [{ transform: tilt(90), offset: 0.5 }, { transform: tilt(0) }];
  const inline = styleOf(hub).transform;
  const turn = FLIP.exec(inline);
  if (turn?.[1] !== undefined) {
    return [{ transform: tilt(Number(turn[1])) }, ...there];
  }
  return inline === "" || inline === "none"
    ? [{ transform: tilt(0) }, ...there]
    : there;
}

export function flip(hub: Element | null | undefined, span: Span): Animation[] {
  if (!hub) return [];
  return [bar(hub, flipFrom(hub), span, "linear", { id: "hub" })];
}

const TEETH = '[data-part="tooth"]';

export function grow(
  parts: MotionParts,
  which: number | "current",
  span: Span,
): Animation[] {
  const tooth =
    which === "current"
      ? parts.rack?.querySelector(`${TEETH}[data-state="current"]`)
      : parts.rack?.querySelectorAll(TEETH)[which];
  if (!tooth) return [];
  return [
    bar(
      tooth,
      [{ transform: "scale(.6)" }, { transform: "scale(1)" }],
      span,
      "click",
      {
        id: "rack",
      },
    ),
  ];
}

export function empty(parts: MotionParts, span: Span): Animation[] {
  const next = parts.rack?.querySelector(
    `${TEETH}[data-state="current"]`,
  )?.nextElementSibling;
  if (!next?.matches(TEETH)) return [];
  return [
    bar(
      next,
      [
        { transform: "scale(1)" },
        { transform: "scale(.6)", offset: 0.5 },
        { transform: "scale(1)" },
      ],
      span,
      "click",
      { id: "rack" },
    ),
  ];
}

export function mark(parts: MotionParts, span: Span): Animation[] {
  const target = parts.focus;
  if (!target) return [];
  const animation = bar(
    target,
    [{ opacity: 1 }, { opacity: 1 }],
    span,
    "linear",
    { id: "focus", keep: false, fill: "forwards" },
  );
  animation.addEventListener("finish", () => {
    const doc = target.ownerDocument;
    const active = doc.activeElement;
    if (
      active === null ||
      active === doc.body ||
      parts.panelOut?.contains(active) === true
    ) {
      (target as HTMLElement).focus({ preventScroll: true });
    }
  });
  return [animation];
}

export function within(parts: MotionParts): Element {
  return parts.panelIn ?? parts.world;
}

export function sound(owner: Element, name: SoundName, at = 0): void {
  if (at === 0) {
    play(name);
    return;
  }
  const timer = setTimeout(play, at, name);
  timers.set(owner, [...(timers.get(owner) ?? []), timer]);
}

export function viewportOf(el: Element): Viewport {
  const win = el.ownerDocument.defaultView;
  return {
    width: win?.innerWidth ?? 1440,
    height: win?.innerHeight ?? 900,
    keyboard: el.ownerDocument.documentElement.hasAttribute("data-keyboard"),
  };
}

export function framingOf(el: Element, fallback: Framing = "A"): Framing {
  const named = el.ownerDocument.documentElement.dataset.framing;
  return (named as Framing | undefined) ?? fallback;
}
