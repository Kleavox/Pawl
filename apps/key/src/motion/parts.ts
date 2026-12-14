import {
  backlash,
  BACKLASH_DEG,
  commitIfRendered,
  dropAt,
  engaged,
  NOSE_CLEAR,
  rideAt,
  type Slide,
  slideMoves,
  slideTransform,
  yieldAt,
  type Framing,
  type Plate,
  type Viewport,
} from "@pawl/ui";
import { BAR, DUR, EASE } from "@pawl/ui/motion";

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
  rod?: Element | null;
}

export type Ease = keyof typeof EASE | "linear";
export type Span = readonly [start: number, dur: number];
type Slot = "hub" | "panelOut" | "panelIn";

export const TOOTH = 15;
export const DIGIT = 2.5;
const CLEAR_MARGIN = 1;
export const CLEAR = NOSE_CLEAR + CLEAR_MARGIN;

const EDGE = 1e-3;
const SAMPLE = 1;
const LIFT_TOLERANCE = 0.04;
const YIELD_TOLERANCE = 0.01;
const SLIDE_TOLERANCE = 0.01;
const OVERTRAVEL = 1 / 3;
const FALL_RATE = NOSE_CLEAR / (DUR.tick * (1 - OVERTRAVEL));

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
  composite?: CompositeOperation;
  driven?: boolean;
  strike?: SoundName;
}

const QUIET = /^(?:egg-|dial$|run$)/u;

const live = new WeakMap<Element, Held[]>();
const timers = new WeakMap<Element, ReturnType<typeof setTimeout>[]>();
const lastEpoch = new WeakMap<Element, number>();
let epoch = 0;
const settling = new Map<Animation, number>();
let taskStamp: number | null = null;

export function taskNow(): number {
  const now = performance.now();
  if (taskStamp === null || now < taskStamp) {
    taskStamp = now;
    setTimeout(() => {
      taskStamp = null;
    });
  }
  return taskStamp;
}

export function stepping(): boolean {
  return settledIn() > 0;
}

export function settledIn(): number {
  const now = performance.now();
  let left = 0;
  for (const [animation, end] of settling) {
    if (end <= now || /^(?:idle|finished)$/u.test(animation.playState)) {
      settling.delete(animation);
    } else left = Math.max(left, end - now);
  }
  return left;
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
  slide: Slide | null;
}

export function slideOf(el: Element): Slide | null {
  if (!el.hasAttribute("data-slide")) return null;
  const edge = el.getAttribute("data-edge");
  return {
    ratio: Number(el.getAttribute("data-ratio") ?? 1),
    phase: Number(el.getAttribute("data-phase") ?? 0),
    plate: el.getAttribute("data-plate") as Plate | null,
    edge: edge === "top" || edge === "bottom" ? edge : null,
  };
}

function followersOf(el: Element): Follower[] {
  const part = el.getAttribute("data-part");
  if (part !== "wheel" && part !== "pawl") return [];
  const id = part === "wheel" ? "train" : "spring";
  const scope = el.closest("[data-world]") ?? el.ownerDocument;
  return Array.from(
    scope.querySelectorAll(`[data-follows="${part}"]`),
    (follower) => ({
      el: follower,
      ratio: Number(follower.getAttribute("data-ratio") ?? 1),
      id: follower.getAttribute("data-part") ?? id,
      slide: slideOf(follower),
    }),
  );
}

function signsOf(el: Element): Element[] {
  if (el.getAttribute("data-part") !== "pawl") return [];
  const scope = el.closest("[data-world]") ?? el.ownerDocument;
  return Array.from(scope.querySelectorAll("[data-shows]"));
}

const shows = (sign: Element, lift: number): number =>
  sign.getAttribute("data-shows") === (engaged(lift) ? "engaged" : "clear")
    ? 1
    : 0;

const turnOf = (key: Keyframe): number | undefined =>
  typeof key.transform === "string" ? degreesOf(key.transform) : undefined;

const turns = (keys: Keyframe[]): boolean =>
  keys.some((key) => turnOf(key) !== undefined);

const posed = ({ ratio, slide }: Follower, degrees: number): string =>
  slide === null ? spin(ratio * degrees) : slideTransform(slide, degrees);

type Track = readonly (readonly [
  offset: number,
  turn: number,
  under?: number,
])[];

function trackOf(
  keys: Keyframe[],
  span: Span,
  ease: Ease,
  under: ((x: number) => number) | undefined,
): Track {
  const turn = angleAlong(keys, ease);
  return sampled(span, (x) => x).map(([x]) =>
    under === undefined ? [x, turn(x)] : [x, turn(x), under(x)],
  );
}

function slid(slide: Slide, track: Track): Keyframe[] {
  const moves = track.map(([, turn, under]) => {
    const to = slideMoves(slide, (under ?? 0) + turn);
    if (under === undefined) return to;
    const from = slideMoves(slide, under);
    return to.map((value, at) => value - from[at]!);
  });
  const kept = new Set<number>();
  for (let channel = 0; channel < moves[0]!.length; channel += 1) {
    const points: Sample[] = moves.map((values, at) => [at, values[channel]!]);
    for (const [at] of simplify(points, SLIDE_TOLERANCE)) kept.add(at);
  }
  return [...kept]
    .sort((a, b) => a - b)
    .map((at) => {
      const [offset, turn, under] = track[at]!;
      return { transform: slideTransform(slide, turn, under), offset };
    });
}

function mirrored(
  keys: Keyframe[],
  follower: Follower,
  ease: Ease,
  track: Track,
): [Keyframe[], Ease] {
  if (follower.slide !== null && keys.length > 1) {
    return [slid(follower.slide, track), "linear"];
  }
  return [
    keys.map((key) => {
      const degrees = turnOf(key);
      return {
        ...(degrees === undefined
          ? {}
          : { transform: posed(follower, degrees) }),
        ...(key.offset === undefined ? {} : { offset: key.offset }),
        ...(key.easing === undefined ? {} : { easing: key.easing }),
      };
    }),
    ease,
  ];
}

function follow(el: Element, degrees: number): void {
  for (const follower of followersOf(el)) {
    styleOf(follower.el).transform = posed(follower, degrees);
  }
  for (const sign of signsOf(el)) {
    styleOf(sign).opacity = String(shows(sign, degrees));
  }
}

function launch(
  el: Element,
  keys: Keyframe[],
  [start, dur]: Span,
  ease: Ease,
  id: string,
  { keep = true, hold = false, fill, composite }: BarOptions,
): Animation {
  const filled = fill ?? (lastEpoch.get(el) === epoch ? "forwards" : "both");
  const animation = el.animate(keys, {
    delay: start,
    duration: dur,
    easing: ease === "linear" ? ease : EASE[ease],
    fill: filled,
    iterations: 1,
    ...(composite === undefined ? {} : { composite }),
  });
  lastEpoch.set(el, epoch);
  animation.id = id;
  launched?.push([el, animation]);
  shapes.set(animation, {
    begin: taskNow() + start,
    dur,
    before: filled === "both" || filled === "backwards",
    add: composite === "add",
    at: angleAlong(keys, ease),
  });
  if (composite === "add" && yielded) yielding.add(animation);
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
  const ends = performance.now() + span[0] + span[1];
  const part = el.getAttribute("data-part");
  const deliberate =
    part === "pawl" &&
    options.driven !== true &&
    options.composite !== "add" &&
    turns(keys);
  const floor = deliberate ? floored(el, keys, span, ease) : null;
  if (floor !== null) [keys, ease] = [floor, "linear"];
  const followers = turns(keys) ? followersOf(el) : [];
  const slides = followers.some((follower) => follower.slide !== null);
  const under =
    slides && options.composite === "add" ? poseAlong(el, span) : undefined;
  const animation = launch(el, keys, span, ease, id, options);
  if (!QUIET.test(id)) settling.set(animation, ends);
  const track = slides ? trackOf(keys, span, ease, under) : [];
  for (const follower of followers) {
    const [mirror, eased] = mirrored(keys, follower, ease, track);
    launch(follower.el, mirror, span, eased, follower.id, options);
  }
  if (options.composite !== "add" && turns(keys)) {
    const lift = angleAlong(keys, ease);
    for (const sign of signsOf(el)) {
      const points = simplify(
        sampled(span, (x) => shows(sign, lift(x))),
        EDGE,
      );
      launch(
        sign,
        points.map(([offset, opacity]) => ({ opacity, offset })),
        span,
        "linear",
        "note",
        options,
      );
    }
  }
  if (options.driven !== true && turns(keys) && part === "wheel") {
    ride(el, keys, span, ease, id, options.strike);
  }
  if (deliberate) {
    const mine: Launched[] = [];
    const outer = launched;
    launched = mine;
    try {
      give(el, keys, span, ease, id);
    } finally {
      launched = outer;
    }
    outer?.push(...mine);
    owned.set(animation, mine);
  }
  if (
    options.driven !== true &&
    turns(keys) &&
    /^(?:wheel|pawl)$/u.test(part ?? "")
  ) {
    wake(el);
  }
  return animation;
}

const yielding = new WeakSet<Animation>();
const shapes = new WeakMap<Animation, Shape>();
const recent = new Set<Animation>();
const cutAdded = new WeakMap<Element, number>();
const strikes = new WeakMap<Element, Strike[]>();

interface Strike {
  timer: ReturnType<typeof setTimeout>;
  at: number;
  name: SoundName;
}

interface Shape {
  begin: number;
  dur: number;
  before: boolean;
  add: boolean;
  at: (x: number) => number;
}

type Launched = readonly [el: Element, animation: Animation];

let launched: Launched[] | null = null;
let yielded = false;

interface Rode {
  end: number;
  seat: number;
  hang: boolean;
  lift: number;
  fall: Launched[];
  strike: Strike[];
}

const rode = new WeakMap<Element, Rode>();
const owned = new WeakMap<Animation, Launched[]>();

function unlaunch(list: readonly Launched[]): void {
  for (const [el, animation] of list) {
    animation.cancel();
    live.set(
      el,
      (live.get(el) ?? []).filter((held) => held.animation !== animation),
    );
  }
}

function addedNow(el: Element): number {
  const now = performance.now();
  let sum = 0;
  for (const { animation } of live.get(el) ?? []) {
    const known = shapes.get(animation);
    if (known === undefined) continue;
    const started = now >= known.begin;
    if (!known.add) {
      if (started || known.before) sum = 0;
      continue;
    }
    if (!started) continue;
    sum += known.at(
      known.dur <= 0 ? 1 : Math.min(1, (now - known.begin) / known.dur),
    );
  }
  return sum;
}

function poseAlong(el: Element, [start, dur]: Span): (x: number) => number {
  const begin = taskNow() + start;
  const stack = (live.get(el) ?? []).flatMap(
    ({ animation }) => shapes.get(animation) ?? [],
  );
  const rest = degreesOf(styleOf(el).transform) ?? 0;
  return (x) => {
    const now = begin + x * dur;
    let angle = rest;
    for (const shape of stack) {
      if (now < shape.begin && !shape.before) continue;
      const progress =
        shape.dur <= 0
          ? 1
          : Math.min(1, Math.max(0, (now - shape.begin) / shape.dur));
      angle = shape.add ? angle + shape.at(progress) : shape.at(progress);
    }
    return angle;
  };
}

const addedAtCut = (el: Element): number => cutAdded.get(el) ?? addedNow(el);

function quiet(pawl: Element, list = strikes.get(pawl) ?? []): SoundName[] {
  const now = performance.now();
  const pending = list.filter((one) => one.at > now);
  for (const one of pending) clearTimeout(one.timer);
  const gone = new Set(list);
  strikes.set(
    pawl,
    (strikes.get(pawl) ?? []).filter((one) => !gone.has(one) && one.at > now),
  );
  return pending.map((one) => one.name);
}

export function strikesOf(pawl: Element): number[] {
  const now = performance.now();
  return (strikes.get(pawl) ?? [])
    .filter((one) => one.at > now)
    .map((one) => one.at - now)
    .sort((a, b) => a - b);
}

function strikeAt(
  pawl: Element,
  name: SoundName | undefined,
  delay: number,
): Strike[] {
  if (name === undefined) return [];
  const timer = setTimeout(play, delay, name);
  const one = { timer, at: performance.now() + delay, name };
  strikes.set(pawl, [...(strikes.get(pawl) ?? []), one]);
  timers.set(pawl, [...(timers.get(pawl) ?? []), timer]);
  return [one];
}

const curves = new Map<string, (x: number) => number>();

function curveOf(css: string | undefined): (x: number) => number {
  const numbers = (css?.match(/-?\d*\.?\d+/gu) ?? []).map(Number);
  if (css === undefined || numbers.length !== 4) return (x) => x;
  const known = curves.get(css);
  if (known !== undefined) return known;
  const [x1, y1, x2, y2] = numbers as [number, number, number, number];
  const along = (a: number, b: number, s: number): number =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  const curve = (x: number): number => {
    if (x <= 0 || x >= 1) return x;
    let [low, high] = [0, 1];
    for (let step = 0; step < 24; step += 1) {
      const s = (low + high) / 2;
      if (along(x1, x2, s) < x) low = s;
      else high = s;
    }
    return along(y1, y2, (low + high) / 2);
  };
  curves.set(css, curve);
  return curve;
}

function angleAlong(keys: Keyframe[], ease: Ease): (x: number) => number {
  const angles = keys.map((key) => turnOf(key) ?? 0);
  const offsets = keys.map((key, at) =>
    typeof key.offset === "number"
      ? key.offset
      : at / Math.max(1, keys.length - 1),
  );
  const overall = curveOf(ease === "linear" ? undefined : EASE[ease]);
  return (x) => {
    if (keys.length < 2) return angles[0] ?? 0;
    const p = overall(x);
    let at = 0;
    while (at < keys.length - 2 && p > offsets[at + 1]!) at += 1;
    const width = offsets[at + 1]! - offsets[at]!;
    const local = width === 0 ? 1 : (p - offsets[at]!) / width;
    const eased =
      local >= 0 && local <= 1 ? curveOf(keys[at]!.easing)(local) : local;
    return angles[at]! + (angles[at + 1]! - angles[at]!) * eased;
  };
}

type Sample = readonly [offset: number, value: number];

function simplify(points: readonly Sample[], tolerance: number): Sample[] {
  const keep = new Set([0, points.length - 1]);
  const split = (from: number, to: number): void => {
    const [x0, y0] = points[from]!;
    const [x1, y1] = points[to]!;
    let worst = 0;
    let at = -1;
    for (let k = from + 1; k < to; k += 1) {
      const [x, y] = points[k]!;
      const line = x1 === x0 ? y0 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
      if (Math.abs(y - line) > worst) [worst, at] = [Math.abs(y - line), k];
    }
    if (worst <= tolerance) return;
    keep.add(at);
    split(from, at);
    split(at, to);
  };
  split(0, points.length - 1);
  return [...keep].sort((a, b) => a - b).map((k) => points[k]!);
}

function sampled(span: Span, value: (x: number) => number): Sample[] {
  const count = Math.max(2, Math.ceil(span[1] / SAMPLE));
  return Array.from({ length: count + 1 }, (_, k) => [
    k / count,
    value(k / count),
  ]);
}

const keyed = (points: readonly Sample[]): Keyframe[] =>
  points.map(([offset, degrees]) => ({ transform: spin(degrees), offset }));

const RATE = 360 / BAR.run.turn;
const LAPS = 360 * BAR.run.laps;
const FACET = 2;
const NEAR = 1e-3;

interface Run {
  main: Animation;
  from: number;
  lead: number;
}

const runs = new WeakMap<Element, Run>();
const gripped = new WeakSet<Element>();
const waking = new WeakMap<Element, ReturnType<typeof setTimeout>>();

function runningAt(wheel: Element): number | null {
  const run = runs.get(wheel);
  if (run === undefined) return null;
  const gone = Number(run.main.currentTime ?? 0) - run.lead;
  return gone > 0 ? (run.from - gone * RATE) % LAPS : null;
}

function endless(
  el: Element,
  keys: Keyframe[],
  delay: number,
  duration: number,
): Animation {
  const animation = el.animate(keys, {
    delay,
    duration,
    iterations: Number.POSITIVE_INFINITY,
  });
  animation.id = "run";
  live.set(el, [...(live.get(el) ?? []), { animation, keep: false }]);
  return animation;
}

function run(wheel: Element): void {
  const { start, turn, laps } = BAR.run;
  const lead = start[0] + start[1];
  const swift = (1 - curveOf(EASE.in)(1 - NEAR)) / NEAR;
  const turner = rotor(wheel);
  turner.by((-RATE * start[1]) / swift, start, "in", "run");
  const from = turner.rest;
  const around = (ratio: number): Keyframe[] => [
    { transform: spin(ratio * from) },
    { transform: spin(ratio * (from - LAPS)) },
  ];
  for (const { el, ratio, slide } of followersOf(wheel)) {
    if (slide === null) endless(el, around(ratio), lead, turn * laps);
    else {
      endless(
        el,
        Array.from({ length: 360 / FACET + 1 }, (_, at) => ({
          transform: slideTransform(slide, from - at * FACET),
        })),
        lead,
        turn,
      );
    }
  }
  const main = endless(wheel, around(1), lead, turn * laps);
  runs.set(wheel, { main, from, lead });
}

function leftOn(el: Element): number {
  const now = performance.now();
  let left = 0;
  for (const { animation } of live.get(el) ?? []) {
    const known = shapes.get(animation);
    if (known !== undefined)
      left = Math.max(left, known.begin + known.dur - now);
  }
  return left;
}

function wake(part: Element): void {
  const wheel = partOf(part, "wheel");
  const pawl = partOf(part, "pawl");
  if (wheel === null || pawl === null) return;
  const wait = (): number => Math.max(leftOn(wheel), leftOn(pawl));
  clearTimeout(waking.get(wheel));
  waking.set(
    wheel,
    setTimeout(() => {
      if (!wheel.isConnected || runs.has(wheel) || gripped.has(wheel)) return;
      if (engaged(restAngle(pawl))) return;
      if (wait() > 0) wake(wheel);
      else run(wheel);
    }, Math.ceil(wait())),
  );
}

export function grip(wheel: Element): () => void {
  gripped.add(wheel);
  return () => {
    gripped.delete(wheel);
    wake(wheel);
  };
}

function partOf(el: Element, name: "wheel" | "pawl"): Element | null {
  const scope = el.closest("[data-world]") ?? el.ownerDocument;
  return scope.querySelector(`[data-part="${name}"]`);
}

const seatOf = (wheel: number): number =>
  TOOTH * Math.floor((wheel + BACKLASH_DEG + EDGE) / TOOTH);

const clear = (lift: number): boolean =>
  lift >= NOSE_CLEAR - LIFT_TOLERANCE - EDGE;

const floorAt = (wheel: number): number => rideAt(wheel - seatOf(wheel));

function floored(
  pawl: Element,
  keys: Keyframe[],
  span: Span,
  ease: Ease,
): Keyframe[] | null {
  const wheel = partOf(pawl, "wheel");
  if (wheel === null) return null;
  const floor = floorAt(restAngle(wheel));
  if (floor < EDGE) return null;
  const lift = angleAlong(keys, ease);
  const points = sampled(span, lift);
  if (points.every(([, value]) => value >= floor - EDGE)) return null;
  return keyed(
    simplify(
      points.map(([x, value]) => [x, Math.max(floor, value)]),
      LIFT_TOLERANCE,
    ),
  );
}

interface Riding {
  seat: number;
  hang: boolean;
}

function liftOn(state: Riding, wheel: number): number {
  for (;;) {
    const at = wheel - state.seat;
    if (state.hang) {
      if (at < 0) {
        state.seat -= TOOTH;
        state.hang = false;
      } else if (at < dropAt()) {
        return NOSE_CLEAR;
      } else {
        state.hang = false;
      }
    } else if (at >= TOOTH) {
      state.seat += TOOTH;
      state.hang = true;
    } else if (at < -TOOTH) {
      state.seat -= TOOTH;
    } else {
      return rideAt(at);
    }
  }
}

const poseOf = (el: Element): number | undefined =>
  degreesOf(styleOf(el).transform);

function ride(
  wheel: Element,
  keys: Keyframe[],
  span: Span,
  ease: Ease,
  id: string,
  strike: SoundName | undefined,
): void {
  const pawl = partOf(wheel, "pawl");
  if (pawl === null || !engaged(restAngle(pawl))) return;
  const last = rode.get(pawl);
  const chained = last !== undefined && span[0] >= last.end - EDGE;
  let owed: SoundName | undefined;
  if (chained) {
    unlaunch(last.fall);
    quiet(pawl, last.strike);
  } else {
    still(pawl);
    owed = quiet(pawl)[0];
  }
  const from = chained
    ? last.lift
    : (poseOf(pawl) ?? restAngle(pawl)) + addedAtCut(pawl);
  const held = chained ? 0 : addedAtCut(wheel);
  const settle = (t: number): number => held * Math.max(0, 1 - t / DUR.tick);
  const angle = angleAlong(keys, ease);
  const start = angle(0) + held;
  const state: Riding = chained
    ? { seat: last.seat, hang: last.hang }
    : {
        seat: seatOf(start),
        hang:
          clear(from) &&
          from <= NOSE_CLEAR + LIFT_TOLERANCE + EDGE &&
          start - seatOf(start) < dropAt(),
      };
  const wheelAt = (t: number): number =>
    angle(span[1] <= 0 ? 1 : Math.min(1, t / span[1]));
  const lifts: [t: number, lift: number, turn: number][] = [];
  const landings: [t: number, name: SoundName | undefined][] = [];
  const longest = span[1] + Math.max(from, NOSE_CLEAR) / FALL_RATE + SAMPLE;
  let lift = from;
  let dropping = false;
  for (let t = 0; ; t += SAMPLE) {
    const hung = state.hang;
    const seat = state.seat;
    const settling = settle(t);
    const floor = liftOn(state, wheelAt(t) + settling);
    if (hung && !state.hang && state.seat === seat) dropping = true;
    lift = Math.max(floor, t === 0 ? from : lift - FALL_RATE * SAMPLE);
    const resting = lift <= floor + EDGE;
    if (t === 0) {
      dropping = owed !== undefined && !state.hang && !resting;
      if (!dropping) owed = undefined;
    }
    if (dropping && resting) {
      landings.push([t, owed ?? strike]);
      dropping = false;
      owed = undefined;
    }
    const ahead = wheelAt(t) - state.seat;
    const need =
      state.hang || clear(lift)
        ? NaN
        : Math.max(0, yieldAt(lift) - Math.max(0, ahead));
    const turn = Number.isNaN(need)
      ? settling > 0
        ? settling
        : NaN
      : Math.max(need, settling);
    lifts.push([t, lift, turn]);
    if ((t >= span[1] && resting) || t >= longest) break;
  }
  const length = Math.max(SAMPLE, lifts.at(-1)![0]);
  const end = lifts.at(-1)![1];
  const record: Rode = {
    end: span[0] + length,
    seat: state.seat,
    hang: state.hang,
    lift: end,
    fall: [],
    strike: [],
  };
  rode.set(pawl, record);
  queueMicrotask(() => {
    if (rode.get(pawl) === record) rode.delete(pawl);
  });
  pawl.setAttribute("data-angle", String(end));
  const reach: Span = [span[0], length];
  if (lifts.some(([, lift]) => Math.abs(lift - from) >= EDGE)) {
    bar(
      pawl,
      keyed(
        simplify(
          lifts.map(([t, lift]) => [t / length, lift]),
          LIFT_TOLERANCE,
        ),
      ),
      reach,
      "linear",
      { id: `${id}-ride`, driven: true },
    );
  }
  const lead = chained ? 0 : span[0];
  const turned: Sample[] = lifts.map(([t, , turn]) => [
    (lead + t) / (lead + length),
    turn,
  ]);
  yieldTo(
    wheel,
    lead > 0 ? [[0, held], ...turned] : turned,
    [span[0] - lead, lead + length],
    `${id}-yield`,
    held,
  );
  for (const [t, name] of landings) {
    record.strike.push(...strikeAt(pawl, name, span[0] + t));
  }
  if (!state.hang) return;
  const landed = angle(1);
  const rest = rideAt(landed - state.seat);
  const drop: Keyframe[] = [
    { transform: spin(NOSE_CLEAR) },
    { transform: spin(NOSE_CLEAR), offset: OVERTRAVEL },
    { transform: spin(rest) },
  ];
  const after: Span = [span[0] + length, DUR.tick];
  launched = record.fall;
  try {
    bar(pawl, drop, after, "linear", { id: `${id}-fall`, driven: true });
    give(pawl, drop, after, "linear", `${id}-fall`, landed);
  } finally {
    launched = null;
  }
  record.strike.push(...strikeAt(pawl, owed ?? strike, after[0] + after[1]));
  pawl.setAttribute("data-angle", String(rest));
}

function give(
  pawl: Element,
  keys: Keyframe[],
  span: Span,
  ease: Ease,
  id: string,
  standing?: number,
): void {
  const wheel = partOf(pawl, "wheel");
  if (wheel === null) return;
  const at = standing ?? restAngle(wheel);
  const ahead = at - seatOf(at);
  const lift = angleAlong(keys, ease);
  const held = span[0] <= EDGE ? addedAtCut(wheel) : 0;
  yieldTo(
    wheel,
    sampled(span, (x) => {
      const raised = lift(x);
      const settling = held * Math.max(0, 1 - (x * span[1]) / DUR.tick);
      return clear(raised)
        ? settling > 0
          ? settling
          : NaN
        : Math.max(settling, yieldAt(raised) - Math.max(0, ahead));
    }),
    span,
    `${id}-yield`,
    held,
  );
}

function yieldTo(
  wheel: Element,
  samples: readonly Sample[],
  span: Span,
  id: string,
  start: number,
): void {
  const points = bridged(samples, start);
  unlaunch(
    [wheel, ...followersOf(wheel).map((one) => one.el)].flatMap((el) =>
      (live.get(el) ?? [])
        .filter(
          ({ animation }) => yielding.has(animation) && !recent.has(animation),
        )
        .map(({ animation }): Launched => [el, animation]),
    ),
  );
  if (points.every(([, turn]) => turn < EDGE)) return;
  const kept = simplify(points, YIELD_TOLERANCE);
  const mine: Launched[] = [];
  const outer = launched;
  launched = mine;
  yielded = true;
  try {
    bar(wheel, keyed(kept), span, "linear", {
      id,
      composite: "add",
      keep: false,
      hold: true,
      driven: true,
    });
  } finally {
    launched = outer;
    yielded = false;
  }
  outer?.push(...mine);
  for (const [, animation] of mine) recent.add(animation);
  queueMicrotask(() => {
    for (const [, animation] of mine) recent.delete(animation);
  });
}

function bridged(points: readonly Sample[], start: number): Sample[] {
  const known = (at: number): boolean => !Number.isNaN(points[at]![1]);
  return points.map(([x, value], at) => {
    if (known(at)) return [x, value];
    let left = at;
    while (left >= 0 && !known(left)) left -= 1;
    let right = at;
    while (right < points.length && !known(right)) right += 1;
    const [x0, y0] = left < 0 ? [0, start] : points[left]!;
    const [x1, y1] = right >= points.length ? [1, 0] : points[right]!;
    return [x, x1 === x0 ? y0 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0)];
  });
}

export function calm(el: Element | null | undefined): boolean {
  if (!el) return false;
  for (const timer of timers.get(el) ?? []) clearTimeout(timer);
  timers.delete(el);
  return still(el);
}

function remember(el: Element): void {
  const added = addedNow(el);
  if (Math.abs(added) < EDGE || cutAdded.has(el)) return;
  cutAdded.set(el, added);
  queueMicrotask(() => cutAdded.delete(el));
}

function still(el: Element): boolean {
  for (const follower of followersOf(el)) calm(follower.el);
  for (const sign of signsOf(el)) calm(sign);
  const held = live.get(el);
  if (!held?.length) return false;
  remember(el);
  const ran = runningAt(el);
  const orphans = held.flatMap(({ animation }) => owned.get(animation) ?? []);
  const wheel = orphans.length > 0 ? partOf(el, "wheel") : null;
  if (wheel !== null) remember(wheel);
  unlaunch(orphans);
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
  if (runs.delete(el) && ran !== null) {
    el.setAttribute("data-angle", String(ran));
    styleOf(el).transform = spin(ran);
    follow(el, ran);
  }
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
  taskStamp = null;
  if (!parts) return;
  for (const slot of SLOTS) {
    if (animates.includes(slot)) calm(parts[slot]);
    else land(parts[slot]);
  }
}

export function restAngle(el: Element): number {
  const running = runningAt(el);
  if (running !== null) return running;
  const stored = el.getAttribute("data-angle");
  if (stored !== null) return Number(stored);
  return degreesOf(styleOf(el).transform) ?? 0;
}

export function setAngle(el: Element, degrees: number): void {
  calm(el);
  el.setAttribute("data-angle", String(degrees));
  styleOf(el).transform = spin(degrees);
  follow(el, degrees);
  wake(el);
  if (el.getAttribute("data-part") !== "wheel") return;
  const pawl = partOf(el, "pawl");
  if (pawl !== null && !live.get(pawl)?.length && engaged(restAngle(pawl))) {
    setAngle(pawl, rideAt(degrees - seatOf(degrees)));
  }
}

const spin = (degrees: number): string => `rotate(${degrees}deg)`;

export function swing(
  el: Element,
  to: number,
  span: Span,
  ease: Ease,
  id: string,
): Animation {
  const animation = bar(
    el,
    [{ transform: spin(restAngle(el)) }, { transform: spin(to) }],
    span,
    ease,
    { id },
  );
  el.setAttribute("data-angle", String(to));
  return animation;
}

function freed(wheel: Element): boolean {
  if (wheel.getAttribute("data-part") !== "wheel") return false;
  const pawl = partOf(wheel, "pawl");
  return pawl !== null && !engaged(restAngle(pawl));
}

function rising(wheel: Element): boolean {
  const pawl = partOf(wheel, "pawl");
  return (
    pawl !== null &&
    freed(wheel) &&
    Boolean(live.get(pawl)?.length) &&
    !clear(poseAlong(pawl, [0, 0])(0))
  );
}

export function freely<T>(wheel: Element, turn: (lead: number) => T): T {
  const pawl = rising(wheel) ? partOf(wheel, "pawl") : null;
  const turned = turn(pawl === null ? 0 : DUR.tick);
  if (pawl !== null) rotor(pawl).by(0, [0, DUR.pawl], "out", "pawl");
  return turned;
}

export function room(parts: Pick<MotionParts, "wheel" | "pawl">): number {
  const wheel = restAngle(parts.wheel);
  const lift = restAngle(parts.pawl);
  const riding = Math.abs(lift - rideAt(wheel - seatOf(wheel))) < EDGE;
  return backlash(wheel, riding ? 0 : lift);
}

export function rotor(el: Element) {
  if (!el.hasAttribute("data-angle"))
    el.setAttribute("data-angle", String(restAngle(el)));
  const cut = calm(el);
  let rest = restAngle(el);
  const pose = cut ? degreesOf(styleOf(el).transform) : undefined;
  let at =
    pose === undefined ? rest : pose + 360 * Math.round((rest - pose) / 360);
  if (cut && freed(el) && !rising(el)) {
    at += cutAdded.get(el) ?? 0;
    cutAdded.set(el, 0);
  }
  if (cut) follow(el, at);
  return {
    get at(): number {
      return at;
    },
    get rest(): number {
      return rest;
    },
    by(
      delta: number,
      span: Span,
      ease: Ease = "linear",
      id = "",
      strike?: SoundName,
    ): Animation {
      const next = rest + delta;
      const animation = bar(
        el,
        [{ transform: spin(at) }, { transform: spin(next) }],
        span,
        ease,
        strike === undefined ? { id } : { id, strike },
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
          { transform: spin(at) },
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
  };
}

export function framingOf(el: Element, fallback: Framing = "A"): Framing {
  const named = el.ownerDocument.documentElement.dataset.framing;
  return (named as Framing | undefined) ?? fallback;
}
