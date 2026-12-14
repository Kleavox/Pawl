import {
  BACKLASH_DEG,
  DETAIL_D,
  engaged,
  NOSE_CLEAR,
  rideAt,
  slideMoves,
} from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  backspace,
  consent,
  digit,
  engage,
  leave,
  loose,
  lower,
  passkeyCancel,
  passkeyWait,
  pasteWind,
  pullBack,
  pushIn,
  raise,
  release,
  setAngle,
  sign,
  slip,
  strikeFold,
  tab,
  tooth,
  wind,
  type MotionParts,
} from "./index";
import {
  bar,
  CLEAR,
  DIGIT,
  grip,
  restAngle,
  rotor,
  slideOf,
  TOOTH,
} from "./parts";
import { play } from "../sound";
import {
  FAKED,
  overlap,
  sweep,
  timeline,
  type Timeline,
  viewX,
} from "./sweep-kit";

vi.mock("../sound", () => ({ play: vi.fn() }));

let line: Timeline;

beforeEach(() => {
  vi.useFakeTimers({ toFake: FAKED });
  line = timeline((ms) => vi.advanceTimersByTime(ms));
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(Element.prototype, "animate");
  document.body.innerHTML = "";
});

function scene(): MotionParts {
  document.body.innerHTML = `
    <div data-world>
      <svg>
        <g data-part="wheel" style="transform: rotate(0deg)"></g>
        <g data-part="pawl" style="transform: rotate(0deg)"></g>
        <g data-part="detail-d">
          <g data-part="detail-wheel" data-follows="wheel" data-ratio="1" style="transform: rotate(0deg)"></g>
          <g data-part="detail-pawl" data-follows="pawl" data-ratio="1" style="transform: rotate(0deg)"></g>
          <text data-shows="engaged" style="opacity: 1"></text>
          <text data-shows="clear" style="opacity: 0"></text>
        </g>
        ${viewX()}
      </svg>
      <div data-part="hub"></div>
      <div data-name="out"></div>
      <div data-name="in"><input data-part="cell"></div>
      <div data-row></div>
    </div>`;
  const find = (selector: string): HTMLElement =>
    document.querySelector<HTMLElement>(selector)!;
  return {
    world: find("[data-world]"),
    wheel: find('[data-part="wheel"]'),
    pawl: find('[data-part="pawl"]'),
    hub: find('[data-part="hub"]'),
    panelOut: find('[data-name="out"]'),
    panelIn: find('[data-name="in"]'),
  };
}

type Act = (parts: MotionParts) => unknown;

const JUMP = 0.05;

let hashing: { stop: () => number } | undefined;

function swept(
  wheel: number,
  pawl: number,
  ...steps: (readonly [at: number, act: Act])[]
): ReturnType<typeof sweep> {
  const parts = scene();
  setAngle(parts.pawl, pawl);
  setAngle(parts.wheel, wheel);
  return sweep(
    line,
    parts,
    steps.map(([at, act]) => [at, () => void act(parts)] as const),
    () => line.idle() && vi.getTimerCount() === 0,
  );
}

const row = (): HTMLElement =>
  document.querySelector<HTMLElement>("[data-row]")!;

const now = (act: Act): (readonly [number, Act])[] => [[0, act]];

const CASES: readonly [
  name: string,
  wheel: number,
  pawl: number,
  steps: (readonly [number, Act])[],
][] = [
  ["a slip at a seat", 0, 0, now((parts) => slip(parts, []))],
  ["a slip a tooth on", TOOTH, 0, now((parts) => slip(parts, []))],
  ["a tooth on", 0, 0, now((parts) => tooth(parts, { from: 0, to: 1 }))],
  ["two teeth on", 0, 0, now((parts) => tooth(parts, { from: 0, to: 2 }))],
  ["a tooth back", TOOTH, 0, now((parts) => tooth(parts, { from: 1, to: 0 }))],
  [
    "two teeth back",
    2 * TOOTH,
    0,
    now((parts) => tooth(parts, { from: 2, to: 0 })),
  ],
  ["a push in", 0, 0, now(pushIn)],
  ["a consent", 0, 0, now(consent)],
  ["a pull back", TOOTH, 0, now((parts) => pullBack(parts))],
  [
    "a pull back to an angle",
    2 * TOOTH,
    0,
    now((parts) => pullBack(parts, { to: 0 })),
  ],
  ["a tab on", 0, 0, now((parts) => tab(parts, { from: 0, to: 2 }))],
  ["a tab back", 2 * TOOTH, 0, now((parts) => tab(parts, { from: 2, to: 0 }))],
  [
    "a tab back by one",
    TOOTH,
    0,
    now((parts) => tab(parts, { from: 1, to: 0 })),
  ],
  ["a first digit", 0, 0, now((parts) => digit(parts, 0))],
  ["a middle digit", 2 * DIGIT, 0, now((parts) => digit(parts, 2))],
  ["the last digit", 5 * DIGIT, 0, now((parts) => digit(parts, 5))],
  ["a backspace to the seat", DIGIT, 0, now(backspace)],
  ["a backspace between seats", 2 * DIGIT, 0, now(backspace)],
  ["a paste", 2 * DIGIT, 0, now(pasteWind)],
  ["an engage", 0, 0, now((parts) => engage(parts))],
  ["a passkey engage", 0, 0, now((parts) => engage(parts, { passkey: true }))],
  ["a passkey wait", 0, 0, now(passkeyWait)],
  [
    "a passkey wait and its cancel",
    0,
    0,
    [
      [0, passkeyWait],
      [700, passkeyCancel],
    ],
  ],
  [
    "a passkey wait cut by the sweep",
    0,
    0,
    [
      [0, passkeyWait],
      [450, (parts) => engage(parts, { passkey: true })],
    ],
  ],
  ["a wind", 0, 0, now(wind)],
  [
    "a wind cut mid-tooth",
    0,
    0,
    [
      [0, (parts) => (hashing = wind(parts))],
      [500, () => hashing?.stop()],
    ],
  ],
  ["the release", 0, 0, now(release)],
  ["the release of a lifted pawl", 3 * TOOTH, 24, now(release)],
  ["the release over a wheel left between seats", 52, 24, now(release)],
  ["a raise", 0, 0, now(raise)],
  ["a raise a tooth on", TOOTH, 0, now((parts) => raise(parts, 160))],
  [
    "a raise cut by a lower",
    0,
    0,
    [
      [0, raise],
      [60, lower],
    ],
  ],
  [
    "a lower cut by a raise",
    7,
    24,
    [
      [0, lower],
      [200, raise],
    ],
  ],
  [
    "a lower and a raise in one task",
    7,
    24,
    now((parts) => {
      lower(parts);
      raise(parts);
    }),
  ],
  [
    "a raise cut at once by a tab",
    0,
    0,
    [
      [0, raise],
      [10, (parts) => tab(parts, { from: 0, to: 2 })],
    ],
  ],
  [
    "a raise cut at once by a tab back",
    2 * TOOTH,
    0,
    [
      [0, raise],
      [10, (parts) => tab(parts, { from: 2, to: 0 })],
    ],
  ],
  [
    "a tab cut by a lower, the pawl up",
    0,
    24,
    [
      [0, (parts) => tab(parts, { from: 0, to: 2 })],
      [120, lower],
    ],
  ],
  [
    "a lower cut by a tab",
    7,
    24,
    [
      [0, lower],
      [210, (parts) => tab(parts, { from: 0, to: 1 })],
    ],
  ],
  [
    "a loose pawl that was up",
    3 * TOOTH + 6,
    24,
    now((parts) => loose(parts, 160)),
  ],
  [
    "a coast cut by a lower",
    0,
    24,
    [
      [
        0,
        (parts) => rotor(parts.wheel).by(300, [0, 1400], "free", "egg-coast"),
      ],
      [250, lower],
    ],
  ],
  ["a leave", 0, 0, now(leave)],
  ["a lower", 0, 20, now(lower)],
  ["a loose pawl", 0, 0, now(loose)],
  ["a sign", 0, 0, now(sign)],
  [
    "a struck row",
    0,
    0,
    now((parts) => strikeFold(row(), { pawl: parts.pawl })),
  ],
  [
    "a lifted tooth back",
    TOOTH,
    CLEAR,
    now((parts) => tooth(parts, { from: 1, to: 0 })),
  ],
  ["a lower over a wheel turned freely between seats", 7, 20, now(lower)],
  [
    "the next view after the release and a free turn",
    -38,
    24,
    now((parts) => {
      lower(parts);
      tooth(parts, { from: -38 / TOOTH, to: 1 });
    }),
  ],
  [
    "the next view straight after the release",
    0,
    0,
    [
      [0, release],
      [
        600,
        (parts) => {
          lower(parts);
          tooth(parts, { from: restAngle(parts.wheel) / TOOTH, to: 1 });
        },
      ],
    ],
  ],
  [
    "a sign cut by a digit",
    0,
    0,
    [
      [0, sign],
      [60, (parts) => digit(parts, 0)],
    ],
  ],
  [
    "a lift cut by a digit",
    0,
    0,
    [
      [0, (parts) => rotor(parts.pawl).by(5, [0, 300], "out", "pawl")],
      [400, (parts) => digit(parts, 0)],
    ],
  ],
  [
    "a loose pawl cut by a tooth",
    0,
    0,
    [
      [0, loose],
      [100, (parts) => tooth(parts, { from: 0, to: 1 })],
    ],
  ],
  [
    "a tooth cut mid-turn by the next",
    0,
    0,
    [
      [0, (parts) => tooth(parts, { from: 0, to: 1 })],
      [120, (parts) => tooth(parts, { from: 1, to: 2 })],
    ],
  ],
  [
    "a tooth cut mid-turn by a step back",
    0,
    0,
    [
      [0, (parts) => tooth(parts, { from: 0, to: 1 })],
      [120, (parts) => tooth(parts, { from: 1, to: 0 })],
    ],
  ],
  [
    "a step back cut by a tooth on",
    TOOTH,
    0,
    [
      [0, (parts) => tooth(parts, { from: 1, to: 0 })],
      [60, (parts) => tooth(parts, { from: 0, to: 1 })],
    ],
  ],
  [
    "a digit cut by a backspace",
    2 * DIGIT,
    0,
    [
      [0, (parts) => digit(parts, 2)],
      [50, backspace],
    ],
  ],
  [
    "the last digit cut by a slip",
    5 * DIGIT,
    0,
    [
      [0, (parts) => digit(parts, 5)],
      [150, (parts) => slip(parts, [])],
    ],
  ],
  [
    "the return from away",
    0,
    0,
    [
      [0, leave],
      [400, lower],
    ],
  ],
  ["a run caught by a lower", 0, 24, [[2600, lower]]],
  ["a run caught by a lower as it starts", 7, 24, [[300, lower]]],
  [
    "a run, a tab on and the run after it",
    TOOTH,
    24,
    [
      [1500, (parts) => tab(parts, { from: 1, to: 3 })],
      [3200, () => undefined],
    ],
  ],
  [
    "a run cut by a tab back, then a lower",
    TOOTH,
    24,
    [
      [1500, (parts) => tab(parts, { from: 3, to: 1 })],
      [1600, lower],
    ],
  ],
  [
    "a raise, the run and the lower",
    0,
    0,
    [
      [0, raise],
      [1900, lower],
    ],
  ],
  [
    "a lower, then the engage",
    0,
    20,
    [
      [0, lower],
      [140, (parts) => engage(parts)],
    ],
  ],
];

describe("every motion of the wheel and the pawl", () => {
  it.each(CASES)(
    "%s never puts the pawl into a tooth",
    (_name, wheel, pawl, steps) => {
      const worst = swept(wheel, pawl, ...steps);
      expect(worst.overlap, JSON.stringify(worst)).toBeLessThanOrEqual(0.25);
    },
  );

  it.each(CASES)(
    "%s turns Detail D with them, cuts nothing there, and says when the pawl is clear",
    (_name, wheel, pawl, steps) => {
      const { detail } = swept(wheel, pawl, ...steps);
      expect(detail.drift, JSON.stringify(detail)).toBeLessThanOrEqual(0.01);
      expect(detail.overlap, JSON.stringify(detail)).toBeLessThanOrEqual(
        0.25 * DETAIL_D.scale,
      );
      expect(detail.lag, JSON.stringify(detail)).toBeLessThanOrEqual(2);
    },
  );

  it.each(CASES)(
    "%s slides View X's holes with the wheel and its pawl and spring with the lift, cut or not",
    (_name, wheel, pawl, steps) => {
      const { detail } = swept(wheel, pawl, ...steps);
      expect(detail.slide, JSON.stringify(detail)).toBeLessThanOrEqual(0.05);
    },
  );

  it.each(CASES)(
    "%s cuts nothing short with a jump",
    (_name, wheel, pawl, steps) => {
      const { jumps } = swept(wheel, pawl, ...steps);
      expect(jumps.lift, JSON.stringify(jumps)).toBeLessThanOrEqual(JUMP);
      expect(jumps.wheel, JSON.stringify(jumps)).toBeLessThanOrEqual(JUMP);
    },
  );

  it("is caught by the sweep when it turns through the nose or lifts at a seat", () => {
    const turn = swept(0, 0, [
      0,
      (parts) => rotor(parts.wheel).by(-3, [0, 100], "linear", "egg-test"),
    ]);
    expect(turn.overlap).toBeGreaterThan(5);
    const parts = scene();
    const lift = sweep(
      line,
      parts,
      [
        [
          0,
          () =>
            void bar(
              parts.pawl,
              [{ transform: "rotate(0deg)" }, { transform: "rotate(4deg)" }],
              [0, 100],
              "linear",
              { driven: true },
            ),
        ],
      ],
      () => line.idle(),
    );
    expect(lift.overlap).toBeGreaterThan(1);
    expect(lift.detail.overlap).toBeGreaterThan(DETAIL_D.scale);
    expect(overlap(-BACKLASH_DEG, 0)).toBeLessThanOrEqual(0.25);
  });
});

describe("the run", () => {
  const speed = 360 / BAR.run.turn;

  const still = (parts: MotionParts, ms: number): number => {
    const from = line.pose(parts.wheel);
    line.run(line.now() + ms);
    return line.pose(parts.wheel) - from;
  };

  const placed = (wheel: number, pawl: number): MotionParts => {
    const parts = scene();
    setAngle(parts.pawl, pawl);
    setAngle(parts.wheel, wheel);
    return parts;
  };

  it("turns the wheel left, a tooth a second, for as long as the pawl is clear", () => {
    const parts = placed(0, 24);
    line.run(BAR.run.start[1] + 10);
    for (let at = 0; at < 130; at += 1) {
      const gone = still(parts, 1000);
      expect(gone - 1800 * Math.round(gone / 1800)).toBeCloseTo(-TOOTH, 6);
    }
    const turned = line.pose(parts.wheel);
    expect(restAngle(parts.wheel) - turned).toBeCloseTo(
      1800 * Math.round((restAngle(parts.wheel) - turned) / 1800),
      6,
    );
    for (const hole of document.querySelectorAll('[data-part="edge-hole"]')) {
      const [want] = slideMoves(slideOf(hole)!, turned);
      expect(Math.abs(line.slid(hole).t - want!)).toBeLessThan(0.05);
    }
  });

  it("starts from rest and reaches its speed with no step in it", () => {
    const parts = placed(0, 24);
    let before = 0;
    let fastest = 0;
    for (let at = 0; at < BAR.run.start[1] + 200; at += 10) {
      const now = -still(parts, 10) / 10;
      expect(now).toBeGreaterThanOrEqual(before - 1e-4);
      before = now;
      fastest = Math.max(fastest, now);
    }
    expect(fastest).toBeCloseTo(speed, 4);
    expect(before).toBeCloseTo(speed, 6);
  });

  it("never turns while the pawl is down", () => {
    const parts = placed(0, 0);
    expect(still(parts, 5000)).toBe(0);
    tooth(parts, { from: 0, to: 1 });
    line.run(line.now() + 2000);
    expect(still(parts, 5000)).toBe(0);
    expect(restAngle(parts.wheel)).toBe(TOOTH);
  });

  it("stands under a hand and goes on when the hand lets go", () => {
    const parts = placed(0, 24);
    line.run(3000);
    const letGo = grip(parts.wheel);
    const held = restAngle(parts.wheel);
    setAngle(parts.wheel, held);
    expect(still(parts, 5000)).toBe(0);
    expect(line.pose(parts.wheel)).toBeCloseTo(held, 3);
    letGo();
    line.run(line.now() + BAR.run.start[1] + 10);
    expect(still(parts, 1000)).toBeCloseTo(-TOOTH, 6);
  });

  it("keeps every gear of the train on its own teeth when it is caught", () => {
    const parts = placed(0, 24);
    const gear = document.createElementNS("http://www.w3.org/2000/svg", "g");
    gear.setAttribute("data-follows", "wheel");
    gear.setAttribute("data-ratio", "-2.8");
    parts.world.querySelector("svg")!.append(gear);
    setAngle(parts.wheel, 0);
    line.run(125_300);
    const before = line.pose(gear);
    setAngle(parts.wheel, restAngle(parts.wheel));
    const moved = line.pose(gear) - before;
    expect(moved - 360 * Math.round(moved / 360)).toBeCloseTo(0, 2);
  });
});

function landings(steps: (readonly [number, Act])[], wheel = 0) {
  const parts = scene();
  setAngle(parts.pawl, 0);
  setAngle(parts.wheel, wheel);
  const heard: [at: number, name: string][] = [];
  vi.mocked(play).mockImplementation((name) => {
    heard.push([line.now(), name]);
  });
  const lifts: [at: number, lift: number, floor: number][] = [];
  const watch = (now: number, settled: boolean): void => {
    if (!settled) return;
    const turned = line.pose(parts.wheel);
    const seat = TOOTH * Math.floor((turned + BACKLASH_DEG + 1e-3) / TOOTH);
    lifts.push([now, line.pose(parts.pawl), rideAt(turned - seat)]);
  };
  for (const [at, act] of steps) {
    line.run(at, watch);
    act(parts);
  }
  let guard = 0;
  while ((!line.idle() || vi.getTimerCount() > 0) && guard < 100) {
    line.run(line.now() + 50, watch);
    guard += 1;
  }
  const landed: number[] = [];
  let up = false;
  for (const [at, lift, floor] of lifts) {
    if (lift >= NOSE_CLEAR - 0.1) up = true;
    if (up && lift < NOSE_CLEAR - 0.5 && lift <= floor + 0.05) {
      landed.push(at);
      up = false;
    }
  }
  return { landed, heard };
}

describe("the strike of the pawl", () => {
  it.each([
    ["a tooth on", 0, "tick", now((parts) => tooth(parts, { from: 0, to: 1 }))],
    [
      "two teeth on",
      0,
      "tick",
      now((parts) => tooth(parts, { from: 0, to: 2 })),
    ],
    ["a tab on", 0, "click", now((parts) => tab(parts, { from: 0, to: 2 }))],
    ["the last digit", 5 * DIGIT, "click", now((parts) => digit(parts, 5))],
    ["a paste", 2 * DIGIT, "click", now(pasteWind)],
    ["an engage", 0, "click", now((parts) => engage(parts))],
    [
      "a passkey engage",
      0,
      "click",
      now((parts) => engage(parts, { passkey: true })),
    ],
    [
      "a tooth cut by the next at 235 ms, in the hold",
      0,
      "tick",
      [
        [0, (parts: MotionParts) => tooth(parts, { from: 0, to: 1 })],
        [235, (parts: MotionParts) => tooth(parts, { from: 1, to: 2 })],
      ] as (readonly [number, Act])[],
    ],
    [
      "a tooth cut by the next at 250 ms, mid-fall",
      0,
      "tick",
      [
        [0, (parts: MotionParts) => tooth(parts, { from: 0, to: 1 })],
        [250, (parts: MotionParts) => tooth(parts, { from: 1, to: 2 })],
      ] as (readonly [number, Act])[],
    ],
    [
      "a tooth cut by the next at 262 ms, mid-fall",
      0,
      "tick",
      [
        [0, (parts: MotionParts) => tooth(parts, { from: 0, to: 1 })],
        [262, (parts: MotionParts) => tooth(parts, { from: 1, to: 2 })],
      ] as (readonly [number, Act])[],
    ],
    [
      "a tooth cut by the next at 280 ms, as it lands",
      0,
      "tick",
      [
        [0, (parts: MotionParts) => tooth(parts, { from: 0, to: 1 })],
        [280, (parts: MotionParts) => tooth(parts, { from: 1, to: 2 })],
      ] as (readonly [number, Act])[],
    ],
    [
      "a tooth cut mid-turn by the next",
      0,
      "tick",
      [
        [0, (parts: MotionParts) => tooth(parts, { from: 0, to: 1 })],
        [120, (parts: MotionParts) => tooth(parts, { from: 1, to: 2 })],
      ] as (readonly [number, Act])[],
    ],
  ] as const)(
    "is heard when %s lands the nose, and only then",
    (_name, wheel, name, steps) => {
      const { landed, heard } = landings([...steps], wheel);
      const struck = heard.filter(([, sound]) => sound === name);
      expect(landed.length).toBeGreaterThan(0);
      expect(struck.map(([at]) => at)).toEqual(landed);
    },
  );
});

describe("engaged", () => {
  it("is the pawl's nose inside the tip circle at the lift, not a page", () => {
    expect(engaged(0)).toBe(true);
    expect(engaged(4)).toBe(true);
    expect(engaged(6)).toBe(true);
    expect(engaged(CLEAR)).toBe(false);
    expect(engaged(20)).toBe(false);
    expect(engaged(24)).toBe(false);
  });
});
