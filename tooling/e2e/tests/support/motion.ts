import { test as base, expect, type Page } from "@playwright/test";
import { BAR, DUR, EASE } from "@pawl/ui/motion";

export type Ease = keyof typeof EASE | "linear";

export interface Recorded {
  id: string;
  target: string;
  delay: number;
  duration: number;
  iterations: number;
  easing: string;
  fill: string;
  properties: string[];
  easings: string[];
  at: number;
}

export interface Spec {
  span: readonly [delay: number, duration: number];
  ease: Ease;
  must: boolean;
  late?: number;
}

export type Table = Record<string, readonly Spec[]>;

export interface Motion {
  seen: Recorded[];
  mark: () => number;
  after: (from: number, table: Table) => Promise<Recorded[]>;
}

const KEYFRAME_FIELDS = new Set([
  "offset",
  "computedOffset",
  "easing",
  "composite",
]);

const ALLOWED = new Set(["transform", "opacity"]);

export const at = (span: Spec["span"], ease: Ease = "linear"): Spec => ({
  span,
  ease,
  must: false,
});

export const late = (
  span: Spec["span"],
  by: number,
  ease: Ease = "linear",
): Spec => ({ span, ease, must: false, late: by });

export const must = (span: Spec["span"], ease: Ease = "linear"): Spec => ({
  span,
  ease,
  must: true,
});

export function merge(...tables: Table[]): Table {
  const joined: Record<string, Spec[]> = {};
  for (const table of tables) {
    for (const [id, specs] of Object.entries(table)) {
      joined[id] = [...(joined[id] ?? []), ...specs];
    }
  }
  return joined;
}

const runs = (record: Recorded, spec: Spec): boolean =>
  record.delay >= spec.span[0] &&
  record.delay <= spec.span[0] + (spec.late ?? 0) &&
  record.duration === spec.span[1] &&
  sameEase(record.easing, spec.ease);

const { start, turn, laps } = BAR.run;
const RUN = [
  at(start, "in"),
  at([start[1], turn * laps]),
  at([start[1], turn]),
];

const WHEELS = ["wheel", "egg-wheel", "egg-spin", "egg-coast"];
const PAWLS = ["pawl", "pawl-lift", "pawl-drop", "tap", "sign", "egg-pawl"];

function driven(table: Table): Table {
  const more: Record<string, Spec[]> = {};
  const add = (id: string, spec: Spec): void => {
    (more[id] ??= []).push(spec);
  };
  for (const id of WHEELS) {
    for (const { span } of table[id] ?? []) {
      const fall = at([span[0] + span[1], DUR.tick]);
      add(`${id}-ride`, at(span));
      add(`${id}-yield`, at(span));
      add(`${id}-yield`, at([0, span[0] + span[1]]));
      add(`${id}-fall`, fall);
      add(`${id}-fall-yield`, fall);
    }
  }
  for (const id of PAWLS) {
    for (const { span } of table[id] ?? []) add(`${id}-yield`, at(span));
  }
  return more;
}

export function following(bars: Table): Table {
  const table = merge(bars, driven(bars));
  const mirror = (ids: readonly string[]): Spec[] =>
    ids.flatMap((id) => table[id] ?? []);
  const wheel = [
    at(start, "in"),
    ...mirror([
      ...WHEELS,
      ...WHEELS.flatMap((id) => [`${id}-yield`, `${id}-fall-yield`]),
      ...PAWLS.map((id) => `${id}-yield`),
    ]),
  ];
  const pawl = mirror([
    ...PAWLS,
    ...WHEELS.flatMap((id) => [`${id}-ride`, `${id}-fall`]),
  ]);
  return {
    ...table,
    run: RUN,
    train: wheel,
    spring: pawl,
    "detail-wheel": wheel,
    "detail-pawl": pawl,
    "edge-hole": wheel.map((spec) => ({ ...spec, ease: "linear" })),
    "edge-pawl": pawl.map((spec) => ({ ...spec, ease: "linear" })),
    "edge-pawl-edge": pawl.map((spec) => ({ ...spec, ease: "linear" })),
    "edge-spring": pawl.map((spec) => ({ ...spec, ease: "linear" })),
    "edge-spring-edge": pawl.map((spec) => ({ ...spec, ease: "linear" })),
    note: pawl.map((spec) => ({ ...spec, ease: "linear", must: false })),
  };
}

export function missing(seen: readonly Recorded[], table: Table): string[] {
  return Object.entries(table).flatMap(([id, specs]) =>
    specs
      .filter(
        (spec) =>
          spec.must &&
          !seen.some((record) => record.id === id && runs(record, spec)),
      )
      .map((spec) => `${id} ${spec.span[0]}+${spec.span[1]} ${spec.ease}`),
  );
}

const numbers = (text: string): number[] =>
  (text.match(/-?\d*\.?\d+(?:e[+-]?\d+)?/gu) ?? []).map(Number);

export function sameEase(actual: string, ease: Ease): boolean {
  if (ease === "linear") return actual === "linear";
  const want = numbers(EASE[ease]);
  const got = numbers(actual);
  return (
    actual.startsWith("cubic-bezier") &&
    got.length === want.length &&
    got.every((value, index) => Math.abs(value - want[index]!) < 1e-6)
  );
}

export function isToken(actual: string): boolean {
  return (
    actual === "linear" ||
    (Object.keys(EASE) as (keyof typeof EASE)[]).some((name) =>
      sameEase(actual, name),
    )
  );
}

export function describeAll(seen: readonly Recorded[]): string {
  return seen
    .map(
      (each) =>
        `${each.id || "(camera)"} on ${each.target} ${each.delay}+${each.duration} ${each.easing}`,
    )
    .join("\n");
}

export function expectBars(seen: readonly Recorded[], bars: Table): void {
  const table = following(bars);
  for (const record of seen) {
    if (record.id === "") continue;
    const allowed = table[record.id];
    expect(
      allowed,
      `an animation named "${record.id}" on ${record.target} is not one of this action's: ${describeAll(seen)}`,
    ).toBeDefined();
    expect(
      allowed!.some((spec) => runs(record, spec)),
      `${record.id} on ${record.target} runs ${record.delay}+${record.duration} ${record.easing}, wanted ${JSON.stringify(allowed)}`,
    ).toBe(true);
  }
  expect(missing(seen, table), `among: ${describeAll(seen)}`).toEqual([]);
}

export function expectCamera(
  seen: readonly Recorded[],
  want: { duration: number; delay?: number },
): void {
  const moves = seen.filter((record) => record.id === "");
  expect(moves.length, "the camera moved").toBeGreaterThan(0);
  for (const move of moves) {
    expect(move.duration, `camera on ${move.target}`).toBe(want.duration);
    expect(move.delay).toBe(want.delay ?? 0);
    expect(sameEase(move.easing, "draft"), move.easing).toBe(true);
  }
}

export function expectOnlyLawful(seen: readonly Recorded[]): void {
  for (const record of seen) {
    const where = `${record.id || "(camera)"} on ${record.target}`;
    expect(record.iterations, `${where} repeats`).toBe(
      record.id === "run" && record.delay > 0 ? -1 : 1,
    );
    expect(
      record.properties.filter((name) => !ALLOWED.has(name)),
      `${where} moves more than transform and opacity`,
    ).toEqual([]);
    expect(
      record.easings.filter((name) => !isToken(name)),
      `${where} eases by something that is not a token`,
    ).toEqual([]);
    expect(isToken(record.easing), `${where}: ${record.easing}`).toBe(true);
  }
}

export async function watchAnimations(page: Page): Promise<Motion> {
  const seen: Recorded[] = [];
  await page.exposeFunction("noteAnimation", (record: Recorded) => {
    seen.push(record);
  });
  await page.addInitScript(
    ({ fields }: { fields: string[] }) => {
      const skip = new Set(fields);
      const native = Element.prototype.animate;
      const describe = (el: Element): string => {
        if (el.hasAttribute("data-world")) return "world";
        if (el.hasAttribute("data-sheet")) return "sheet";
        if (el.hasAttribute("data-detail")) return "detail";
        return (
          el.getAttribute("data-part") ||
          el.getAttribute("data-view-panel") ||
          el.getAttribute("data-cell") ||
          el.tagName.toLowerCase()
        );
      };
      Element.prototype.animate = function (
        this: Element,
        keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
        options?: number | KeyframeAnimationOptions,
      ) {
        const animation = native.call(this, keyframes, options);
        const target = describe(this);
        queueMicrotask(() => {
          const effect = animation.effect as KeyframeEffect | null;
          if (effect === null) return;
          const timing = effect.getTiming();
          const frames = effect.getKeyframes();
          const properties = new Set<string>();
          const easings: string[] = [];
          for (const frame of frames) {
            for (const key of Object.keys(frame)) {
              if (!skip.has(key)) properties.add(key);
            }
            if (typeof frame.easing === "string") easings.push(frame.easing);
          }
          const note = (
            window as unknown as {
              noteAnimation: (record: unknown) => Promise<void>;
            }
          ).noteAnimation;
          void note({
            id: animation.id,
            target,
            delay: Number(timing.delay),
            duration: Number(timing.duration),
            iterations: Number.isFinite(timing.iterations)
              ? Number(timing.iterations)
              : -1,
            easing: String(timing.easing),
            fill: String(timing.fill),
            properties: [...properties],
            easings: easings.filter((each) => each !== "linear"),
            at: performance.now(),
          });
        });
        return animation;
      };
    },
    { fields: [...KEYFRAME_FIELDS] },
  );
  return {
    seen,
    mark: () => seen.length,
    after: async (from, table) => {
      const wanted = following(table);
      await expect
        .poll(() => missing(seen.slice(from), wanted), {
          timeout: 8_000,
          intervals: [50],
        })
        .toEqual([]);
      return seen.slice(from);
    },
  };
}

export const test = base.extend<{ motion: Motion }>({
  motion: async ({ page }, use) => {
    const motion = await watchAnimations(page);
    await use(motion);
    expectOnlyLawful(motion.seen);
  },
});

export async function still(page: Page): Promise<void> {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (animation) =>
          animation.id === "dial" ||
          animation.effect?.getTiming().iterations === Infinity ||
          animation.playState === "finished" ||
          animation.playState === "idle",
      ),
  );
}

export async function settled(page: Page): Promise<void> {
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => resolve();
        channel.port2.postMessage(0);
      }),
  );
}

export interface Styled {
  name: string;
  target: string;
  delay: number;
  duration: number;
  iterations: number;
  easing: string;
  properties: string[];
}
