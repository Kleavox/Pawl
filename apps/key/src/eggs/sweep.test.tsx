import { act, fireEvent } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { raise } from "../motion/leave";
import { BACKLASH_DEG, DETAIL_D, NOSE_CLEAR, rideAt } from "@pawl/ui";

import { restAngle, TOOTH, type MotionParts } from "../motion/parts";
import { sceneOf } from "../motion/scene";
import {
  FAKED,
  sweep,
  timeline,
  type Step,
  type Timeline,
} from "../motion/sweep-kit";
import { stepFor, type Pose } from "../useCamera";
import { play } from "../sound";
import { aim, at, key, mount, pawl, reset, wheel } from "./test-kit";

vi.mock("../sound", async (actual) => ({
  ...(await actual<typeof import("../sound")>()),
  play: vi.fn(),
}));

const KONAMI = [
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
];

const JUMP = 0.05;

let line: Timeline;

beforeEach(() => {
  vi.useFakeTimers({
    now: new Date(2026, 5, 15, 12, 0, 0),
    toFake: FAKED,
  });
  line = timeline((ms) =>
    act(() => {
      vi.advanceTimersByTime(ms);
    }),
  );
  reset();
  localStorage.clear();
  sessionStorage.clear();
  delete document.documentElement.dataset.framing;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, "animate");
});

const parts = (): MotionParts =>
  sceneOf(document.querySelector("[data-camera]")!, "methods", "methods");

const down = (degrees: number): void =>
  void fireEvent.pointerDown(wheel().querySelector("path")!, {
    button: 0,
    ...at(degrees),
  });

const move = (degrees: number): void =>
  void fireEvent.pointerMove(document, at(degrees));

const up = (): void => void fireEvent.pointerUp(document);

function dragged(from: number, to: number, by: number, every: number): Step[] {
  const steps: Step[] = [[0, () => down(from)]];
  const sign = Math.sign(to - from);
  let when = 0;
  for (
    let angle = from + sign * by;
    sign * (to - angle) >= 0;
    angle += sign * by
  ) {
    when += every;
    const here = angle;
    steps.push([when, () => move(here)]);
  }
  steps.push([when + every, up]);
  return steps;
}

const tapped = (count: number, every: number): Step[] =>
  Array.from({ length: count }, (_, index): Step => [
    index * every,
    () => void fireEvent.click(pawl().querySelector("path")!),
  ]);

const pose = (view: string, angle: number): Pose => ({
  view,
  framing: "A",
  angle,
  section: null,
});

const stepping =
  (from: Pose, to: Pose): Step[1] =>
  () =>
    stepFor(from, to)?.(parts(), (run, ms) => void setTimeout(run, ms));

const PLACED = new Set([
  "the return from the release after a free turn",
  "the return from the release after a free turn forwards",
  "the engage after loading with the pawl up",
  "the passkey engage after loading with the pawl up",
]);

const CASES: readonly [name: string, prepare: () => void, steps: Step[]][] = [
  [
    "the Konami spin",
    () => undefined,
    [[0, () => KONAMI.forEach((name) => key(name))]],
  ],
  ["a slow drag forwards", () => undefined, dragged(-90, -90 + 50, 3, 40)],
  [
    "a quick drag forwards, each snap cut by the next",
    () => undefined,
    dragged(-90, -90 + 75, 5, 12),
  ],
  ["a drag backwards to the knock", () => undefined, dragged(-90, -150, 5, 16)],
  [
    "a drag that turns back mid-tooth",
    () => undefined,
    [
      ...dragged(-90, -70, 4, 20).slice(0, -1),
      [140, () => move(-100)],
      [160, () => move(-120)],
      [180, up],
    ],
  ],
  ["a flick of the pawl", () => undefined, tapped(1, 0)],
  [
    "the sag and the mend",
    () => undefined,
    [...tapped(7, 100), [5200, () => undefined]],
  ],
  [
    "a flick cut by a drag",
    () => undefined,
    [
      ...tapped(1, 0),
      ...dragged(-90, -60, 5, 10).map(([when, act]): Step => [when + 30, act]),
    ],
  ],
  [
    "the return from the release after a free turn",
    () => raise(parts()),
    [
      ...dragged(-90, -128, 2, 10),
      [400, stepping(pose("released", 0), pose("methods", TOOTH))],
    ],
  ],
  [
    "the return from the release after a free turn forwards",
    () => raise(parts()),
    [
      ...dragged(-90, -83, 1, 10),
      [200, stepping(pose("released", 0), pose("methods", TOOTH))],
    ],
  ],
  [
    "the engage after loading with the pawl up",
    () => raise(parts()),
    [
      [
        0,
        stepping(pose("loading", 30), {
          ...pose("engaged", 45),
          passkey: false,
        }),
      ],
    ],
  ],
  [
    "the passkey engage after loading with the pawl up",
    () => raise(parts()),
    [
      [
        0,
        stepping(pose("loading", 30), {
          ...pose("engaged", 45),
          passkey: true,
        }),
      ],
    ],
  ],
  [
    "the return from away",
    () => raise(parts()),
    [[0, stepping(pose("away", 0), pose("methods", 0))]],
  ],
  [
    "the release cut by the return",
    () => undefined,
    [
      [0, stepping(pose("methods", 0), pose("released", 0))],
      [120, stepping(pose("released", 0), pose("methods", TOOTH))],
    ],
  ],
];

describe("every egg and camera step that moves the wheel or the pawl", () => {
  it("lets only a finger on a free wheel, or a step that places it, move the wheel at once", () => {
    expect(
      [...PLACED].every((name) => CASES.some(([one]) => one === name)),
    ).toBe(true);
  });

  it.each(CASES)(
    "%s never puts the pawl into a tooth and never jumps",
    (_name, prepare, steps) => {
      mount();
      aim();
      prepare();
      const worst = sweep(line, { wheel: wheel(), pawl: pawl() }, steps, () =>
        line.idle(),
      );
      expect(worst.overlap, JSON.stringify(worst)).toBeLessThanOrEqual(0.25);
      expect(worst.jumps.lift, JSON.stringify(worst)).toBeLessThanOrEqual(JUMP);
      expect(worst.detail.drift, JSON.stringify(worst)).toBeLessThanOrEqual(
        0.01,
      );
      expect(worst.detail.overlap, JSON.stringify(worst)).toBeLessThanOrEqual(
        0.25 * DETAIL_D.scale,
      );
      expect(worst.detail.lag, JSON.stringify(worst)).toBeLessThanOrEqual(2);
      expect(worst.detail.slide, JSON.stringify(worst)).toBeLessThanOrEqual(
        0.05,
      );
      if (!PLACED.has(_name)) {
        expect(worst.jumps.wheel, JSON.stringify(worst)).toBeLessThanOrEqual(
          JUMP,
        );
      }
      expect(Number.isFinite(restAngle(wheel()))).toBe(true);
    },
  );
});

describe("the clicks of a drag", () => {
  it.each([20, 36, 40, 45, 70])(
    "strike once at every landing when the finger moves 5 degrees every %i ms",
    (every) => {
      mount();
      aim();
      const heard: number[] = [];
      vi.mocked(play).mockImplementation((name) => {
        if (name === "click") heard.push(line.now());
      });
      const lifts: [at: number, lift: number, floor: number][] = [];
      const watch = (now: number, settled: boolean): void => {
        if (!settled) return;
        const turned = line.pose(wheel());
        const seat = TOOTH * Math.floor((turned + BACKLASH_DEG + 1e-3) / TOOTH);
        lifts.push([now, line.pose(pawl()), rideAt(turned - seat)]);
      };
      for (const [when, act] of dragged(-90, -15, 5, every)) {
        line.run(when, watch);
        act();
      }
      for (let guard = 0; !line.idle() && guard < 100; guard += 1) {
        line.run(line.now() + 50, watch);
      }
      line.run(line.now() + 200, watch);
      const landed: number[] = [];
      let up = false;
      for (const [now, lift, floor] of lifts) {
        if (lift >= NOSE_CLEAR - 0.1) up = true;
        if (up && lift < NOSE_CLEAR - 0.5 && lift <= floor + 0.05) {
          landed.push(now);
          up = false;
        }
      }
      expect(landed).toHaveLength(5);
      expect(heard).toEqual(landed);
    },
  );
});
