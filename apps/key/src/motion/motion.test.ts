import {
  BACKLASH_DEG,
  EDGE_VIEW,
  NOSE_CLEAR,
  rideAt,
  type Slide,
  slideTransform,
  spanAt,
  yieldAt,
} from "@pawl/ui";
import { BAR, DUR, EASE } from "@pawl/ui/motion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { play } from "../sound";
import {
  backspace,
  catchIn,
  catchOut,
  consent,
  cutTooth,
  digit,
  dropTag,
  emptyTooth,
  engage,
  freeIn,
  grind,
  hangTag,
  leave,
  lock,
  loose,
  lower,
  mend,
  pasteWind,
  passkeyCancel,
  passkeyWait,
  pullBack,
  pushIn,
  raise,
  rackIn,
  redial,
  release,
  setAngle,
  sign,
  slip,
  stampIn,
  strikeFold,
  strikeFoldAll,
  tab,
  takenIn,
  tooth,
  wind,
  type MotionParts,
} from "./index";
import {
  bar,
  begin,
  calm,
  CLEAR,
  degreesOf,
  rotor,
  stepping,
  taskNow,
  settledIn,
} from "./parts";
import { viewX } from "./sweep-kit";

vi.mock("../sound", () => ({ play: vi.fn() }));

interface Recorded {
  el: Element;
  keys: Keyframe[];
  opts: KeyframeAnimationOptions;
  animation: Fake;
}

interface Fake {
  id: string;
  pose: string | undefined;
  committed: number;
  cancelled: number;
  finished: number;
  failCommit: boolean;
  unrendered: boolean;
  playState: string;
  commitStyles: () => void;
  cancel: () => void;
  addEventListener: (type: string, listener: () => void) => void;
  finish: () => void;
}

const made: Recorded[] = [];
const log: string[] = [];

function fakeFor(el: Element, keys: Keyframe[]): Fake {
  const listeners: Record<string, (() => void)[]> = {};
  let done = false;
  const fake: Fake = {
    id: "",
    pose: undefined,
    committed: 0,
    cancelled: 0,
    finished: 0,
    failCommit: false,
    unrendered: false,
    playState: "running",
    commitStyles: () => {
      fake.committed += 1;
      log.push(`commit:${fake.id}`);
      if (fake.failCommit) throw new Error("not rendered");
      if (fake.unrendered) {
        throw new DOMException(
          "Target element is not rendered.",
          "InvalidStateError",
        );
      }
      const last = keys.at(-1);
      const style = (el as HTMLElement).style;
      if (fake.pose !== undefined) style.transform = fake.pose;
      else if (typeof last?.transform === "string") {
        style.transform = last.transform;
      }
    },
    cancel: () => {
      fake.cancelled += 1;
      fake.playState = "idle";
      log.push(`cancel:${fake.id}`);
      for (const listener of listeners.cancel ?? []) listener();
    },
    addEventListener: (type, listener) => {
      (listeners[type] ??= []).push(listener);
    },
    finish: () => {
      if (done) return;
      done = true;
      fake.finished += 1;
      fake.playState = "finished";
      fake.pose = undefined;
      for (const listener of listeners.finish ?? []) listener();
    },
  };
  return fake;
}

beforeEach(() => {
  made.length = 0;
  log.length = 0;
  vi.mocked(play).mockClear();
  vi.useFakeTimers();
  Element.prototype.animate = function animate(
    this: Element,
    keys: Keyframe[] | PropertyIndexedKeyframes | null,
    opts?: number | KeyframeAnimationOptions,
  ): Animation {
    const frames = keys as Keyframe[];
    const animation = fakeFor(this, frames);
    made.push({
      el: this,
      keys: frames,
      opts: opts as KeyframeAnimationOptions,
      animation,
    });
    return animation as unknown as Animation;
  };
});

afterEach(() => {
  for (const { animation } of made) animation.playState = "idle";
  vi.useRealTimers();
  Reflect.deleteProperty(Element.prototype, "animate");
  document.body.innerHTML = "";
  delete document.documentElement.dataset.framing;
});

type Scene = MotionParts & Record<string, HTMLElement>;

function scene(): Scene {
  document.body.innerHTML = `
    <div data-name="world" data-world>
      <svg>
        <g data-name="wheel" data-part="wheel" style="transform: rotate(0deg)"></g>
        <g data-name="pawl" data-part="pawl" style="transform: rotate(0deg)"></g>
        <polygon data-name="chip" data-part="chip"></polygon>
        <polygon data-name="gap" data-part="gap"></polygon>
        <g data-part="cut-plane">
          <line data-name="cut-line" data-dash=""></line>
          <path data-name="arrow-0"></path><path data-name="arrow-1"></path>
          <text data-name="letter-0"></text><text data-name="letter-1"></text>
        </g>
        <g data-name="hatch-0" data-part="hatch"></g>
        <g data-name="hatch-1" data-part="hatch"></g>
      </svg>
      <div data-cell="holder">
        <div data-name="holder" data-value="">ada</div>
        <span data-name="strike" data-part="strike"></span>
      </div>
      <div data-name="stamp" data-part="stamp" data-kind="signed"></div>
      <div data-name="pin" data-part="pin"></div>
      <div data-name="rod" data-part="edge-pin"></div>
      <div data-name="hub" data-part="hub"></div>
      <div data-name="out"></div>
      <div data-name="in">
        <div data-name="rack" data-part="rack">
          <svg data-name="tooth-0" data-part="tooth" data-state="done"></svg>
          <svg data-name="tooth-1" data-part="tooth" data-state="current"></svg>
          <svg data-name="tooth-2" data-part="tooth" data-state="todo"></svg>
        </div>
        ${[0, 1, 2, 3, 4, 5]
          .map(
            (at) =>
              `<input data-name="cell-${at}" data-part="cell" data-index="${at}">`,
          )
          .join("")}
        <svg>
          <g data-name="needle" data-part="needle"></g>
          <path data-name="cloud" data-part="cloud"></path>
          <g data-name="delta" data-part="delta"></g>
        </svg>
        <div data-name="banner" data-part="banner"></div>
      </div>
      <button data-name="focus"></button>
    </div>`;
  const named = (name: string): HTMLElement =>
    document.querySelector<HTMLElement>(`[data-name="${name}"]`)!;
  const all = Object.fromEntries(
    [...document.querySelectorAll<HTMLElement>("[data-name]")].map((node) => [
      node.dataset.name!,
      node,
    ]),
  );
  return {
    ...all,
    world: named("world"),
    wheel: named("wheel"),
    pawl: named("pawl"),
    hub: named("hub"),
    panelOut: named("out"),
    panelIn: named("in"),
    rack: named("rack"),
    focus: named("focus"),
    pin: named("pin"),
    rod: named("rod"),
  } as MotionParts & Record<string, HTMLElement>;
}

type Row = readonly [name: string, start: number, dur: number, ease: string];

const DRIVEN = /-(?:ride|fall|yield)$/u;

const EASE_NAME: Record<string, string> = Object.fromEntries(
  Object.entries(EASE).map(([name, curve]) => [curve, name]),
);

function rowsOf(list: readonly Recorded[]): Row[] {
  return list.map(({ el, opts }) => [
    el.getAttribute("data-name") ?? el.tagName,
    Number(opts.delay ?? 0),
    Number(opts.duration),
    EASE_NAME[String(opts.easing)] ?? String(opts.easing ?? "linear"),
  ]);
}

function expectRows(
  list: readonly Recorded[],
  expected: readonly Row[],
  returned?: readonly Animation[],
): void {
  const actual = rowsOf(list);
  expect(actual.map((row) => row.slice(0, 3))).toEqual(
    expected.map((row) => row.slice(0, 3)),
  );
  expected.forEach((row, at) => {
    if (row[3] !== "·")
      expect(actual[at]![3], `row ${at} ${row[0]}`).toBe(row[3]);
  });
  if (returned) {
    expect(returned).toEqual(
      list
        .filter((entry) => !DRIVEN.test(entry.animation.id))
        .map((entry) => entry.animation),
    );
  }
}

function run(call: () => Animation[]): { list: Recorded[]; got: Animation[] } {
  const before = made.length;
  const got = call();
  return { list: made.slice(before), got };
}

function byId(list: readonly Recorded[], id: string): Recorded {
  const found = list.find((entry) => entry.animation.id === id);
  if (!found) throw new Error(`no animation ${id}`);
  return found;
}

function turnsOf(entry: Recorded): number[] {
  return entry.keys.map((frame) => degreesOf(String(frame.transform)) ?? NaN);
}

const dropsOf = (ride: readonly number[]): number[] =>
  ride.flatMap((lift, at) =>
    at > 0 && ride[at - 1]! >= NOSE_CLEAR - 0.05 && lift < NOSE_CLEAR - 1
      ? [at - 1]
      : [],
  );

describe("T1 · tooth advance", () => {
  it("starts the nine bars of the timeline, each at its own start, length and easing", () => {
    const parts = scene();
    const { list, got } = run(() => tooth(parts, { from: 1, to: 2 }));
    expectRows(
      list,
      [
        ["wheel", 40, 180, "click"],
        ["pawl", 40, 180, "linear"],
        ["pawl", 220, 60, "linear"],
        ["wheel", 220, 60, "linear"],
        ["hub", 140, 160, "·"],
        ["out", 0, 120, "in"],
        ["in", 80, 160, "out"],
        ["tooth-1", 240, 140, "click"],
        ["focus", 240, 10, "·"],
      ],
      got,
    );
  });

  it("rides the pawl up the tooth with the wheel, drops it into the gap after the tip, and ticks at 280 ms", () => {
    const parts = scene();
    const { list } = run(() => tooth(parts, { from: 1, to: 2 }));
    expect(turnsOf(byId(list, "wheel"))).toEqual([0, 15]);
    const ride = turnsOf(byId(list, "wheel-ride"));
    expect(ride[0]).toBe(0);
    expect(Math.max(...ride)).toBe(NOSE_CLEAR);
    expect(ride.at(-1)).toBe(NOSE_CLEAR);
    expect(turnsOf(byId(list, "wheel-fall"))).toEqual([
      NOSE_CLEAR,
      NOSE_CLEAR,
      0,
    ]);
    const nudge = turnsOf(byId(list, "wheel-fall-yield"));
    expect(nudge[0]).toBe(0);
    expect(Math.max(...nudge)).toBeGreaterThan(1);
    expect(nudge.at(-1)).toBeCloseTo(0, 9);
    expect(byId(list, "wheel-fall-yield").opts.composite).toBe("add");
    expect(parts.pawl.getAttribute("data-angle")).toBe("0");
    expect(play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(279);
    expect(play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(play).toHaveBeenCalledExactlyOnceWith("tick");
  });

  it("flips the hub there and back, and slides the panels 12 px with the travel", () => {
    const parts = scene();
    const { list } = run(() => tooth(parts, { from: 1, to: 2 }));
    const hub = byId(list, "hub");
    expect(hub.keys.map((frame) => frame.transform)).toEqual([
      "perspective(240px) rotateX(0deg)",
      "perspective(240px) rotateX(90deg)",
      "perspective(240px) rotateX(0deg)",
    ]);
    expect(hub.keys[1]!.offset).toBe(0.5);
    expect(byId(list, "panel-out").keys).toEqual([
      { transform: "translateX(-12px)", opacity: 0 },
    ]);
    expect(byId(list, "panel-in").keys).toEqual([
      { transform: "translateX(12px)", opacity: 0 },
      { transform: "translateX(0px)", opacity: 1 },
    ]);
  });

  it("goes the other way for a step back, with no tooth arriving", () => {
    const parts = scene();
    setAngle(parts.wheel, 30);
    const { list } = run(() => tooth(parts, { from: 3, to: 2 }));
    expect(turnsOf(byId(list, "wheel"))).toEqual([30, 15]);
    expect(turnsOf(byId(list, "pawl-lift"))).toEqual([0, CLEAR]);
    expect(turnsOf(byId(list, "pawl-drop"))).toEqual([CLEAR, 0]);
    expect(
      list.map((entry) => entry.el.getAttribute("data-name")),
    ).not.toContain("tooth-1");
    expect(byId(list, "panel-out").keys).toEqual([
      { transform: "translateX(12px)", opacity: 0 },
    ]);
  });

  it("takes focus at the end of the caret mark when nothing has focus, never from a field in the new panel", () => {
    const parts = scene();
    const { list } = run(() => tooth(parts, { from: 1, to: 2 }));
    byId(list, "focus").animation.finish();
    expect(document.activeElement).toBe(parts.focus);

    const again = scene();
    const second = run(() => tooth(again, { from: 1, to: 2 }));
    again["cell-3"]!.focus();
    byId(second.list, "focus").animation.finish();
    expect(document.activeElement).toBe(again["cell-3"]);
  });
});

describe("T2 · push in", () => {
  it("starts the tooth advance with its hub and rack, the camera move, the panels, six cells, the focus and the dial", () => {
    const parts = scene();
    const { list, got } = run(() => pushIn(parts));
    expectRows(
      list,
      [
        ["wheel", 40, 180, "click"],
        ["pawl", 40, 180, "linear"],
        ["pawl", 220, 60, "linear"],
        ["wheel", 220, 60, "linear"],
        ["world", 0, 640, "draft"],
        ["hub", 140, 160, "·"],
        ["out", 200, 120, "in"],
        ["in", 320, 160, "out"],
        ["tooth-1", 240, 140, "click"],
        ["cell-0", 360, 160, "out"],
        ["cell-1", 390, 160, "out"],
        ["cell-2", 420, 160, "out"],
        ["cell-3", 450, 160, "out"],
        ["cell-4", 480, 160, "out"],
        ["cell-5", 510, 160, "out"],
        ["focus", 520, 10, "·"],
        ["needle", 360, 60000, "linear"],
      ],
      got,
    );
    expect(document.documentElement.dataset.framing).toBe("A2");
  });

  it("raises the cells 10 px and fades them in, six of them across 360 to 670 ms", () => {
    const parts = scene();
    const { list } = run(() => pushIn(parts));
    const cells = list.filter((entry) => entry.animation.id === "cell");
    expect(cells).toHaveLength(6);
    expect(cells[0]!.keys).toEqual([
      { transform: "translateY(10px)", opacity: 0 },
      { transform: "translateY(0)", opacity: 1 },
    ]);
    const ends = cells.map(
      (entry) => Number(entry.opts.delay) + Number(entry.opts.duration),
    );
    expect(Math.max(...ends)).toBe(670);
  });

  it("turns the cooldown needle once round, on a straight line", () => {
    const parts = scene();
    const { list } = run(() => pushIn(parts));
    const needle = byId(list, "dial");
    expect(needle.keys.map((frame) => frame.transform)).toEqual([
      "rotate(0deg)",
      "rotate(360deg)",
    ]);
    expect(needle.opts.easing).toBe("linear");
    expect(needle.opts.iterations).toBe(1);
  });

  it("pulls back over 560 ms with the wheel turning the tooth back, the hub flipping back and the next tooth emptied", () => {
    const parts = scene();
    setAngle(parts.wheel, 30);
    document.documentElement.dataset.framing = "A2";
    const { list, got } = run(() => pullBack(parts));
    expectRows(
      list,
      [
        ["pawl", 0, 80, "out"],
        ["wheel", 0, 80, "linear"],
        ["wheel", 40, 180, "click"],
        ["pawl", 220, 60, "·"],
        ["wheel", 220, 60, "linear"],
        ["world", 0, 560, "draft"],
        ["hub", 140, 160, "·"],
        ["out", 200, 120, "in"],
        ["in", 320, 160, "out"],
        ["tooth-2", 240, 140, "click"],
        ["focus", 480, 10, "·"],
      ],
      got,
    );
    expect(turnsOf(byId(list, "wheel"))).toEqual([30, 15]);
    expect(document.documentElement.dataset.framing).toBe("A");
  });

  it("lands on the email's tooth from wherever the digits left the wheel, starting from the pose it is in", () => {
    const parts = scene();
    setAngle(parts.wheel, 30);
    document.documentElement.dataset.framing = "A2";
    const turning = run(() => digit(parts, 0));
    const turn = byId(turning.list, "wheel");
    turn.animation.pose = "rotate(31.4deg)";
    const { list } = run(() => pullBack(parts, { to: 15 }));
    expect(turn.animation.committed).toBe(1);
    expect(turn.animation.cancelled).toBe(1);
    expect(turnsOf(byId(list, "wheel"))).toEqual([31.4, 15]);
    expect(parts.wheel.getAttribute("data-angle")).toBe("15");
    expect(turnsOf(byId(list, "wheel"))[0]).not.toBe(15);
  });

  it("lands on the email's tooth from digits that were all at rest", () => {
    const parts = scene();
    setAngle(parts.wheel, 37.5);
    document.documentElement.dataset.framing = "A2";
    const { list } = run(() => pullBack(parts, { to: 15 }));
    expect(turnsOf(byId(list, "wheel"))).toEqual([37.5, 15]);
  });
});

describe("T3 · a digit and a backspace", () => {
  it("pops the cell and turns the wheel 2.5 degrees", () => {
    const parts = scene();
    const { list, got } = run(() => digit(parts, 2));
    expectRows(
      list,
      [
        ["cell-2", 0, 80, "·"],
        ["wheel", 0, 120, "click"],
        ["pawl", 0, 120, "linear"],
      ],
      got,
    );
    expect(byId(list, "digit").keys).toEqual([
      { transform: "scale(1.25)" },
      { transform: "scale(1)" },
    ]);
    expect(turnsOf(byId(list, "wheel"))).toEqual([0, 2.5]);
    expect(parts.wheel.getAttribute("data-angle")).toBe("2.5");
    expect(play).toHaveBeenCalledExactlyOnceWith("tick");
  });

  it("ends the sixth digit in the pawl click as the pawl lands in the gap at 180 ms", () => {
    const parts = scene();
    setAngle(parts.wheel, 12.5);
    const { list } = run(() => digit(parts, 5));
    expectRows(list, [
      ["cell-5", 0, 80, "·"],
      ["wheel", 0, 120, "click"],
      ["pawl", 0, 120, "linear"],
      ["pawl", 120, 60, "linear"],
      ["wheel", 120, 60, "linear"],
    ]);
    expect(turnsOf(byId(list, "wheel-fall")).at(-1)).toBe(0);
    vi.advanceTimersByTime(179);
    expect(vi.mocked(play).mock.calls.map((call) => call[0])).toEqual(["tick"]);
    vi.advanceTimersByTime(1);
    expect(vi.mocked(play).mock.calls.map((call) => call[0])).toEqual([
      "tick",
      "click",
    ]);
  });

  it("makes six digits one tooth", () => {
    const parts = scene();
    for (let at = 0; at < 6; at += 1) {
      run(() => digit(parts, at));
    }
    expect(Number(parts.wheel.getAttribute("data-angle"))).toBe(15);
  });

  it("turns the wheel back 2.5 and lets the pawl ride down the tooth with it", () => {
    const parts = scene();
    setAngle(parts.wheel, 5);
    const { list, got } = run(() => backspace(parts));
    expectRows(
      list,
      [
        ["wheel", 60, 120, "·"],
        ["pawl", 60, 120, "·"],
      ],
      got,
    );
    expect(turnsOf(list[0]!)).toEqual([5, 2.5]);
    const ride = turnsOf(list[1]!);
    expect(ride[0]).toBeCloseTo(rideAt(5), 4);
    expect(ride.at(-1)).toBeCloseTo(rideAt(2.5), 9);
  });

  it("winds the rest of the tooth in one 220 ms move when a code is pasted", () => {
    const parts = scene();
    setAngle(parts.wheel, 32.5);
    const { list } = run(() => pasteWind(parts));
    expect(
      rowsOf(list)
        .slice(0, 6)
        .map((row) => row.slice(1, 3)),
    ).toEqual([
      [0, 80],
      [30, 80],
      [60, 80],
      [90, 80],
      [120, 80],
      [150, 80],
    ]);
    const wheel = byId(list, "wheel");
    expect(rowsOf([wheel])[0]!.slice(1)).toEqual([0, 220, "click"]);
    expect(turnsOf(wheel)).toEqual([32.5, 45]);
    expect(parts.wheel.getAttribute("data-angle")).toBe("45");
  });
});

describe("T4 · engaged, hand-off to the app", () => {
  it("starts the last tooth, the loud click, the lift once it has landed, the hub, the pull-out, the holder and the stamp", () => {
    const parts = scene();
    document.documentElement.dataset.framing = "A2";
    const { list, got } = run(() => engage(parts));
    expectRows(
      list,
      [
        ["wheel", 0, 180, "click"],
        ["pawl", 0, 180, "linear"],
        ["pawl", 180, 60, "linear"],
        ["wheel", 180, 60, "linear"],
        ["pawl", 240, 240, "out"],
        ["wheel", 240, 240, "linear"],
        ["hub", 0, 160, "·"],
        ["world", 120, 700, "draft"],
        ["holder", 200, 60, "·"],
        ["stamp", 360, 220, "click"],
      ],
      got,
    );
    expect(turnsOf(list[4]!)).toEqual([0, 24]);
    expect(parts.pawl.getAttribute("data-angle")).toBe("24");
    expect(document.documentElement.dataset.framing).toBe("WHOLE");
    vi.advanceTimersByTime(239);
    expect(play).not.toHaveBeenCalledWith("click");
    vi.advanceTimersByTime(1);
    expect(play).toHaveBeenCalledWith("click");
  });
});

describe("X4 · a passkey takes three teeth in one turn", () => {
  it("sweeps 45 degrees in 420 ms with three clicks and flips the hub at 420", () => {
    const parts = scene();
    document.documentElement.dataset.framing = "A";
    const { list } = run(() => engage(parts, { passkey: true }));
    expectRows(list.slice(0, 6), [
      ["wheel", 0, 420, "linear"],
      ["pawl", 0, 420, "linear"],
      ["pawl", 420, 60, "linear"],
      ["wheel", 420, 60, "linear"],
      ["pawl", 480, 240, "out"],
      ["wheel", 480, 240, "linear"],
    ]);
    expect(turnsOf(list[0]!)).toEqual([0, 45]);
    const ride = turnsOf(list[1]!);
    expect(dropsOf(ride)).toHaveLength(2);
    expect(ride.at(-1)).toBe(NOSE_CLEAR);
    const pops = rowsOf(list.slice(6, 9));
    expect(pops.map((row) => row[0])).toEqual([
      "tooth-0",
      "tooth-1",
      "tooth-2",
    ]);
    expect(pops.map((row) => row[2])).toEqual([140, 140, 140]);
    BAR.passkey.clicks.forEach((tooth, at) => {
      expect(pops[at]![1]).toBeGreaterThan(tooth);
      expect(pops[at]![1]).toBeLessThanOrEqual(tooth + DUR.tick);
    });
    expect(rowsOf([byId(list, "hub")])[0]!.slice(0, 3)).toEqual([
      "hub",
      420,
      160,
    ]);
    const clicks: number[] = [];
    for (let now = 1; now <= 600; now += 1) {
      const before = vi
        .mocked(play)
        .mock.calls.filter((call) => call[0] === "click").length;
      vi.advanceTimersByTime(1);
      const after = vi
        .mocked(play)
        .mock.calls.filter((call) => call[0] === "click").length;
      for (let one = before; one < after; one += 1) clicks.push(now);
    }
    expect(clicks).toEqual(pops.map((row) => row[1]));
  });

  it("arrives on the third tooth from a wheel that crept 5 degrees", () => {
    const parts = scene();
    setAngle(parts.wheel, 5);
    const { list } = run(() => engage(parts, { passkey: true }));
    expect(turnsOf(list[0]!)).toEqual([5, 45]);
  });

  it("holds the pull-out, the holder and the stamp back until the app has been asked", () => {
    const parts = scene();
    const { list } = run(() => engage(parts, { passkey: true }));
    expect(rowsOf([byId(list, "holder")])[0]!.slice(1, 3)).toEqual([440, 60]);
    expect(rowsOf([byId(list, "stamp")])[0]!.slice(1, 3)).toEqual([600, 220]);
    const camera = list.find((entry) => entry.el === parts.world)!;
    expect(camera.opts.delay).toBe(360);
  });
});

describe("T5 · slip", () => {
  it("starts the wheel, six cells shaking, the cloud, the delta, the banner, the digits and the focus", () => {
    const parts = scene();
    const cells = [0, 1, 2, 3, 4, 5].map((at) => parts[`cell-${at}`]!);
    const { list, got } = run(() => slip(parts, cells));
    expectRows(
      list,
      [
        ["wheel", 0, 300, "·"],
        ["pawl", 0, 300, "linear"],
        ...cells.map((_, at): Row => [`cell-${at}`, 0, 280, "linear"]),
        ["cloud", 60, 140, "·"],
        ["delta", 160, 180, "click"],
        ["banner", 120, 160, "·"],
        ...cells.map((_, at): Row => [`cell-${at}`, 420, 120, "·"]),
        ["focus", 420, 10, "·"],
      ],
      got,
    );
    expect(play).toHaveBeenCalledExactlyOnceWith("thunk");
  });

  it("tries the tooth and springs back: back to the nose, plus 2, back to the nose, nought, with no tooth taken", () => {
    const parts = scene();
    setAngle(parts.wheel, 30);
    const { list } = run(() => slip(parts, []));
    const wheel = byId(list, "wheel");
    const turns = turnsOf(wheel);
    expect([turns[0], turns[2], turns[4]]).toEqual([30, 32, 30]);
    expect(turns[1]).toBeCloseTo(30 - BACKLASH_DEG, 9);
    expect(turns[3]).toBeCloseTo(30 - BACKLASH_DEG, 9);
    expect(wheel.keys.map((frame) => frame.offset)).toEqual([
      0,
      70 / 300,
      150 / 300,
      220 / 300,
      1,
    ]);
    expect(parts.wheel.getAttribute("data-angle")).toBe("30");
  });

  it("shakes the cells 6, minus 5, 3, minus 2, nought pixels", () => {
    const parts = scene();
    const { list } = run(() => slip(parts, [parts["cell-0"]!]));
    expect(byId(list, "shake").keys.map((frame) => frame.transform)).toEqual([
      "translateX(0px)",
      "translateX(6px)",
      "translateX(-5px)",
      "translateX(3px)",
      "translateX(-2px)",
      "translateX(0px)",
    ]);
  });

  it("shakes boxes that hold something to keep, and does not fade them", () => {
    const parts = scene();
    const { list } = run(() =>
      slip(parts, [parts["cell-0"]!], { fade: false }),
    );
    expect(list.filter((entry) => entry.animation.id === "digits")).toEqual([]);
    expect(byId(list, "shake").opts.duration).toBe(280);
  });

  it("clears the digits by fading the cells, and leaves them as they were afterwards", () => {
    const parts = scene();
    const { list } = run(() => slip(parts, [parts["cell-0"]!]));
    const digits = byId(list, "digits");
    expect(digits.keys).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    digits.animation.finish();
    expect(digits.animation.committed).toBe(0);
    expect(digits.animation.cancelled).toBe(1);
  });
});

describe("T7 · off to Google or GitHub", () => {
  it("dims the panel to .6 and leaves the pawl down, for nobody is in yet", () => {
    const parts = scene();
    const { list, got } = run(() => leave(parts));
    expectRows(list, [["in", 0, 120, "·"]], got);
    expect(list[0]!.keys).toEqual([{ opacity: 0.6 }]);
    expect(parts.pawl.getAttribute("data-angle") ?? "0").toBe("0");
  });
});

describe("S5 · the lockout", () => {
  it("swaps the panels on the tooth advance's content timings and takes no tooth", () => {
    const parts = scene();
    setAngle(parts.wheel, 30);
    const { list, got } = run(() => lock(parts));
    expectRows(
      list,
      [
        ["out", 0, 120, "in"],
        ["in", 80, 160, "out"],
      ],
      got,
    );
    expect(parts.wheel.getAttribute("data-angle")).toBe("30");
  });
});

describe("S3 · a new code", () => {
  it("starts the cooldown needle again, once round on a straight line", () => {
    const parts = scene();
    const { list, got } = run(() => redial(parts));
    expectRows(list, [["needle", 0, 60000, "linear"]], got);
    expect(list[0]!.keys.map((frame) => frame.transform)).toEqual([
      "rotate(0deg)",
      "rotate(360deg)",
    ]);
  });

  it("does nothing on a panel with no dial", () => {
    const parts = scene();
    parts.panelIn!.querySelector('[data-part="needle"]')!.remove();
    expect(redial(parts)).toEqual([]);
  });
});

describe("T10 · a third party asks", () => {
  it("pans A2 to C in 700 ms, draws the cut line, fades the hatch and drops the section arrows", () => {
    const parts = scene();
    document.documentElement.dataset.framing = "A2";
    const { list, got } = run(() => consent(parts));
    expectRows(
      list,
      [
        ["world", 0, 700, "draft"],
        ["cut-line", 0, 360, "out"],
        ["hatch-0", 200, 200, "·"],
        ["hatch-1", 200, 200, "·"],
        ["arrow-0", 300, 160, "·"],
        ["arrow-1", 300, 160, "·"],
        ["letter-0", 300, 160, "·"],
        ["letter-1", 300, 160, "·"],
      ],
      got,
    );
    expect(byId(list, "cut-line").keys).toEqual([
      { transform: "scaleX(0)" },
      { transform: "scaleX(1)" },
    ]);
    expect(byId(list, "cut-line").el).toHaveStyle({
      transformOrigin: "0 50%",
    });
    expect(document.documentElement.dataset.framing).toBe("C");
  });
});

describe("T12 · released", () => {
  it("brings the free wheel to the nearest seat, drops the pawl into it, and pulls out to the whole sheet", () => {
    const parts = scene();
    setAngle(parts.pawl, 24);
    setAngle(parts.wheel, 52);
    document.documentElement.dataset.framing = "B";
    const { list, got } = run(() => release(parts));
    expectRows(
      list,
      [
        ["wheel", 0, 180, "out"],
        ["pawl", 180, 60, "in"],
        ["wheel", 180, 60, "linear"],
        ["world", 60, 700, "draft"],
        ["hub", 120, 160, "·"],
        ["strike", 120, 160, "·"],
      ],
      got,
    );
    expect(turnsOf(byId(list, "wheel"))).toEqual([52, 45]);
    expect(turnsOf(byId(list, "pawl"))).toEqual([24, 0]);
    expect(document.documentElement.dataset.framing).toBe("WHOLE");
    vi.advanceTimersByTime(239);
    expect(play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(play).toHaveBeenCalledExactlyOnceWith("thud");
  });

  it("moves neither part when the pawl is down already", () => {
    const parts = scene();
    document.documentElement.dataset.framing = "B";
    const { list } = run(() => release(parts));
    expect(list.map((entry) => entry.el)).not.toContain(parts.pawl);
    expect(list.map((entry) => entry.el)).not.toContain(parts.wheel);
  });
});

describe("T-tab · account section", () => {
  it("turns two teeth for sections 1 to 3, one click each", () => {
    const parts = scene();
    const { list, got } = run(() => tab(parts, { from: 1, to: 3 }));
    expectRows(
      list,
      [
        ["wheel", 0, 180, "·"],
        ["pawl", 0, 180, "linear"],
        ["pawl", 180, 60, "linear"],
        ["wheel", 180, 60, "linear"],
        ["wheel", 180, 180, "·"],
        ["pawl", 180, 180, "linear"],
        ["pawl", 360, 60, "linear"],
        ["wheel", 360, 60, "linear"],
        ["hub", 0, 160, "·"],
        ["out", 0, 120, "·"],
        ["in", 80, 160, "·"],
      ],
      got,
    );
    expect(turnsOf(list[0]!)).toEqual([0, 15]);
    expect(turnsOf(list[4]!)).toEqual([15, 30]);
    expect(list[2]!.animation.cancelled).toBe(1);
    expect(list[3]!.animation.cancelled).toBe(1);
    expect(turnsOf(list[5]!)[0]).toBe(NOSE_CLEAR);
    expect(dropsOf(turnsOf(list[5]!))).toHaveLength(1);
    expect(list[6]!.animation.cancelled).toBe(0);
    expect(turnsOf(list[6]!).at(-1)).toBe(0);
    vi.advanceTimersByTime(419);
    expect(
      vi.mocked(play).mock.calls.filter((call) => call[0] === "click"),
    ).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(
      vi.mocked(play).mock.calls.filter((call) => call[0] === "click"),
    ).toHaveLength(2);
  });

  it("takes no more than two teeth of time and still ends on the right angle", () => {
    const parts = scene();
    const { list } = run(() => tab(parts, { from: 1, to: 5 }));
    const wheels = list.filter((entry) => entry.animation.id === "wheel");
    expect(wheels).toHaveLength(2);
    const end = Math.max(
      ...list
        .filter((entry) => !DRIVEN.test(entry.animation.id))
        .map((entry) => Number(entry.opts.delay) + Number(entry.opts.duration)),
    );
    expect(end).toBeLessThanOrEqual(390);
    expect(parts.wheel.getAttribute("data-angle")).toBe("60");
  });

  it("slides the content the way the person is going, and turns the wheel back for a lower section", () => {
    const parts = scene();
    setAngle(parts.wheel, 45);
    const { list } = run(() => tab(parts, { from: 4, to: 3 }));
    expect(turnsOf(byId(list, "wheel"))).toEqual([45, 30]);
    expect(byId(list, "panel-out").keys).toEqual([
      { transform: "translateX(12px)", opacity: 0 },
    ]);
  });

  it("lifts the pawl clear before it turns the wheel back, and drops it once the wheel is home, with no click", () => {
    const parts = scene();
    setAngle(parts.wheel, 45);
    const { list } = run(() => tab(parts, { from: 3, to: 1 }));
    expectRows(list, [
      ["pawl", 0, 80, "out"],
      ["wheel", 0, 80, "linear"],
      ["wheel", 40, 180, "click"],
      ["wheel", 220, 180, "click"],
      ["pawl", 400, 60, "·"],
      ["wheel", 400, 60, "linear"],
      ["hub", 0, 160, "·"],
      ["out", 0, 120, "·"],
      ["in", 80, 160, "·"],
    ]);
    expect(turnsOf(list[0]!)).toEqual([0, CLEAR]);
    expect(turnsOf(list[3]!)).toEqual([30, 15]);
    expect(turnsOf(list[4]!)).toEqual([CLEAR, 0]);
    vi.advanceTimersByTime(460);
    expect(vi.mocked(play).mock.calls.map((call) => call[0])).toEqual(["tick"]);
  });

  it("does nothing for the section already shown", () => {
    const parts = scene();
    expect(run(() => tab(parts, { from: 2, to: 2 })).list).toEqual([]);
  });
});

describe("X2, X3 · the passkey wait", () => {
  it("creeps the wheel 5 degrees with the pawl riding up the tooth, and taps ten times 300 ms apart", () => {
    const parts = scene();
    const { list, got } = run(() => passkeyWait(parts));
    expect(list).toHaveLength(12);
    expectRows(list.slice(0, 3), [
      ["wheel", 0, 300, "out"],
      ["pawl", 0, 300, "linear"],
      ["pawl", 80, 80, "·"],
    ]);
    expect(rowsOf(list.slice(2)).map((row) => row[1])).toEqual([
      80, 380, 680, 980, 1280, 1580, 1880, 2180, 2480, 2780,
    ]);
    expect(turnsOf(list[0]!)).toEqual([0, 5]);
    expect(turnsOf(list[1]!).at(-1)).toBe(rideAt(5));
    expect(turnsOf(list[2]!)).toEqual([0, 2, 0]);
    expect(list[2]!.opts.composite).toBe("add");
    expect(got).toHaveLength(11);
    expect(parts.pawl.getAttribute("data-angle")).toBe(String(rideAt(5)));
  });

  it("eases the wheel back the 5 degrees it crept, quietly, the pawl riding down with it", () => {
    const parts = scene();
    passkeyWait(parts);
    vi.mocked(play).mockClear();
    const { list, got } = run(() => passkeyCancel(parts));
    expectRows(
      list,
      [
        ["wheel", 0, 200, "out"],
        ["pawl", 0, 200, "linear"],
      ],
      got,
    );
    expect(turnsOf(list[0]!)).toEqual([5, 0]);
    expect(turnsOf(list[1]!)[0]).toBeCloseTo(rideAt(5), 4);
    expect(turnsOf(list[1]!).at(-1)).toBe(0);
    vi.advanceTimersByTime(1000);
    expect(play).not.toHaveBeenCalled();
  });

  it("cuts the waiting taps at the pose they have reached when it is cancelled", () => {
    const parts = scene();
    const { list: waiting } = run(() => passkeyWait(parts));
    log.length = 0;
    run(() => passkeyCancel(parts));
    for (const entry of waiting) {
      const id = entry.animation.id;
      expect(entry.animation.committed, id).toBe(id === "tap" ? 0 : 1);
      expect(entry.animation.cancelled, id).toBe(1);
    }
    expect(log.slice(0, 2)).toEqual(["commit:wheel", "cancel:wheel"]);
  });
});

describe("X7 · the safety catch", () => {
  const RETRACTED = `translateX(${-EDGE_VIEW.pin.rod.travel}px)`;

  it("shows the pin end-on and slides the rod in over 180 ms on the click curve, and flips the hub", () => {
    const parts = scene();
    const { list, got } = run(() => catchIn(parts));
    expectRows(
      list,
      [
        ["pin", 0, 180, "click"],
        ["rod", 0, 180, "click"],
        ["hub", 0, 160, "·"],
      ],
      got,
    );
    expect(list[0]!.keys).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(list[1]!.keys).toEqual([
      { opacity: 0, transform: RETRACTED },
      { opacity: 1, transform: "translateX(0px)" },
    ]);
  });

  it("waits for the camera: the pin and the rod start after the glide it is given, the hub flips at once", () => {
    const parts = scene();
    const { list, got } = run(() => catchIn(parts, DUR.panMin));
    expectRows(
      list,
      [
        ["pin", DUR.panMin, 180, "click"],
        ["rod", DUR.panMin, 180, "click"],
        ["hub", 0, 160, "·"],
      ],
      got,
    );
  });

  it("cuts the waiting bars when the catch is left before the camera has arrived, so the pin and the rod never come back after the draw-out", () => {
    const parts = scene();
    const { list: waiting } = run(() => catchIn(parts, DUR.panMin));
    const held = waiting.filter(
      (entry) => entry.el === parts.pin || entry.el === parts.rod,
    );
    expect(held).toHaveLength(2);
    const { list: out } = run(() => catchOut(parts));
    for (const entry of held) {
      expect(entry.animation.committed, entry.animation.id).toBe(1);
      expect(entry.animation.cancelled, entry.animation.id).toBe(1);
    }
    expect(out.map((entry) => entry.animation.id)).toEqual(["pin", "rod"]);
    for (const entry of out) {
      expect(entry.animation.cancelled, entry.animation.id).toBe(0);
    }
  });

  it("draws the pin out and the rod back over 160 ms", () => {
    const parts = scene();
    const { list, got } = run(() => catchOut(parts));
    expectRows(
      list,
      [
        ["pin", 0, 160, "in"],
        ["rod", 0, 160, "in"],
      ],
      got,
    );
    expect(list[0]!.keys).toEqual([{ opacity: 0 }]);
    expect(list[1]!.keys).toEqual([{ opacity: 0, transform: RETRACTED }]);
  });

  it("moves only transform and opacity, once, and the rod only along x", () => {
    const parts = scene();
    for (const call of [catchIn, catchOut]) {
      const { list } = run(() => call(parts));
      for (const { keys, opts } of list) {
        for (const key of keys) {
          expect(
            Object.keys(key).filter(
              (name) =>
                !["opacity", "transform", "offset", "easing"].includes(name),
            ),
          ).toEqual([]);
        }
        expect(opts.iterations).toBe(1);
      }
      for (const key of list.find((each) => each.el === parts.rod)!.keys) {
        expect(String(key.transform)).toMatch(/^translateX\(-?[\d.]+px\)$/u);
      }
    }
  });
});

describe("tags", () => {
  function tag(word: string): HTMLElement {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<div data-name="tag" data-part="lockout" data-word="${word}"><svg data-name="string" data-part="string"></svg></div>`,
    );
    return document.querySelector<HTMLElement>('[data-name="tag"]')!;
  }

  it("draws the string in 120 ms, then swings a DANGER tag 14, minus 7, 3, 0 over 900 ms", () => {
    const hung = tag("DANGER");
    const { list, got } = run(() => hangTag(hung));
    expectRows(
      list,
      [
        ["string", 0, 120, "out"],
        ["tag", 120, 900, "linear"],
      ],
      got,
    );
    expect(turnsOf(list[1]!)).toEqual([14, -7, 3, 0]);
    expect(list[1]!.keys.every((frame) => frame.easing === EASE.draft)).toBe(
      true,
    );
    expect(list[0]!.keys).toEqual([
      { transform: "scaleY(0)" },
      { transform: "scaleY(1)" },
    ]);
  });

  it("swings a HOLD tag in 600 ms and a NOTICE tag in 900", () => {
    const hold = tag("HOLD");
    expect(run(() => hangTag(hold)).list[1]!.opts.duration).toBe(600);
    document.body.innerHTML = "";
    const notice = tag("NOTICE");
    expect(run(() => hangTag(notice)).list[1]!.opts.duration).toBe(900);
  });

  it("drops a tag 40 px in 240 ms, and lifts a HOLD tag away 30 px in 200", () => {
    const danger = tag("DANGER");
    const dropped = run(() => dropTag(danger));
    expectRows(dropped.list, [["tag", 0, 240, "in"]], dropped.got);
    expect(dropped.list[0]!.keys).toEqual([
      { transform: "translateY(40px)", opacity: 0 },
    ]);
    document.body.innerHTML = "";
    const hold = tag("HOLD");
    const lifted = run(() => dropTag(hold));
    expectRows(lifted.list, [["tag", 0, 200, "in"]]);
    expect(lifted.list[0]!.keys).toEqual([
      { transform: "translateY(-30px)", opacity: 0 },
    ]);
  });
});

describe("K2 · strike and fold", () => {
  function list(count: number, heights = 50) {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<ul>${Array.from(
        { length: count },
        (_, at) =>
          `<li data-name="row-${at}"><span data-name="line-${at}" data-part="strike"></span></li>`,
      ).join(
        "",
      )}<li data-name="after-1"></li><li data-name="after-2"></li></ul>`,
    );
    const rows = Array.from({ length: count }, (_, at) =>
      document.querySelector<HTMLElement>(`[data-name="row-${at}"]`)!,
    );
    for (const row of rows) {
      Object.defineProperty(row, "offsetHeight", { value: heights });
    }
    return rows;
  }

  it("strikes the row in 200 ms, then folds it in 220 while the rows below slide up", () => {
    const [row] = list(1, 40);
    const onFolded = vi.fn();
    const { list: started, got } = run(() => strikeFold(row!, { onFolded }));
    expectRows(
      started,
      [
        ["line-0", 0, 200, "out"],
        ["row-0", 200, 220, "in"],
        ["after-1", 200, 220, "in"],
        ["after-2", 200, 220, "in"],
      ],
      got,
    );
    expect(started[0]!.keys).toEqual([
      { transform: "scaleX(0)" },
      { transform: "scaleX(1)" },
    ]);
    expect(started[1]!.keys).toEqual([{ transform: "scaleY(0)", opacity: 0 }]);
    expect(started[2]!.keys).toEqual([{ transform: "translateY(-40px)" }]);
  });

  it("lets the caller take the row out before the rows below are put back, so the list never jumps", () => {
    const [row] = list(1);
    const onFolded = vi.fn(() => log.push("removed"));
    const { list: started } = run(() => strikeFold(row!, { onFolded }));
    log.length = 0;
    byId(started, "fold").animation.finish();
    expect(onFolded).toHaveBeenCalledTimes(1);
    const removed = log.indexOf("removed");
    expect(removed).toBeGreaterThan(-1);
    const slides = started.filter((entry) => entry.animation.id === "slide");
    expect(slides).toHaveLength(2);
    for (const slide of slides) {
      expect(slide.animation.committed).toBe(0);
      expect(slide.animation.cancelled).toBe(1);
    }
    expect(log.lastIndexOf("cancel:slide")).toBeGreaterThan(removed);
    expect(log.indexOf("cancel:slide")).toBeGreaterThan(removed);
  });

  it("strikes each other row 60 ms apart, taps the pawl once for each, and folds them all together", () => {
    const rows = list(3);
    const parts = scene();
    const { list: started } = run(() =>
      strikeFoldAll(rows, { pawl: parts.pawl }),
    );
    const lines = started.filter((entry) => entry.animation.id === "strike");
    expect(rowsOf(lines).map((row) => row.slice(1))).toEqual([
      [0, 200, "out"],
      [60, 200, "out"],
      [120, 200, "out"],
    ]);
    const folds = started.filter((entry) => entry.animation.id === "fold");
    expect(rowsOf(folds).map((row) => row.slice(1, 3))).toEqual([
      [320, 220],
      [320, 220],
      [320, 220],
    ]);
    const taps = started.filter((entry) => entry.animation.id === "tap");
    expect(rowsOf(taps).map((row) => row[1])).toEqual([0, 60, 120]);
    const slides = started.filter((entry) => entry.animation.id === "slide");
    expect(slides.map((entry) => entry.keys[0]!.transform)).toEqual([
      "translateY(-150px)",
      "translateY(-150px)",
    ]);
  });

  it("does nothing for no rows", () => {
    expect(strikeFoldAll([])).toEqual([]);
  });

  it("waits for a stamp that lands first, when told how long it takes", () => {
    const [row] = list(1, 40);
    const { list: started } = run(() => strikeFold(row!, { after: 160 }));
    expect(rowsOf(started).map((entry) => entry.slice(0, 3))).toEqual([
      ["line-0", 160, 200],
      ["row-0", 360, 220],
      ["after-1", 360, 220],
      ["after-2", 360, 220],
    ]);
  });

  it("puts the rows below back once for a fold that ran to its end, not again when its hold is let go", () => {
    const [row] = list(1, 40);
    const { list: started } = run(() =>
      strikeFold(row!, { onFolded: vi.fn() }),
    );
    const slide = byId(started, "slide").animation;
    byId(started, "fold").animation.finish();
    expect(slide.cancelled).toBe(1);
    const puts = log.filter((line) => line === "cancel:slide");
    expect(puts).toHaveLength(2);
  });
});

describe("K5 · the grinding cut", () => {
  it("drops the tooth 20 px as it fades in 400 ms, lets the pawl fall 8 degrees into the gap from 200, and pulls out to the whole sheet from 400", () => {
    const parts = scene();
    setAngle(parts.pawl, 4);
    document.documentElement.dataset.framing = "B";
    const { list, got } = run(() => grind(parts));
    expectRows(
      list,
      [
        ["chip", 0, 400, "in"],
        ["gap", 0, 400, "·"],
        ["pawl", 200, 200, "in"],
        ["wheel", 200, 200, "linear"],
        ["world", 400, 700, "draft"],
      ],
      got,
    );
    expect(byId(list, "tooth").keys).toEqual([
      { opacity: 1, transform: "translateY(0px)" },
      { opacity: 0, transform: "translateY(20px)" },
    ]);
    expect(byId(list, "gap").keys).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(turnsOf(byId(list, "pawl"))).toEqual([4, -8]);
    expect(parts.pawl.getAttribute("data-angle")).toBe("-8");
    expect(document.documentElement.dataset.framing).toBe("WHOLE");
  });

  it("falls into the gap from a lifted pawl, the wheel at a seat first", () => {
    const parts = scene();
    setAngle(parts.pawl, 24);
    setAngle(parts.wheel, 64);
    document.documentElement.dataset.framing = "B";
    const { list } = run(() => grind(parts));
    expect(turnsOf(byId(list, "wheel"))).toEqual([64, 60]);
    expect(turnsOf(byId(list, "pawl"))).toEqual([24, -8]);
    expect(Number(byId(list, "pawl").opts.delay)).toBeGreaterThanOrEqual(180);
  });

  it("mends the tooth when the sheet starts over: nothing running, nothing left written", () => {
    const parts = scene();
    document.documentElement.dataset.framing = "B";
    const { list } = run(() => grind(parts));
    const chip = parts.chip!;
    const gap = parts.gap!;
    chip.style.opacity = "0";
    chip.style.transform = "translateY(20px)";
    gap.style.opacity = "1";
    mend(parts);
    for (const piece of [chip, gap]) {
      expect(piece.style.opacity).toBe("");
      expect(piece.style.transform).toBe("");
    }
    expect(byId(list, "tooth").animation.cancelled).toBe(1);
    expect(byId(list, "gap").animation.cancelled).toBe(1);
  });

  it("mends nothing on a page that draws no tooth", () => {
    const parts = scene();
    document.querySelector('[data-part="chip"]')!.remove();
    document.querySelector('[data-part="gap"]')!.remove();
    expect(() => mend(parts)).not.toThrow();
  });

  it("still pulls out when the page draws no tooth to lose", () => {
    const parts = scene();
    document.querySelector('[data-part="chip"]')!.remove();
    document.querySelector('[data-part="gap"]')!.remove();
    document.documentElement.dataset.framing = "B";
    const { list } = run(() => grind(parts));
    expect(rowsOf(list).map((entry) => entry[0])).toEqual(["pawl", "world"]);
  });
});

describe("L3 · the key slips", () => {
  it("lifts the pawl 10 degrees and lets it fall back in 300 ms, flips the hub and swaps the panels", () => {
    const parts = scene();
    const { list, got } = run(() => loose(parts));
    expectRows(
      list,
      [
        ["pawl", 0, 300, "·"],
        ["wheel", 0, 300, "linear"],
        ["hub", 140, 160, "·"],
        ["out", 0, 120, "·"],
        ["in", 80, 160, "·"],
      ],
      got,
    );
    expect(turnsOf(list[0]!)).toEqual([0, 10, 0]);
    expect(play).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(play).not.toHaveBeenCalled();
  });

  it("starts only the pawl's lift later when it is told to wait, and the pawl's yield with it", () => {
    const parts = scene();
    const { list, got } = run(() => loose(parts, 160));
    expectRows(
      list,
      [
        ["pawl", 160, 300, "·"],
        ["wheel", 160, 300, "linear"],
        ["hub", 140, 160, "·"],
        ["out", 0, 120, "·"],
        ["in", 80, 160, "·"],
      ],
      got,
    );
    expect(turnsOf(list[0]!)).toEqual([0, 10, 0]);
  });
});

describe("a stamp", () => {
  it("lands in 220 ms on the click curve, from 1.35 times and 4 degrees off, with a thud", () => {
    const parts = scene();
    const { list, got } = run(() => stampIn(parts.stamp!));
    expectRows(list, [["stamp", 0, 220, "click"]], got);
    expect(list[0]!.keys).toEqual([
      { opacity: 0, transform: "scale(1.35) rotate(-4deg)" },
      { transform: "scale(1) rotate(0deg)" },
    ]);
    vi.advanceTimersByTime(120);
    expect(play).toHaveBeenCalledExactlyOnceWith("thud");
  });

  it("lands later when it is told to", () => {
    const parts = scene();
    const { list } = run(() => stampIn(parts.stamp!, 360));
    expect(rowsOf(list)[0]!.slice(1)).toEqual([360, 220, "click"]);
  });

  it("lands in the time it is given, as the small one on a row does", () => {
    const parts = scene();
    const { list } = run(() => stampIn(parts.stamp!, 0, 160));
    expect(rowsOf(list)[0]!.slice(1)).toEqual([0, 160, "click"]);
  });
});

describe("S6 · wind", () => {
  it("lays the whole wind down at once: one wheel animation of eight teeth, each on the click curve", () => {
    const parts = scene();
    setAngle(parts.wheel, 15);
    const hashing = wind(parts);
    const wheel = made.find((entry) => entry.el === parts.wheel)!;
    expect(made.filter((entry) => entry.animation.id === "wheel")).toHaveLength(
      1,
    );
    expect(wheel.opts.duration).toBe(8 * 220);
    expect(wheel.opts.delay).toBe(0);
    expect(wheel.opts.iterations ?? 1).toBe(1);
    const turns = turnsOf(wheel);
    expect(turns[0]).toBe(15);
    expect(turns.at(-1)).toBe(15 + 8 * 15);
    expect(
      wheel.keys.filter((frame) => frame.easing === EASE.click),
    ).toHaveLength(8);
    expect(wheel.keys.map((frame) => frame.offset)).toEqual([
      ...Array.from({ length: 8 }, (_, at) => [
        (at * 220) / 1760,
        (at * 220 + 180) / 1760,
      ]).flat(),
      1,
    ]);
    expect(parts.wheel.getAttribute("data-angle")).toBe("135");
    hashing.stop();
  });

  it("rides the pawl over the eight teeth in the same span, falling into each gap as the next tooth starts", () => {
    const parts = scene();
    const hashing = wind(parts);
    const pawl = made.filter((entry) => entry.el === parts.pawl);
    expect(pawl.map((entry) => entry.animation.id)).toEqual([
      "wheel-ride",
      "wheel-fall",
    ]);
    expect(rowsOf(pawl)).toEqual([
      ["pawl", 0, 1760, "linear"],
      ["pawl", 1760, 60, "linear"],
    ]);
    const ride = turnsOf(pawl[0]!);
    const offsets = pawl[0]!.keys.map((frame) => Number(frame.offset));
    const falls = dropsOf(ride).map((at) => Math.round(offsets[at]! * 1760));
    expect(falls).toHaveLength(7);
    falls.forEach((at, step) => {
      expect(at).toBeGreaterThan((step + 1) * 220);
      expect(at).toBeLessThan((step + 1) * 220 + 40);
    });
    expect(Math.max(...ride)).toBe(NOSE_CLEAR);
    expect(turnsOf(pawl[1]!).at(-1)).toBe(0);
    hashing.stop();
  });

  it("starts nothing on the main thread's timers but the hub's count, and plays no sound", () => {
    const parts = scene();
    const hashing = wind(parts);
    vi.advanceTimersByTime(5000);
    hashing.stop();
    expect(play).not.toHaveBeenCalled();
    expect(made.map((entry) => entry.animation.id)).toEqual([
      "wheel",
      "wheel-ride",
      "wheel-fall",
      "wheel-fall-yield",
      "wheel",
    ]);
  });

  it("counts the teeth for the hub from the clock, from one, and no further than eight", () => {
    const parts = scene();
    const onStep = vi.fn();
    const hashing = wind(parts, { onStep });
    expect(onStep).toHaveBeenCalledExactlyOnceWith(1);
    vi.advanceTimersByTime(220);
    expect(onStep).toHaveBeenLastCalledWith(2);
    vi.advanceTimersByTime(440);
    expect(onStep).toHaveBeenLastCalledWith(4);
    vi.advanceTimersByTime(20_000);
    expect(onStep).toHaveBeenLastCalledWith(8);
    hashing.stop();
    const calls = onStep.mock.calls.length;
    vi.advanceTimersByTime(5000);
    expect(onStep).toHaveBeenCalledTimes(calls);
  });

  it("is ready when both animations are started, and after a short wait when no frame ever comes", async () => {
    vi.useRealTimers();
    const lay = Element.prototype.animate;
    let late = (): Promise<void> =>
      new Promise((resolve) => setTimeout(resolve, 30));
    Element.prototype.animate = function animate(
      this: Element,
      ...args: Parameters<typeof lay>
    ): Animation {
      const made = lay.apply(this, args) as unknown as { ready: Promise<void> };
      made.ready = late();
      return made as unknown as Animation;
    };
    const parts = scene();
    const begun = Date.now();
    const hashing = wind(parts);
    await hashing.ready;
    expect(Date.now() - begun).toBeGreaterThanOrEqual(25);
    expect(Date.now() - begun).toBeLessThan(110);
    hashing.stop();
    late = () => new Promise<void>(() => undefined);
    const hidden = wind(scene());
    const waited = Date.now();
    await hidden.ready;
    expect(Date.now() - waited).toBeGreaterThanOrEqual(110);
    expect(Date.now() - waited).toBeLessThan(1000);
    hidden.stop();
  });

  it("is cut at the answer where the wheel is, and goes on to the next tooth edge rather than stopping between", () => {
    const parts = scene();
    setAngle(parts.wheel, 15);
    const hashing = wind(parts);
    const wheel = made.find((entry) => entry.el === parts.wheel)!;
    const before = made.length;
    wheel.animation.pose = "rotate(38deg)";
    const turned = hashing.stop();
    expect(wheel.animation.committed).toBe(1);
    expect(wheel.animation.cancelled).toBe(1);
    expect(turned).toBe(2);
    const settle = made
      .slice(before)
      .find((entry) => entry.el === parts.wheel)!;
    expect(turnsOf(settle)).toEqual([38, 45]);
    expect(parts.wheel.getAttribute("data-angle")).toBe("45");
    expect(Number(settle.opts.duration)).toBeGreaterThan(0);
    expect(Number(settle.opts.duration)).toBeLessThanOrEqual(220);
  });

  it("rides the pawl on from the tooth the cut finds it on and lets it fall at the edge", () => {
    const parts = scene();
    setAngle(parts.wheel, 15);
    const hashing = wind(parts);
    const [wheel, ride] = made;
    const before = made.length;
    wheel!.animation.pose = "rotate(38deg)";
    ride!.animation.pose = `rotate(${rideAt(8)}deg)`;
    hashing.stop();
    expect(ride!.animation.committed).toBe(1);
    expect(ride!.animation.cancelled).toBe(1);
    const after = made
      .slice(before)
      .filter((entry) => entry.el === parts.pawl)
      .map(turnsOf);
    expect(after[0]![0]).toBeCloseTo(rideAt(8), 9);
    expect(after[0]!.at(-1)).toBe(NOSE_CLEAR);
    expect(after[1]!.at(-1)).toBe(0);
    expect(parts.pawl.getAttribute("data-angle")).toBe("0");
  });

  it("only settles in a millisecond when the cut finds the wheel on a tooth edge", () => {
    const parts = scene();
    setAngle(parts.wheel, 15);
    const hashing = wind(parts);
    const wheel = made.find((entry) => entry.el === parts.wheel)!;
    const before = made.length;
    wheel.animation.pose = "rotate(45deg)";
    expect(hashing.stop()).toBe(2);
    const settle = made
      .slice(before)
      .filter((entry) => entry.animation.id === "wheel");
    expect(rowsOf(settle)).toEqual([["wheel", 0, 1, EASE_NAME[EASE.click]]]);
    expect(turnsOf(settle[0]!)).toEqual([45, 45]);
    expect(parts.wheel.getAttribute("data-angle")).toBe("45");
  });

  it("turns no more than eight teeth if the hashing outlasts the wind, and says so", () => {
    const parts = scene();
    const hashing = wind(parts);
    const wheel = made.find((entry) => entry.el === parts.wheel)!;
    wheel.animation.finish();
    expect(hashing.stop()).toBe(8);
    expect(parts.wheel.getAttribute("data-angle")).toBe("120");
  });

  it("can be cut before it turned at all, and leaves the wheel where it was", () => {
    const parts = scene();
    setAngle(parts.wheel, 30);
    const hashing = wind(parts);
    const wheel = made.find((entry) => entry.el === parts.wheel)!;
    wheel.animation.pose = "rotate(30deg)";
    expect(hashing.stop()).toBe(0);
    expect(parts.wheel.getAttribute("data-angle")).toBe("30");
  });
});

describe("the wheel", () => {
  it("accumulates: each tooth starts where the last one stopped, and the angle is kept on the element", () => {
    const parts = scene();
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    for (const entry of first.list) entry.animation.finish();
    const second = run(() => tooth(parts, { from: 2, to: 3 }));
    expect(turnsOf(byId(second.list, "wheel"))).toEqual([15, 30]);
    expect(parts.wheel.getAttribute("data-angle")).toBe("30");
  });

  it("starts from the pose it was cut at when a new step comes mid-turn, and still ends on the next tooth", () => {
    const parts = scene();
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    byId(first.list, "wheel").animation.pose = "rotate(7deg)";
    const second = run(() => tooth(parts, { from: 2, to: 3 }));
    expect(turnsOf(byId(second.list, "wheel"))).toEqual([7, 30]);
    const cut = byId(first.list, "wheel").animation;
    expect(cut.committed).toBe(1);
    expect(cut.cancelled).toBe(1);
    expect(log.indexOf("commit:wheel")).toBeLessThan(
      log.indexOf("cancel:wheel"),
    );
  });

  it("unwraps the pose a matrix gives to the turn it is on", () => {
    const parts = scene();
    setAngle(parts.wheel, 375);
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    byId(first.list, "wheel").animation.pose =
      "matrix(0.984808, 0.173648, -0.173648, 0.984808, 0, 0)";
    const second = run(() => tooth(parts, { from: 2, to: 3 }));
    const [from, to] = turnsOf(byId(second.list, "wheel"));
    expect(from).toBeCloseTo(370, 3);
    expect(to).toBe(405);
  });

  it("reads a first angle from the rotation the page drew it at", () => {
    const parts = scene();
    parts.wheel.setAttribute("style", "transform: rotate(30deg)");
    const { list } = run(() => tooth(parts, { from: 3, to: 4 }));
    expect(turnsOf(byId(list, "wheel"))).toEqual([30, 45]);
  });

  it("is set to an angle without a move", () => {
    const parts = scene();
    setAngle(parts.wheel, 60);
    expect(parts.wheel.getAttribute("data-angle")).toBe("60");
    expect((parts.wheel as HTMLElement).style.transform).toBe("rotate(60deg)");
    expect(made).toHaveLength(0);
  });

  it("reads a rotation or a matrix, and nothing else", () => {
    expect(degreesOf("rotate(-12.5deg)")).toBe(-12.5);
    expect(degreesOf("matrix(0, 1, -1, 0, 0, 0)")).toBe(90);
    expect(degreesOf("none")).toBeUndefined();
    expect(degreesOf("")).toBeUndefined();
  });
});

describe("every motion", () => {
  function everything(): Recorded[] {
    const parts = scene();
    const hung = document.createElement("div");
    hung.setAttribute("data-word", "NOTICE");
    document.body.append(hung);
    const [row] = [document.createElement("li")];
    document.body.append(row!);
    const before = made.length;
    tooth(parts, { from: 1, to: 2 });
    pushIn(parts);
    pullBack(parts);
    digit(parts, 5);
    backspace(parts);
    pasteWind(parts);
    engage(parts);
    engage(parts, { passkey: true });
    slip(parts, [parts["cell-0"]!]);
    leave(parts);
    consent(parts);
    release(parts);
    grind(parts);
    loose(parts);
    tab(parts, { from: 1, to: 3 });
    passkeyWait(parts);
    passkeyCancel(parts);
    catchIn(parts);
    catchOut(parts);
    hangTag(hung);
    dropTag(hung);
    strikeFold(row!);
    stampIn(parts.stamp!);
    wind(parts).stop();
    freeIn(parts.banner!);
    takenIn(parts.cloud!, parts.delta!);
    cutTooth(parts["tooth-1"]!);
    emptyTooth(parts["tooth-1"]!);
    rackIn(parts);
    sign(parts);
    lower(parts);
    return made.slice(before);
  }

  it("animates transform and opacity only", () => {
    for (const entry of everything()) {
      for (const frame of entry.keys) {
        const properties = Object.keys(frame).filter(
          (name) => !["offset", "easing", "composite"].includes(name),
        );
        for (const name of properties) {
          expect(
            ["transform", "opacity"],
            `${entry.animation.id}: ${name}`,
          ).toContain(name);
        }
      }
    }
  });

  it("plays each bar once and holds its ends", () => {
    for (const entry of everything()) {
      expect(entry.opts.iterations ?? 1).toBe(1);
      expect(["both", "forwards"]).toContain(entry.opts.fill);
      expect(entry.opts.duration).toBeGreaterThan(0);
    }
  });

  it("takes every easing from the tokens, or runs straight", () => {
    const allowed = new Set<string>([...Object.values(EASE), "linear"]);
    for (const entry of everything()) {
      expect(allowed.has(String(entry.opts.easing))).toBe(true);
    }
  });

  it("releases a bar's hold when it finishes, writing its end pose first", () => {
    const parts = scene();
    const { list } = run(() => tooth(parts, { from: 1, to: 2 }));
    const into = byId(list, "panel-in").animation;
    into.finish();
    expect(into.committed).toBe(1);
    expect(into.cancelled).toBe(1);
    expect(log.indexOf("commit:panel-in")).toBeLessThan(
      log.indexOf("cancel:panel-in"),
    );
  });

  it("never writes the end pose of the panel that is leaving, which is already hidden and cannot be rendered", () => {
    const parts = scene();
    const { list } = run(() => tooth(parts, { from: 1, to: 2 }));
    const out = byId(list, "panel-out");
    out.animation.failCommit = true;
    expect(() => out.animation.finish()).not.toThrow();
    expect(out.animation.committed).toBe(0);
    expect(out.animation.cancelled).toBe(1);
  });

  it("does not write the end pose of an element that has left the page", () => {
    const parts = scene();
    const { list } = run(() => tooth(parts, { from: 1, to: 2 }));
    const out = byId(list, "panel-out");
    out.el.remove();
    out.animation.finish();
    expect(out.animation.committed).toBe(0);
    expect(out.animation.cancelled).toBe(1);
  });

  it("cuts a running step at its current pose when another begins, never snapping it", () => {
    const parts = scene();
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    const second = run(() => tooth(parts, { from: 2, to: 3 }));
    for (const id of ["hub", "panel-in"]) {
      const cut = byId(first.list, id).animation;
      expect(cut.committed, id).toBe(1);
      expect(cut.cancelled, id).toBe(1);
    }
    expect(second.list.length).toBeGreaterThan(0);
  });
});

describe("the safety pin", () => {
  it("is the one the parts hand over, and a missing one is an error", () => {
    const parts = scene();
    const other = document.createElement("div");
    other.setAttribute("data-name", "other-pin");
    document.body.append(other);
    const { list } = run(() => catchIn({ ...parts, pin: other }));
    expect(list[0]!.el).toBe(other);
    const { list: out } = run(() => catchOut({ ...parts, pin: other }));
    expect(out[0]!.el).toBe(other);
    expect(() => catchIn({ ...parts, pin: null })).toThrow(/pin/u);
    expect(() => catchOut({ ...parts, pin: undefined })).toThrow(/pin/u);
    expect(() => catchIn({ ...parts, rod: null })).toThrow(/rod/u);
    expect(() => catchOut({ ...parts, rod: undefined })).toThrow(/rod/u);
  });
});

describe("a step that follows another", () => {
  it("settles by its own time, not by a wait it cut", () => {
    const parts = scene();
    passkeyWait(parts);
    const waited = settledIn();
    expect(waited).toBeGreaterThan(2000);
    engage(parts);
    expect(settledIn()).toBeLessThan(1000);
    expect(settledIn()).toBeGreaterThan(0);
  });

  it("lands the panels and hub it does not animate, instead of freezing them half way", () => {
    const parts = scene();
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    const panelIn = byId(first.list, "panel-in").animation;
    const panelOut = byId(first.list, "panel-out").animation;
    const hub = byId(first.list, "hub").animation;
    panelIn.pose = "translateX(5px)";
    hub.pose = "perspective(240px) rotateX(40deg)";
    const cells = [0, 1, 2, 3, 4, 5].map((at) => parts[`cell-${at}`]!);
    run(() => slip(parts, cells));
    for (const held of [panelIn, panelOut, hub]) {
      expect(held.finished).toBe(1);
    }
    expect((parts.panelIn as HTMLElement).style.transform).toBe(
      "translateX(0px)",
    );
    expect((parts.hub as HTMLElement).style.transform).toBe(
      "perspective(240px) rotateX(0deg)",
    );
  });

  it("lands them for each motion that does not animate them, and cuts the ones it does", () => {
    const notTouching: [string, (parts: MotionParts) => Animation[]][] = [
      ["slip", (parts) => slip(parts, [])],
      ["passkeyWait", passkeyWait],
      ["passkeyCancel", passkeyCancel],
    ];
    for (const [name, call] of notTouching) {
      const parts = scene();
      const first = run(() => tooth(parts, { from: 1, to: 2 }));
      run(() => call(parts));
      for (const id of ["hub", "panel-in", "panel-out"]) {
        expect(byId(first.list, id).animation.finished, `${name} ${id}`).toBe(
          1,
        );
      }
    }
    for (const [name, call, untouched] of [
      [
        "engage",
        (parts: MotionParts) => engage(parts),
        ["panel-in", "panel-out"],
      ],
      ["release", release, ["panel-in", "panel-out"]],
      ["catchIn", catchIn, ["panel-in", "panel-out"]],
      ["leave", leave, ["panel-out", "hub"]],
    ] as const) {
      const parts = scene();
      const first = run(() => tooth(parts, { from: 1, to: 2 }));
      run(() => call(parts));
      for (const id of untouched) {
        expect(byId(first.list, id).animation.finished, `${name} ${id}`).toBe(
          1,
        );
      }
    }
    const parts = scene();
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    run(() => engage(parts));
    const hub = byId(first.list, "hub").animation;
    expect(hub.finished).toBe(0);
    expect(hub.committed).toBe(1);
    expect(hub.cancelled).toBe(1);
  });

  it("does not stop a digit typed during a step from running it to the end", () => {
    const parts = scene();
    const first = run(() => pushIn(parts));
    run(() => digit(parts, 0));
    for (const id of ["panel-in", "panel-out", "hub"]) {
      const held = byId(first.list, id).animation;
      expect(held.finished, id).toBe(0);
      expect(held.cancelled, id).toBe(0);
    }
  });

  it("flips the hub on from the pose it was cut at, not from flat", () => {
    const parts = scene();
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    byId(first.list, "hub").animation.pose =
      "perspective(240px) rotateX(40deg)";
    const second = run(() => tooth(parts, { from: 2, to: 3 }));
    expect(
      byId(second.list, "hub").keys.map((frame) => frame.transform),
    ).toEqual([
      "perspective(240px) rotateX(40deg)",
      "perspective(240px) rotateX(90deg)",
      "perspective(240px) rotateX(0deg)",
    ]);
  });

  it("lets the browser start the flip when it cannot read the pose it was cut at", () => {
    const parts = scene();
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    byId(first.list, "hub").animation.pose =
      "matrix3d(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1)";
    const second = run(() => tooth(parts, { from: 2, to: 3 }));
    const flipped = byId(second.list, "hub");
    expect(flipped.keys.map((frame) => frame.transform)).toEqual([
      "perspective(240px) rotateX(90deg)",
      "perspective(240px) rotateX(0deg)",
    ]);
  });
});

describe("a bar whose element the browser cannot render", () => {
  it("is cancelled quietly when it finishes after a later step hid its panel", () => {
    const parts = scene();
    const { list } = run(() => tooth(parts, { from: 1, to: 2 }));
    const into = byId(list, "panel-in");
    into.animation.unrendered = true;
    expect(() => into.animation.finish()).not.toThrow();
    expect(into.animation.cancelled).toBe(1);
  });

  it("is cancelled with all the others when a new step cuts it, and nothing is reported", () => {
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    const parts = scene();
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    byId(first.list, "panel-in").animation.unrendered = true;
    byId(first.list, "hub").animation.unrendered = true;
    run(() => tooth(parts, { from: 2, to: 3 }));
    for (const id of ["hub", "panel-in", "panel-out"]) {
      expect(byId(first.list, id).animation.cancelled, id).toBe(1);
    }
    expect(reported).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("a bar that cannot write its end pose", () => {
  it("is still cancelled when it finishes, and the failure is not hidden", () => {
    const parts = scene();
    const { list } = run(() => tooth(parts, { from: 1, to: 2 }));
    const into = byId(list, "panel-in");
    into.animation.failCommit = true;
    expect(() => into.animation.finish()).toThrow("not rendered");
    expect(into.animation.cancelled).toBe(1);
  });

  it("is cancelled with all the others when a new step cuts it, and the failure is reported", () => {
    const reported = vi.fn();
    vi.stubGlobal("reportError", reported);
    const parts = scene();
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    byId(first.list, "panel-in").animation.failCommit = true;
    byId(first.list, "hub").animation.failCommit = true;
    const second = run(() => tooth(parts, { from: 2, to: 3 }));
    expect(second.list.length).toBeGreaterThan(0);
    for (const id of [
      "wheel-ride",
      "wheel-fall",
      "wheel",
      "hub",
      "panel-in",
      "panel-out",
    ]) {
      expect(byId(first.list, id).animation.cancelled, id).toBe(1);
    }
    expect(reported).toHaveBeenCalledTimes(2);
    vi.unstubAllGlobals();
  });
});

describe("sounds of a motion that was cut", () => {
  it("are not played after the next step has taken over", () => {
    const parts = scene();
    run(() => tooth(parts, { from: 1, to: 2 }));
    vi.advanceTimersByTime(100);
    run(() => tooth(parts, { from: 2, to: 3 }));
    vi.advanceTimersByTime(1000);
    expect(play).toHaveBeenCalledExactlyOnceWith("tick");
  });

  it("are not played after a wheel that was cut", () => {
    const parts = scene();
    run(() => release(parts));
    vi.advanceTimersByTime(30);
    run(() => tooth(parts, { from: 1, to: 2 }));
    vi.advanceTimersByTime(1000);
    expect(play).not.toHaveBeenCalledWith("whirr");
  });
});

describe("rows that are cut half way", () => {
  it("put the rows below back when the fold is cancelled, and never call the caller", () => {
    document.body.insertAdjacentHTML(
      "beforeend",
      `<ul><li data-name="r"><span data-part="strike"></span></li><li data-name="b1"></li></ul>`,
    );
    const row = document.querySelector<HTMLElement>('[data-name="r"]')!;
    Object.defineProperty(row, "offsetHeight", { value: 30 });
    const onFolded = vi.fn();
    const { list } = run(() => strikeFold(row, { onFolded }));
    const slide = byId(list, "slide").animation;
    byId(list, "fold").animation.cancel();
    expect(slide.cancelled).toBe(1);
    expect(slide.committed).toBe(0);
    expect(onFolded).not.toHaveBeenCalled();
  });
});

describe("the clock of a launch", () => {
  let ticks = 0;

  beforeEach(() => {
    ticks = 0;
    vi.spyOn(performance, "now").mockImplementation(() => (ticks += 5));
    begin();
  });

  afterEach(() => {
    vi.mocked(performance.now).mockRestore();
  });

  it("is one reading for every bar made in one task, and a new one in the next task", () => {
    const first = taskNow();
    expect(taskNow()).toBe(first);
    expect(taskNow()).toBe(first);
    vi.advanceTimersByTime(1);
    expect(taskNow()).toBeGreaterThan(first);
  });

  it("stamps every bar a task makes, and one timer ends the task", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const keys = [{ opacity: 0 }, { opacity: 1 }];
    for (const id of ["egg-a", "egg-b", "egg-c"]) {
      bar(el, keys, [0, 100], "linear", { id });
    }
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("starts every step on a new reading", () => {
    const first = taskNow();
    begin();
    expect(taskNow()).toBeGreaterThan(first);
  });

  it("is not kept when the clock starts over", () => {
    const first = taskNow();
    ticks = -50;
    expect(taskNow()).toBeLessThan(first);
  });
});

describe("the fill of each bar", () => {
  const motions: [
    string,
    (parts: Scene) => Animation[],
    ((parts: Scene) => Animation[])?,
  ][] = [
    ["tooth", (parts) => tooth(parts, { from: 1, to: 2 })],
    ["tooth back", (parts) => tooth(parts, { from: 2, to: 1 })],
    ["pushIn", pushIn],
    ["pullBack", pullBack],
    ["digit", (parts) => digit(parts, 5)],
    ["backspace", backspace],
    ["pasteWind", pasteWind],
    ["engage", (parts) => engage(parts)],
    ["engage by passkey", (parts) => engage(parts, { passkey: true })],
    ["slip", (parts) => slip(parts, [parts["cell-0"]!, parts["cell-1"]!])],
    ["leave", leave],
    ["consent", consent],
    ["release", release],
    ["grind", grind],
    ["loose", loose],
    ["tab", (parts) => tab(parts, { from: 1, to: 3 })],
    ["passkeyWait", passkeyWait],
    ["passkeyCancel", passkeyCancel, passkeyWait],
    ["catchIn", catchIn],
    ["catchOut", catchOut],
    ["stampIn", (parts) => stampIn(parts.stamp!)],
    [
      "strikeFoldAll",
      (parts) => {
        document.body.insertAdjacentHTML(
          "beforeend",
          `<ul><li><span data-part="strike"></span></li><li><span data-part="strike"></span></li><li></li></ul>`,
        );
        const rows = [...document.querySelectorAll<HTMLElement>("ul li")].slice(
          0,
          2,
        );
        return strikeFoldAll(rows, { pawl: parts.pawl });
      },
    ],
    [
      "wind",
      (parts) => {
        const before = made.length;
        const hashing = wind(parts);
        const laid = made.slice(before).map((entry) => entry.animation);
        hashing.stop();
        return laid as unknown as Animation[];
      },
    ],
  ];

  for (const [name, call, setup] of motions) {
    it(`${name}: the first bar of an element holds its start, every later one only its end`, () => {
      const parts = scene();
      setup?.(parts);
      const restOf = (el: Element): number =>
        Number(el.getAttribute("data-angle") ?? 0);
      const rest = new Map<Element, number>([
        [parts.wheel, restOf(parts.wheel)],
        [parts.pawl, restOf(parts.pawl)],
      ]);
      const { list } = run(() => call(parts));
      const seen = new Map<Element, number>();
      expect(list.length).toBeGreaterThan(0);
      for (const entry of list) {
        const before = seen.get(entry.el) ?? 0;
        seen.set(entry.el, before + 1);
        const where = `${entry.animation.id} on ${entry.el.getAttribute("data-name")}`;
        if (before > 0) expect(entry.opts.fill, where).toBe("forwards");
        const start = rest.get(entry.el);
        if (start !== undefined && entry.opts.fill === "both") {
          expect(
            degreesOf(String(entry.keys[0]!.transform)),
            where,
          ).toBeCloseTo(start, 4);
        }
      }
    });
  }

  it("holds nothing of the pawl's fall into the last gap before it starts", () => {
    const parts = scene();
    const { list } = run(() => engage(parts, { passkey: true }));
    expect(byId(list, "wheel-fall").opts.fill).toBe("forwards");
    expect(byId(list, "wheel-fall-yield").opts.fill).toBe("forwards");
  });

  it("holds nothing of the focus mark before it starts", () => {
    const parts = scene();
    const { list } = run(() => pushIn(parts));
    expect(byId(list, "focus").opts.fill).toBe("forwards");
  });
});

describe("pushIn, which carries the tooth advance of T1", () => {
  it("needs no tooth() beside it: the hub and rack bars are its own", () => {
    const parts = scene();
    const { list } = run(() => pushIn(parts));
    const hub = byId(list, "hub");
    expect(rowsOf([hub])[0]!.slice(1)).toEqual([140, 160, "linear"]);
    const rack = byId(list, "rack");
    expect(rowsOf([rack])[0]!.slice(0, 3)).toEqual(["tooth-1", 240, 140]);
    expect(rack.keys).toEqual([
      { transform: "scale(.6)" },
      { transform: "scale(1)" },
    ]);
  });

  it("empties the next tooth on the way back", () => {
    const parts = scene();
    const { list } = run(() => pullBack(parts));
    const rack = byId(list, "rack");
    expect(rack.el).toBe(parts["tooth-2"]);
    expect(rack.keys.map((frame) => frame.transform)).toEqual([
      "scale(1)",
      "scale(.6)",
      "scale(1)",
    ]);
  });
});

describe("degreesOf", () => {
  it("reads exponent notation", () => {
    expect(degreesOf("rotate(1.5e-7deg)")).toBeCloseTo(1.5e-7, 12);
    expect(degreesOf("rotate(-2E1deg)")).toBeUndefined();
    expect(degreesOf("matrix(1, 1.2e-7, -1.2e-7, 1, 0, 0)")).toBeCloseTo(
      (1.2e-7 * 180) / Math.PI,
      9,
    );
    expect(degreesOf("rotate(.5deg)")).toBe(0.5);
  });
});

describe("the pawl's two states", () => {
  it("lifts the pawl clear in 240 ms, the wheel giving under the nose, and drops nothing", () => {
    const parts = scene();
    const { list, got } = run(() => raise(parts));
    expectRows(
      list,
      [
        ["pawl", 0, 240, "out"],
        ["wheel", 0, 240, "linear"],
      ],
      got,
    );
    expect(turnsOf(list[0]!)).toEqual([0, 24]);
    expect(list[1]!.opts.composite).toBe("add");
    expect(turnsOf(list[1]!).at(-1)).toBeCloseTo(0, 9);
  });

  it("waits for the pin when it is told to", () => {
    const parts = scene();
    const { list } = run(() => raise(parts, 160));
    expect(list[0]!.opts.delay).toBe(160);
  });

  it.each([
    [7, 0],
    [8, 0],
    [30, 30],
    [-38, -45],
    [371, 360],
  ])(
    "seats a wheel left at %i degrees at %i, the tooth that comes next on its way left, before the pawl falls",
    (at, to) => {
      const parts = scene();
      setAngle(parts.pawl, 24);
      setAngle(parts.wheel, at);
      const { list } = run(() => lower(parts));
      const wheel = byId(list, "wheel");
      const pawl = byId(list, "pawl");
      expect(turnsOf(wheel)).toEqual([at, to]);
      expect(turnsOf(pawl)).toEqual([24, 0]);
      expect(Number(pawl.opts.delay)).toBeGreaterThanOrEqual(
        Number(wheel.opts.delay) + Number(wheel.opts.duration),
      );
    },
  );

  it("does nothing to a pawl that is down", () => {
    const parts = scene();
    expect(run(() => lower(parts)).list).toEqual([]);
  });
});

describe("S8 · the name check", () => {
  it("fades the free hint in over 120 ms", () => {
    const parts = scene();
    const { list, got } = run(() => freeIn(parts.banner!));
    expectRows(list, [["banner", 0, 120, "·"]], got);
    expect(list[0]!.keys).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  });

  it("draws the cloud, then pops its delta, for a name that is taken", () => {
    const parts = scene();
    const { list, got } = run(() => takenIn(parts.cloud!, parts.delta!));
    expectRows(
      list,
      [
        ["cloud", 60, 140, "out"],
        ["delta", 160, 180, "click"],
      ],
      got,
    );
    expect(list[0]!.keys).toEqual([
      { opacity: 0, transform: "scale(.96)" },
      { opacity: 1, transform: "scale(1)" },
    ]);
  });

  it("fades the new rack in over 120 ms when the sign-in turns into the new key", () => {
    const parts = scene();
    const { list, got } = run(() => rackIn(parts));
    expectRows(list, [["rack", 0, 120, "·"]], got);
    expect(list[0]!.keys).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  });

  it("has no rack to fade when the page draws none", () => {
    const parts = scene();
    parts.rack = null;
    expect(run(() => rackIn(parts)).list).toHaveLength(0);
  });
});

describe("S9 · a tooth for each character", () => {
  it("fills a tooth from .6 to full in 100 ms with an overshoot", () => {
    const parts = scene();
    const { list, got } = run(() => cutTooth(parts["tooth-1"]!));
    expectRows(list, [["tooth-1", 0, 100, "click"]], got);
    expect(list[0]!.keys).toEqual([
      { transform: "scale(.6)" },
      { transform: "scale(1)" },
    ]);
  });

  it("empties the last one on its opacity in 80 ms", () => {
    const parts = scene();
    const { list, got } = run(() => emptyTooth(parts["tooth-1"]!));
    expectRows(list, [["tooth-1", 0, 80, "·"]], got);
    expect(list[0]!.keys).toEqual([{ opacity: 0 }, { opacity: 1 }]);
  });
});

describe("S10 · a sign of life", () => {
  it("lifts the pawl 3 degrees and drops it, once, in 160 ms", () => {
    const parts = scene();
    const { list, got } = run(() => sign(parts));
    expectRows(
      list,
      [
        ["pawl", 0, 160, "·"],
        ["wheel", 0, 160, "linear"],
      ],
      got,
    );
    expect(turnsOf(list[0]!)).toEqual([0, 3, 0]);
    expect(Math.max(...turnsOf(list[1]!))).toBeCloseTo(yieldAt(3), 2);
  });
});

const GEARS = [
  ["gear-4", 1],
  ["pinion-5", -2.8],
  ["pinion-5", -2.8],
  ["drive-6", 2],
] as const;

const LEAF = 0.77;

interface Followed {
  parts: Scene;
  train: HTMLElement[];
  spring: HTMLElement;
}

function followed(): Followed {
  const parts = scene();
  const svg = parts.wheel.closest("svg")!;
  svg.insertAdjacentHTML(
    "beforeend",
    GEARS.map(
      ([name, ratio]) =>
        `<g data-part="train" data-follows="wheel" data-name="${name}" data-ratio="${ratio}" style="transform: rotate(0deg)"></g>`,
    ).join("") +
      `<g data-part="spring" data-follows="pawl" data-ratio="${LEAF}" style="transform: rotate(0deg)"></g>`,
  );
  return {
    parts,
    train: [...svg.querySelectorAll<HTMLElement>('[data-part="train"]')],
    spring: svg.querySelector<HTMLElement>('[data-part="spring"]')!,
  };
}

const ratioOf = (el: Element): number => Number(el.getAttribute("data-ratio"));

const onElement = (list: readonly Recorded[], el: Element): Recorded[] =>
  list.filter((entry) => entry.el === el && entry.opts.composite !== "add");

function expectMirror(
  list: readonly Recorded[],
  el: Element,
  of: Recorded,
  id: string,
): Recorded {
  const [entry, ...more] = onElement(list, el);
  expect(more, `one animation on ${el.getAttribute("data-name")}`).toEqual([]);
  expect(entry!.animation.id).toBe(id);
  expect(entry!.opts).toEqual(of.opts);
  expect(entry!.keys).toHaveLength(of.keys.length);
  of.keys.forEach((frame, at) => {
    expect(entry!.keys[at]!.offset).toBe(frame.offset);
    expect(entry!.keys[at]!.easing).toBe(frame.easing);
    expect(degreesOf(String(entry!.keys[at]!.transform))).toBeCloseTo(
      ratioOf(el) * degreesOf(String(frame.transform))!,
      9,
    );
  });
  return entry!;
}

describe("the train and the leaf spring follow the wheel and the pawl", () => {
  it("turns pinion 5 from -2.8 a to -2.8 (a + 15) in a tooth step, and the others by their ratios", () => {
    const { parts, train } = followed();
    setAngle(parts.wheel, 30);
    const { list } = run(() => tooth(parts, { from: 3, to: 4 }));
    expect(turnsOf(byId(list, "wheel"))).toEqual([30, 45]);
    for (const el of train) {
      const [step, ...more] = onElement(list, el);
      expect(more).toEqual([]);
      const [from, to] = turnsOf(step!);
      expect(from).toBeCloseTo(ratioOf(el) * 30, 9);
      expect(to).toBeCloseTo(ratioOf(el) * 45, 9);
    }
    const pinion = train.filter((el) => ratioOf(el) === -2.8);
    expect(pinion).toHaveLength(2);
    for (const el of pinion) {
      expect(turnsOf(onElement(list, el)[0]!)[0]).toBeCloseTo(-84, 9);
      expect(turnsOf(onElement(list, el)[0]!)[1]).toBeCloseTo(-126, 9);
    }
  });

  it("gives every follower the wheel's span, easing and fill, under the id train", () => {
    const { parts, train } = followed();
    const { list } = run(() => tooth(parts, { from: 1, to: 2 }));
    const wheel = byId(list, "wheel");
    for (const el of train) expectMirror(list, el, wheel, "train");
    expect(wheel.opts.easing).toBe(EASE.click);
    expect(wheel.opts.delay).toBe(40);
    expect(wheel.opts.duration).toBe(180);
  });

  it("finds the followers by what they follow and not by name", () => {
    const { parts, train } = followed();
    parts.wheel
      .closest("svg")!
      .insertAdjacentHTML(
        "beforeend",
        `<g data-part="train" data-follows="wheel" data-ratio="5" data-name="anything"></g>`,
      );
    setAngle(parts.pawl, 24);
    const { list } = run(() => [rotor(parts.wheel).by(15, [0, 100], "click")]);
    const extra = parts.wheel.closest("svg")!.lastElementChild!;
    expect(onElement(list, extra)).toHaveLength(1);
    expect(turnsOf(onElement(list, extra)[0]!)).toEqual([0, 75]);
    expect(list).toHaveLength(2 + train.length);
  });

  it("mirrors a kick and a nod of the wheel with the ratio", () => {
    const { parts, train } = followed();
    setAngle(parts.wheel, 30);
    const kick = run(
      () =>
        [
          rotor(parts.wheel).kick(-3, [0, 80], "in", "egg-wheel"),
        ] as Animation[],
    );
    const kicked = onElement(kick.list, parts.wheel)[0]!;
    expect(turnsOf(kicked)).toEqual([27, 30]);
    for (const el of train) {
      const entry = expectMirror(kick.list, el, kicked, "train");
      expect(entry.opts.fill).toBe("forwards");
    }
    const nod = run(
      () => [rotor(parts.wheel).nod(2, [0, 120], "egg-wheel")] as Animation[],
    );
    const nodded = onElement(nod.list, parts.wheel)[0]!;
    expect(turnsOf(nodded)).toEqual([30, 28, 30]);
    for (const el of train) expectMirror(nod.list, el, nodded, "train");
  });

  it("mirrors the pawl's ride and fall in the leaf spring, at the spring's own ratio, under the id spring", () => {
    const { parts, spring, train } = followed();
    const { list } = run(() => tooth(parts, { from: 1, to: 2 }));
    const ride = byId(list, "wheel-ride");
    const drop = byId(list, "wheel-fall");
    const [first, second, ...more] = onElement(list, spring);
    expect(more).toEqual([]);
    expect(first!.animation.id).toBe("spring");
    expect(second!.animation.id).toBe("spring");
    expect(first!.opts).toEqual(ride.opts);
    expect(second!.opts).toEqual(drop.opts);
    expect(Math.max(...turnsOf(first!))).toBeCloseTo(NOSE_CLEAR * LEAF, 9);
    expect(turnsOf(second!).at(-1)).toBeCloseTo(0, 9);
    for (const el of train) expect(onElement(list, el)).toHaveLength(1);
  });

  it("turns the train with the wheel's give as the pawl falls, by the same ratios", () => {
    const { parts, train } = followed();
    const { list } = run(() => tooth(parts, { from: 1, to: 2 }));
    const give = byId(list, "wheel-fall-yield");
    for (const el of train) {
      const [mirror, ...more] = list.filter(
        (entry) => entry.el === el && entry.opts.composite === "add",
      );
      expect(more).toEqual([]);
      expect(mirror!.opts).toEqual(give.opts);
      turnsOf(mirror!).forEach((turn, at) => {
        expect(turn).toBeCloseTo(ratioOf(el) * turnsOf(give)[at]!, 9);
      });
    }
  });

  it("mirrors a bar that lays several turns down at once, offsets and easings kept", () => {
    const { parts, train, spring } = followed();
    setAngle(parts.wheel, 15);
    const hashing = wind(parts);
    const wheel = made.find((entry) => entry.el === parts.wheel)!;
    const pawl = made.find((entry) => entry.el === parts.pawl)!;
    for (const el of train) expectMirror(made, el, wheel, "train");
    const [leaf] = onElement(made, spring);
    expect(leaf!.keys).toHaveLength(pawl.keys.length);
    expect(leaf!.animation.id).toBe("spring");
    hashing.stop();
  });

  it("mirrors the slip's wobble about the pose the wheel stands in", () => {
    const { parts, train } = followed();
    setAngle(parts.wheel, 45);
    const { list } = run(() => slip(parts, [parts["cell-0"]!]));
    const wobble = byId(list, "wheel");
    for (const el of train) expectMirror(list, el, wobble, "train");
  });

  it("lets the pawl go and the wheel run free, and the spring and the train go with them", () => {
    const { parts, spring, train } = followed();
    setAngle(parts.wheel, 45);
    document.documentElement.dataset.framing = "B";
    const { list } = run(() => [
      ...raise(parts),
      rotor(parts.wheel).by(-90, [240, 900], "free", "wheel"),
    ]);
    const pawl = byId(list, "pawl");
    const wheel = byId(list, "wheel");
    const leaf = onElement(list, spring)[0]!;
    expect(leaf.animation.id).toBe("spring");
    expect(leaf.opts).toEqual(pawl.opts);
    expect(turnsOf(leaf)[1]).toBeCloseTo(24 * LEAF, 9);
    expect(list.map((entry) => entry.keys[0]?.transform)).not.toContain(
      "scaleY(1)",
    );
    for (const el of train) expectMirror(list, el, wheel, "train");
  });

  it("makes no follower animation for a bar that does not turn", () => {
    const { parts, train, spring } = followed();
    const { list } = run(() => [
      bar(parts.wheel, [{ opacity: 0.2 }, { opacity: 1 }], [0, 100], "out"),
      bar(parts.pawl, [{ opacity: 0.2 }, { opacity: 1 }], [0, 100], "out"),
      bar(parts.wheel, [{ transform: "scale(1)" }], [0, 100]),
    ]);
    expect(list).toHaveLength(3);
    for (const el of [...train, spring]) {
      expect(onElement(list, el)).toEqual([]);
    }
  });

  it("hands a follower only the turn, the offset and the easing of a bar that turns and does more", () => {
    const { parts, train } = followed();
    const { list } = run(() => [
      bar(
        parts.wheel,
        [
          {
            transform: "rotate(10deg)",
            opacity: 0.5,
            offset: 0,
            easing: EASE.click,
          },
          { transform: "rotate(20deg)", opacity: 1, offset: 1 },
        ],
        [0, 100],
      ),
    ]);
    for (const el of train) {
      const [step] = onElement(list, el);
      expect(Object.keys(step!.keys[0]!).sort()).toEqual([
        "easing",
        "offset",
        "transform",
      ]);
      expect(Object.keys(step!.keys[1]!).sort()).toEqual([
        "offset",
        "transform",
      ]);
    }
  });

  it("starts nothing quiet from an egg's wheel, as the egg's own bar does not", () => {
    const { parts } = followed();
    vi.advanceTimersByTime(60_000);
    expect(stepping()).toBe(false);
    rotor(parts.wheel).by(15, [0, 100], "click", "egg-wheel");
    rotor(parts.pawl).nod(-8, [0, 100], "egg-pawl");
    expect(stepping()).toBe(false);
    rotor(parts.wheel).by(15, [0, 100], "click", "wheel");
    expect(stepping()).toBe(true);
  });

  it("sets every follower to its ratio times the angle", () => {
    const { parts, train, spring } = followed();
    setAngle(parts.wheel, 30);
    for (const el of train) {
      expect(degreesOf(el.style.transform)).toBeCloseTo(ratioOf(el) * 30, 9);
    }
    setAngle(parts.pawl, 10);
    expect(degreesOf(spring.style.transform)).toBeCloseTo(10 * LEAF, 9);
    expect(made).toHaveLength(0);
  });

  it("cuts the followers with the wheel, which restart from ratio times the pose it was cut at", () => {
    const { parts, train } = followed();
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    byId(first.list, "wheel").animation.pose = "rotate(7deg)";
    for (const el of train) {
      onElement(first.list, el)[0]!.animation.pose =
        `rotate(${ratioOf(el) * 7 + 0.003}deg)`;
    }
    const second = run(() => tooth(parts, { from: 2, to: 3 }));
    expect(turnsOf(byId(second.list, "wheel"))).toEqual([7, 30]);
    for (const el of train) {
      const cut = onElement(first.list, el)[0]!.animation;
      expect(cut.cancelled).toBe(1);
      expect(cut.committed).toBe(1);
      const [from, to] = turnsOf(onElement(second.list, el)[0]!);
      expect(from).toBeCloseTo(ratioOf(el) * 7, 9);
      expect(to).toBeCloseTo(ratioOf(el) * 30, 9);
    }
  });

  it("leaves every follower at exactly ratio times the wheel's pose when it is cut", () => {
    const { parts, train } = followed();
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    byId(first.list, "wheel").animation.pose = "rotate(7deg)";
    for (const el of train) {
      onElement(first.list, el)[0]!.animation.pose =
        `rotate(${ratioOf(el) * 7 + 0.003}deg)`;
    }
    rotor(parts.wheel);
    for (const el of train) {
      expect(degreesOf(el.style.transform)).toBeCloseTo(ratioOf(el) * 7, 9);
    }
  });

  it("cuts the leaf spring with the pawl", () => {
    const { parts, spring } = followed();
    const first = run(() => tooth(parts, { from: 1, to: 2 }));
    expect(calm(parts.pawl)).toBe(true);
    for (const entry of onElement(first.list, spring)) {
      expect(entry.animation.cancelled).toBe(1);
    }
  });

  it("does not touch a follower when nothing it follows was moving", () => {
    const { parts, train } = followed();
    for (const el of train) el.style.transform = "rotate(11deg)";
    rotor(parts.wheel);
    for (const el of train) expect(el.style.transform).toBe("rotate(11deg)");
  });
});

interface Plated {
  parts: Scene;
  plate: HTMLElement;
  top: HTMLElement;
  hole: HTMLElement;
  spring: HTMLElement;
}

function plated(): Plated {
  const parts = scene();
  const svg = parts.wheel.closest("svg")!;
  svg.insertAdjacentHTML(
    "beforeend",
    `<g data-part="spring" data-follows="pawl" data-ratio="${LEAF}" style="transform: rotate(0deg)"></g>${viewX()}`,
  );
  const find = (selector: string): HTMLElement =>
    svg.querySelector<HTMLElement>(selector)!;
  return {
    parts,
    plate: find('[data-part="edge-pawl"]'),
    top: find('[data-part="edge-pawl-edge"][data-edge="top"]'),
    hole: find('[data-part="edge-hole"][data-phase="30"]'),
    spring: find('[data-part="spring"]'),
  };
}

const STRETCH: Slide = { ratio: 1, phase: 0, plate: "pawl", edge: null };

const slidOf = (css: unknown): number => {
  const found = /^translateY\((-?[\d.e+-]+)px\)/u.exec(String(css));
  if (found === null) throw new Error(`no slide in ${String(css)}`);
  return Number(found[1]);
};

const sine = (degrees: number): number => Math.sin((degrees * Math.PI) / 180);

function expectStretch(css: string, slide: Slide, degrees: number): void {
  const scaleOf = (text: string): number =>
    Number(/scaleY\((-?[\d.e+-]+)\)/u.exec(text)?.[1] ?? NaN);
  const want = slideTransform(slide, degrees);
  expect(slidOf(css)).toBeCloseTo(slidOf(want), 3);
  expect(scaleOf(css)).toBeCloseTo(scaleOf(want), 4);
}

describe("View X slides with the wheel and the pawl", () => {
  it("sets every slider at its pose when the pawl or the wheel is set, and never turns it", () => {
    const { parts, plate, top, hole, spring } = plated();
    setAngle(parts.pawl, 10);
    expectStretch(plate.style.transform, STRETCH, 10);
    expect(slidOf(top.style.transform)).toBeCloseTo(
      spanAt("pawl", 10).top - spanAt("pawl", 0).top,
      2,
    );
    expect(degreesOf(spring.style.transform)).toBeCloseTo(10 * LEAF, 9);
    setAngle(parts.wheel, 33);
    expect(slidOf(hole.style.transform)).toBeCloseTo(205 * sine(63), 2);
    setAngle(parts.pawl, 0);
    expect(slidOf(top.style.transform)).toBe(0);
    for (const el of [plate, top, hole]) {
      expect(el.style.transform).not.toContain("rotate");
    }
    expect(made).toHaveLength(0);
  });

  it("mirrors the pawl's turn as slides on the pawl's own span, sampled along its easing, under each slider's id", () => {
    const { parts, plate, top, spring } = plated();
    setAngle(parts.wheel, 45);
    document.documentElement.dataset.framing = "B";
    const { list } = run(() => raise(parts));
    const pawl = byId(list, "pawl");
    const [from, to] = turnsOf(pawl);
    for (const [el, id] of [
      [plate, "edge-pawl"],
      [top, "edge-pawl-edge"],
    ] as const) {
      const [slide, ...more] = onElement(list, el);
      expect(more).toEqual([]);
      expect(slide!.animation.id).toBe(id);
      expect(slide!.opts).toEqual({ ...pawl.opts, easing: "linear" });
      expect(slide!.keys.length).toBeGreaterThan(pawl.keys.length);
      for (const key of slide!.keys) {
        expect(Object.keys(key).sort()).toEqual(["offset", "transform"]);
        expect(String(key.transform)).not.toContain("rotate");
      }
      const slider =
        el === plate ? STRETCH : { ...STRETCH, edge: "top" as const };
      expect(slide!.keys[0]!.transform).toBe(slideTransform(slider, from!));
      expect(slide!.keys.at(-1)!.transform).toBe(slideTransform(slider, to!));
      const offsets = slide!.keys.map((key) => Number(key.offset));
      expect(offsets[0]).toBe(0);
      expect(offsets.at(-1)).toBe(1);
      expect(offsets).toEqual([...offsets].sort((a, b) => a - b));
    }
    const leaf = onElement(list, spring)[0]!;
    expect(turnsOf(leaf)[1]).toBeCloseTo(to! * LEAF, 9);
    expect(leaf.opts).toEqual(pawl.opts);
  });

  it("hands a slider only the turn of a bar that turns and fades, and the spring only the turn", () => {
    const { parts, plate, spring } = plated();
    const { list } = run(() => [
      bar(
        parts.pawl,
        [
          { transform: "rotate(0deg)", opacity: 0.5 },
          { transform: "rotate(10deg)", opacity: 1 },
        ],
        [0, 100],
        "out",
        { driven: true },
      ),
    ]);
    const [slide] = onElement(list, plate);
    for (const key of slide!.keys) {
      expect(key.opacity).toBeUndefined();
      slidOf(key.transform);
    }
    const [leaf] = onElement(list, spring);
    for (const key of leaf!.keys) {
      expect(key.opacity).toBeUndefined();
      expect(degreesOf(String(key.transform))).not.toBeUndefined();
    }
  });

  it("makes no slide for a pawl bar that does not turn", () => {
    const { parts, plate } = plated();
    const { list } = run(() => [
      bar(parts.pawl, [{ opacity: 0.2 }, { opacity: 1 }], [0, 100], "out"),
    ]);
    expect(onElement(list, plate)).toEqual([]);
  });

  it("leaves every slider exactly at the pose the pawl or the wheel is cut at", () => {
    const { parts, plate, hole } = plated();
    setAngle(parts.wheel, 45);
    document.documentElement.dataset.framing = "B";
    const first = run(() => raise(parts));
    byId(first.list, "pawl").animation.pose = "rotate(7deg)";
    const slide = onElement(first.list, plate)[0]!;
    slide.animation.pose = `${slideTransform(STRETCH, 7)} translateY(0.4px)`;
    rotor(parts.pawl);
    expect(slide.animation.cancelled).toBe(1);
    expectStretch(plate.style.transform, STRETCH, 7);
    const turned = run(() => tooth(parts, { from: 3, to: 4 }));
    byId(turned.list, "wheel").animation.pose = "rotate(52deg)";
    onElement(turned.list, hole)[0]!.animation.pose = "translateY(1px)";
    rotor(parts.wheel);
    expect(slidOf(hole.style.transform)).toBeCloseTo(205 * sine(82), 2);
  });

  it("slides a follower of an added turn by the difference it makes over the pose under it", () => {
    const { parts, hole } = plated();
    const { list } = run(() => [
      bar(
        parts.wheel,
        [{ transform: "rotate(0deg)" }, { transform: "rotate(15deg)" }],
        [0, 300],
        "linear",
        { driven: true },
      ),
      bar(
        parts.wheel,
        [{ transform: "rotate(0deg)" }, { transform: "rotate(1deg)" }],
        [0, 300],
        "linear",
        { composite: "add", driven: true },
      ),
    ]);
    const added = list.find(
      (entry) => entry.el === hole && entry.opts.composite === "add",
    );
    expect(added!.keys.length).toBeGreaterThan(2);
    for (const key of added!.keys) {
      const x = Number(key.offset);
      const under = 15 * x;
      expect(slidOf(key.transform)).toBeCloseTo(
        205 * (sine(under + x + 30) - sine(under + 30)),
        6,
      );
    }
  });
});

interface Detailed {
  parts: Scene;
  wheel: HTMLElement;
  pawl: HTMLElement;
  engagedNote: HTMLElement;
  clearNote: HTMLElement;
}

function detailed(): Detailed {
  const parts = scene();
  const svg = parts.wheel.closest("svg")!;
  svg.insertAdjacentHTML(
    "beforeend",
    `<g data-part="detail-d">
      <g data-part="detail-wheel" data-follows="wheel" data-ratio="1" style="transform: rotate(0deg)"></g>
      <g data-part="detail-pawl" data-follows="pawl" data-ratio="1" style="transform: rotate(0deg)"></g>
      <text data-shows="engaged" style="opacity: 1"></text>
      <text data-shows="clear" style="opacity: 0"></text>
    </g>`,
  );
  const find = (selector: string): HTMLElement =>
    svg.querySelector<HTMLElement>(selector)!;
  return {
    parts,
    wheel: find('[data-part="detail-wheel"]'),
    pawl: find('[data-part="detail-pawl"]'),
    engagedNote: find('[data-shows="engaged"]'),
    clearNote: find('[data-shows="clear"]'),
  };
}

const opacities = (entry: Recorded): [offset: number, opacity: number][] =>
  entry.keys.map((key) => [Number(key.offset), Number(key.opacity)]);

describe("Detail D turns with the wheel and the pawl, and its note says which", () => {
  it("names a follower's animation after the follower", () => {
    const { parts, wheel, pawl } = detailed();
    document.documentElement.dataset.framing = "B";
    const { list } = run(() => [
      ...raise(parts),
      rotor(parts.wheel).by(-90, [240, 900], "free", "wheel"),
    ]);
    expect(onElement(list, wheel)[0]!.animation.id).toBe("detail-wheel");
    expect(onElement(list, pawl)[0]!.animation.id).toBe("detail-pawl");
    expectMirror(list, wheel, byId(list, "wheel"), "detail-wheel");
    expectMirror(list, pawl, byId(list, "pawl"), "detail-pawl");
  });

  it("sets the detail's parts and its note with the angle", () => {
    const { parts, wheel, pawl, engagedNote, clearNote } = detailed();
    setAngle(parts.wheel, 30);
    expect(degreesOf(wheel.style.transform)).toBe(30);
    setAngle(parts.pawl, CLEAR);
    expect(degreesOf(pawl.style.transform)).toBeCloseTo(CLEAR, 3);
    expect([engagedNote.style.opacity, clearNote.style.opacity]).toEqual([
      "0",
      "1",
    ]);
    setAngle(parts.pawl, NOSE_CLEAR);
    expect([engagedNote.style.opacity, clearNote.style.opacity]).toEqual([
      "1",
      "0",
    ]);
    expect(made).toHaveLength(0);
  });

  it("switches the note by opacity when the lift passes the nose clearance, on the pawl's span", () => {
    const { parts, engagedNote, clearNote } = detailed();
    const { list } = run(() => [
      bar(
        parts.pawl,
        [{ transform: "rotate(0deg)" }, { transform: "rotate(20deg)" }],
        [50, 200],
        "linear",
        { id: "pawl" },
      ),
    ]);
    const lift = byId(list, "pawl");
    const [shown] = onElement(list, engagedNote);
    const [hidden] = onElement(list, clearNote);
    for (const entry of [shown!, hidden!]) {
      expect(entry.animation.id).toBe("note");
      expect(entry.opts).toMatchObject({
        delay: 50,
        duration: 200,
        easing: "linear",
        fill: lift.opts.fill,
      });
      expect(entry.keys.every((key) => key.transform === undefined)).toBe(true);
    }
    const crossing = NOSE_CLEAR / 20;
    const step = (points: [number, number][], from: number, to: number) => {
      expect(points[0]).toEqual([0, from]);
      expect(points.at(-1)).toEqual([1, to]);
      const before = points.filter(([at]) => at < crossing - 0.006);
      const after = points.filter(([at]) => at > crossing + 0.006);
      expect(before.every(([, value]) => value === from)).toBe(true);
      expect(after.every(([, value]) => value === to)).toBe(true);
    };
    step(opacities(shown!), 1, 0);
    step(opacities(hidden!), 0, 1);
  });

  it("makes no note animation for a lift that stays seated or a nudge added on top", () => {
    const { parts, engagedNote, clearNote } = detailed();
    const { list } = run(() => [
      bar(
        parts.pawl,
        [{ transform: "rotate(0deg)" }, { transform: "rotate(2deg)" }],
        [0, 100],
        "linear",
        { id: "tap", composite: "add" },
      ),
    ]);
    expect(onElement(list, engagedNote)).toEqual([]);
    expect(onElement(list, clearNote)).toEqual([]);
    const seated = run(() => tooth(parts, { from: 1, to: 2 }));
    for (const entry of [
      ...onElement(seated.list, engagedNote),
      ...onElement(seated.list, clearNote),
    ]) {
      const values = new Set(opacities(entry).map(([, value]) => value));
      expect(values.size).toBe(1);
    }
  });

  it("cuts the note and the detail's pawl with the pawl", () => {
    const { parts, pawl, engagedNote, clearNote } = detailed();
    document.documentElement.dataset.framing = "B";
    const first = run(() => raise(parts));
    expect(calm(parts.pawl)).toBe(true);
    for (const el of [pawl, engagedNote, clearNote]) {
      const entries = onElement(first.list, el);
      expect(entries.length).toBeGreaterThan(0);
      for (const entry of entries) {
        expect(entry.animation.cancelled).toBe(1);
        expect(entry.animation.committed).toBe(1);
      }
    }
  });
});
