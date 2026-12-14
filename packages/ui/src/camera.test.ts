import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  FRAMINGS,
  PHONE_FRAMINGS,
  cardTop,
  fitOf,
  moveTo,
  setFraming,
  setKeyboard,
  transformFor,
  type Framing,
  type Viewport,
} from "./camera";
import { DUR, EASE } from "./motion";
import {
  BORDER,
  CALLOUT,
  DETAIL,
  DETAIL_N,
  DETAIL_OFF,
  EDGE_VIEW,
  ITEM_BALLOONS,
  PAWL_TIP,
  REVISIONS,
  SAFETY_PIN,
  SHEETS,
  STOP_REGIONS,
  WORLD,
} from "./world/geometry";
import { FIT_SCRIPT, FIT_SCRIPT_HASH } from "./world/fit-script";

const theme = readFileSync(resolve(process.cwd(), "src/theme.css"), "utf8");
const flat = theme.replace(/\s+/g, " ");

const DESKTOP: Viewport = { width: 1440, height: 900 };
const CONTROLS_W = 104;
const PHONE: Viewport = { width: 390, height: 844 };
const ALL: Framing[] = [
  "WHOLE",
  "A",
  "A2",
  "B",
  "LOCK",
  "C",
  "N",
  "OFF",
  "TABLE",
  "SHEET",
  "MAIN",
  "D",
  "X",
  "PARTS",
  "OVERVIEW",
];

function pose(transform: string): { x: number; y: number; s: number } {
  const found =
    /^translate\((-?[\d.]+)px, (-?[\d.]+)px\) scale\((-?[\d.]+)\)$/.exec(
      transform,
    );
  expect(found, transform).not.toBeNull();
  return { x: Number(found![1]), y: Number(found![2]), s: Number(found![3]) };
}

function onScreen(
  framing: Framing,
  viewport: Viewport,
  rect: { x: number; y: number; w: number; h: number },
) {
  const { x, y, s } = pose(transformFor(framing, viewport));
  return {
    left: x + rect.x * s,
    top: y + rect.y * s,
    right: x + (rect.x + rect.w) * s,
    bottom: y + (rect.y + rect.h) * s,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  delete document.documentElement.dataset.framing;
  document.body.replaceChildren();
});

describe("the framings of the camera map", () => {
  it("are the legend's labels, in the component's space", () => {
    expect(FRAMINGS).toEqual({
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
    });
  });

  it("move the layer by translate(-x·s px, -y·s px) scale(s) at 1440 × 900", () => {
    expect(
      Object.fromEntries(
        ALL.map((name) => [name, transformFor(name, DESKTOP)]),
      ),
    ).toEqual({
      WHOLE: "translate(90px, 0px) scale(0.45)",
      A: "translate(-599.9px, -51.42px) scale(0.857)",
      A2: "translate(-840px, -20px) scale(1)",
      B: "translate(-599.9px, -737.02px) scale(0.857)",
      LOCK: "translate(-599.9px, -317.09px) scale(0.857)",
      C: "translate(-51.42px, -814.15px) scale(0.857)",
      N: "translate(-3392px, -688px) scale(1.6)",
      OFF: "translate(-2142.5px, -1114.1px) scale(0.857)",
      TABLE: "translate(-2364px, 126px) scale(1.2)",
      SHEET: "translate(-3301.6px, 48px) scale(0.8)",
      MAIN: "translate(197.2px, -272px) scale(0.85)",
      D: "translate(-2312px, -2366.4px) scale(1.6)",
      X: "translate(-441.6px, -380.16px) scale(0.96)",
      PARTS: "translate(-3392px, -1334.4px) scale(1.6)",
      OVERVIEW: "translate(17.2px, 19.995px) scale(0.43)",
    });
  });

  it("agree with the screens' World boxes to within half a pixel", () => {
    const boxes = {
      A: [-600, -51],
      A2: [-840, -20],
      WHOLE: [90, 0],
      C: [-51, -814],
      B: [-600, -737],
      OFF: [-2143, -1114],
      N: [-3392, -688],
    } as const;
    for (const [name, [x, y]] of Object.entries(boxes)) {
      const at = pose(transformFor(name as Framing, DESKTOP));
      expect(Math.abs(at.x - x), name).toBeLessThanOrEqual(0.5);
      expect(Math.abs(at.y - y), name).toBeLessThanOrEqual(0.5);
    }
  });

  it("put the revision table in the middle of the view at TABLE", () => {
    const table = onScreen("TABLE", DESKTOP, REVISIONS);
    expect((table.left + table.right) / 2).toBeCloseTo(720, 6);
    expect((table.top + table.bottom) / 2).toBeCloseTo(450, 6);
    expect(FRAMINGS.TABLE.s).toBe(1.2);
  });

  it("show each view the explore regions name whole at 1440 × 900, left of the zoom controls", () => {
    for (const name of ["MAIN", "D", "X", "PARTS"] as const) {
      const seen = onScreen(name, DESKTOP, STOP_REGIONS[name]);
      expect(seen.left, name).toBeGreaterThanOrEqual(0);
      expect(seen.top, name).toBeGreaterThanOrEqual(0);
      expect(seen.right, name).toBeLessThanOrEqual(DESKTOP.width - CONTROLS_W);
      expect(seen.bottom, name).toBeLessThanOrEqual(900);
    }
  });

  it("show the safety catch at LOCK: the pin, the nose, the rod and every balloon above the wheel (8 among them) in the window, the card as large as at B and still whole to its first 500 units", () => {
    const pin = { x: SAFETY_PIN.cx, y: SAFETY_PIN.cy };
    const r = CALLOUT.balloonR;
    const rects = {
      pin: {
        x: pin.x - SAFETY_PIN.r,
        y: pin.y - SAFETY_PIN.r,
        w: 2 * SAFETY_PIN.r,
        h: 2 * SAFETY_PIN.r,
      },
      nose: { x: PAWL_TIP.x - 4, y: PAWL_TIP.y - 4, w: 8, h: 8 },
      rod: {
        x: EDGE_VIEW.pin.rod.x1,
        y: pin.y - SAFETY_PIN.r,
        w: EDGE_VIEW.pin.rod.x2 - EDGE_VIEW.pin.rod.x1,
        h: 2 * SAFETY_PIN.r,
      },
      ...Object.fromEntries(
        ITEM_BALLOONS.filter(
          (each) => each.at.x - r >= FRAMINGS.LOCK.x && each.at.y < 700,
        ).map(({ item, at }) => [
          `balloon ${item}`,
          { x: at.x - r, y: at.y - r, w: 2 * r, h: 2 * r },
        ]),
      ),
    };
    expect(Object.keys(rects)).toContain("balloon 8");
    expect(FRAMINGS.LOCK.s).toBe(FRAMINGS.B.s);
    expect(FRAMINGS.LOCK.x).toBe(FRAMINGS.B.x);
    for (const [name, rect] of Object.entries(rects)) {
      const seen = onScreen("LOCK", DESKTOP, rect);
      expect(seen.left, name).toBeGreaterThanOrEqual(0);
      expect(seen.top, name).toBeGreaterThanOrEqual(0);
      expect(seen.right, name).toBeLessThanOrEqual(DESKTOP.width);
      expect(seen.bottom, name).toBeLessThanOrEqual(DESKTOP.height);
    }
    const card = onScreen("LOCK", DESKTOP, { ...DETAIL.B, h: 500 });
    expect(card.left).toBeGreaterThanOrEqual(0);
    expect(card.right).toBeLessThanOrEqual(DESKTOP.width);
    expect(card.top).toBeGreaterThanOrEqual(0);
    expect(card.bottom).toBeLessThanOrEqual(DESKTOP.height);
    const phone = { width: 390, height: 290 } as const;
    for (const [name, rect] of Object.entries(rects)) {
      if (name.startsWith("balloon")) continue;
      const seen = onScreen("LOCK", PHONE, rect);
      expect(seen.left, `phone ${name}`).toBeGreaterThanOrEqual(0);
      expect(seen.top, `phone ${name}`).toBeGreaterThanOrEqual(0);
      expect(seen.right, `phone ${name}`).toBeLessThanOrEqual(phone.width);
      expect(seen.bottom, `phone ${name}`).toBeLessThanOrEqual(phone.height);
    }
  });

  it("leave the explore controls their own margin at OVERVIEW, the whole sheet in the window, at every desktop size", () => {
    for (const width of [700, 800, 1024, 1180, 1280, 1440, 1920, 2560]) {
      for (const height of [400, 500, 600, 768, 800, 900, 1080, 1440]) {
        const viewport = { width, height };
        const sheet = onScreen("OVERVIEW", viewport, BORDER.outer);
        const where = `${width} x ${height}`;
        expect(sheet.right, where).toBeLessThan(width - CONTROLS_W);
        expect(sheet.left, where).toBeGreaterThanOrEqual(0);
        expect(sheet.top, where).toBeGreaterThanOrEqual(0);
        expect(sheet.bottom, where).toBeLessThanOrEqual(height);
      }
    }
  });

  it("show the notes panel whole at N", () => {
    expect(DETAIL_N).toEqual({ x: 2393.75, y: 830, w: 350, h: 135.625 });
    const panel = onScreen("N", DESKTOP, DETAIL_N);
    expect(panel.left).toBeCloseTo(438, 6);
    expect(panel.top).toBeCloseTo(640, 6);
    expect(panel.right - panel.left).toBeCloseTo(560, 6);
    expect(panel.bottom - panel.top).toBeCloseTo(217, 6);
  });
});

describe("sheets 2 and 3 on the table", () => {
  type Rect = { x: number; y: number; w: number; h: number };
  const LONG = 20_000;
  const top: Rect = { x: SHEETS.x, y: SHEETS.y, w: SHEETS.w, h: LONG };
  const under: Rect = {
    x: SHEETS.x + SHEETS.under,
    y: SHEETS.y + SHEETS.under,
    w: SHEETS.w,
    h: LONG,
  };
  const overlaps = (a: Rect, b: Rect): boolean =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const seen = (
    pose: { s: number; x: number; y: number },
    w: number,
    h: number,
  ): Rect => ({
    x: pose.x,
    y: pose.y,
    w: w / pose.s,
    h: h / pose.s,
  });

  it("are portrait A-series sheets, 1414 wide and at least 2000 long, the other one 40 down and right", () => {
    expect(SHEETS).toMatchObject({ w: 1414, h: 2000, under: 40 });
    expect(SHEETS.h / SHEETS.w).toBeCloseTo(Math.SQRT2, 3);
  });

  it("lie to the right of sheet 1, clear of the OFF panel and of what TABLE shows, on a desk and on a phone, however long they run", () => {
    expect(SHEETS.x).toBeGreaterThan(WORLD.w);
    for (const sheet of [top, under]) {
      expect(overlaps(sheet, DETAIL_OFF)).toBe(false);
      expect(overlaps(sheet, seen(FRAMINGS.TABLE, 1440, 900))).toBe(false);
      expect(overlaps(sheet, seen(PHONE_FRAMINGS.TABLE, 390, 290))).toBe(false);
      expect(overlaps(sheet, seen(FRAMINGS.OFF, 1440, 900))).toBe(false);
    }
  });

  it("frames the top of the set at SHEET, the whole width on the desk with the table around it", () => {
    const sheet = onScreen("SHEET", DESKTOP, { ...top, h: SHEETS.h });
    const stack = onScreen("SHEET", DESKTOP, {
      x: top.x,
      y: top.y,
      w: SHEETS.w + SHEETS.under,
      h: SHEETS.h,
    });
    expect(stack.left).toBeGreaterThan(100);
    expect(1440 - stack.right).toBeGreaterThan(100);
    expect(Math.abs(stack.left - (1440 - stack.right))).toBeLessThan(1);
    expect(sheet.top).toBeGreaterThan(0);
    expect(sheet.top).toBeLessThan(80);
  });
});

describe("fitOf", () => {
  it("fits the 1440 × 900 design box to a desktop viewport and centres it", () => {
    const cases: [number, number, number, number, number][] = [
      [1440, 900, 1, 0, 0],
      [1280, 720, 0.8, 64, 0],
      [1920, 1080, 1.2, 96, 0],
      [2560, 1080, 1.2, 416, 0],
      [900, 1000, 0.625, 0, 218.75],
    ];
    for (const [width, height, fit, x, y] of cases) {
      const at = fitOf({ width, height });
      expect(at.phone).toBe(false);
      expect(at.fit).toBeCloseTo(fit, 9);
      expect(at.x).toBeCloseTo(x, 6);
      expect(at.y).toBeCloseTo(y, 6);
      expect([at.w, at.h]).toEqual([width, height]);
    }
  });

  it("makes a phone's window as wide as the phone and 290 high", () => {
    expect(fitOf(PHONE)).toEqual({
      phone: true,
      fit: 1,
      x: 0,
      y: 0,
      w: 390,
      h: 290,
    });
    const narrow = fitOf({ width: 360, height: 640 });
    expect(narrow.fit).toBeCloseTo(360 / 390, 9);
    expect(narrow.x).toBeCloseTo(0, 9);
    const wide = fitOf({ width: 430, height: 932 });
    expect(wide.fit).toBe(1.0206);
    expect(wide.x).toBeCloseTo((430 - 390 * 1.0206) / 2, 9);
    expect([wide.w, wide.h]).toEqual([430, 290]);
  });

  it("turns phone at 699 and desktop at 700", () => {
    expect(fitOf({ width: 699, height: 900 }).phone).toBe(true);
    expect(fitOf({ width: 700, height: 900 }).phone).toBe(false);
  });
});

describe("a viewport that is not 1440 × 900", () => {
  const viewports: Viewport[] = [
    { width: 1280, height: 720 },
    { width: 1920, height: 1080 },
    { width: 2560, height: 1080 },
    { width: 900, height: 1000 },
    DESKTOP,
  ];
  const active: [Framing, { x: number; y: number; w: number; h: number }][] = [
    ["A", DETAIL.A],
    ["A2", DETAIL.A],
    ["B", DETAIL.B],
    ["C", DETAIL.C],
    ["N", DETAIL_N],
  ];

  it("keeps the active detail entirely inside the view", () => {
    for (const viewport of viewports) {
      for (const [framing, rect] of active) {
        const at = onScreen(framing, viewport, rect);
        const label = `${framing} at ${viewport.width} × ${viewport.height}`;
        expect(at.left, label).toBeGreaterThanOrEqual(0);
        expect(at.top, label).toBeGreaterThanOrEqual(0);
        expect(at.right, label).toBeLessThanOrEqual(viewport.width);
        expect(at.bottom, label).toBeLessThanOrEqual(viewport.height);
      }
    }
  });

  it("keeps the design box where fitOf says, scaled by the fit", () => {
    const { fit, x, y } = fitOf({ width: 2560, height: 1080 });
    const at = pose(transformFor("A", { width: 2560, height: 1080 }));
    expect(at.s).toBeCloseTo(0.857 * fit, 6);
    expect(at.x).toBeCloseTo(x - 700 * 0.857 * fit, 4);
    expect(at.y).toBeCloseTo(y - 60 * 0.857 * fit, 4);
  });
});

describe("the phone's cameras", () => {
  it("are P's CAM table at s0 = 0.42", () => {
    const s0 = 0.42;
    expect(PHONE_FRAMINGS.A.s).toBe(s0);
    expect(PHONE_FRAMINGS.A.x).toBeCloseTo(760 - 215 / s0, 9);
    expect(PHONE_FRAMINGS.A.y).toBeCloseTo(582 - 150 / s0, 9);
    expect(PHONE_FRAMINGS.A.x).toBeCloseTo(248.1, 1);
    expect(PHONE_FRAMINGS.A.y).toBeCloseTo(224.86, 2);
    expect(PHONE_FRAMINGS.C.s).toBe(s0);
    expect(PHONE_FRAMINGS.C.x).toBeCloseTo(760 - 195 / s0, 9);
    expect(PHONE_FRAMINGS.C.y).toBeCloseTo(1110 - 170 / s0, 9);
    expect(PHONE_FRAMINGS.C.x).toBeCloseTo(295.71, 2);
    expect(PHONE_FRAMINGS.C.y).toBeCloseTo(705.24, 2);
    expect(PHONE_FRAMINGS.B.s).toBe(s0);
    expect(PHONE_FRAMINGS.B.x).toBeCloseTo(760 - 120 / s0, 9);
    expect(PHONE_FRAMINGS.B.y).toBeCloseTo(900 - 150 / s0, 9);
    expect(PHONE_FRAMINGS.B.x).toBeCloseTo(474.29, 2);
    expect(PHONE_FRAMINGS.B.y).toBeCloseTo(542.86, 2);
    expect(PHONE_FRAMINGS.WHOLE.s).toBeCloseTo(390 / 2800, 9);
    expect(PHONE_FRAMINGS.WHOLE.s).toBeCloseTo(0.1393, 4);
    expect([PHONE_FRAMINGS.WHOLE.x, PHONE_FRAMINGS.WHOLE.y]).toEqual([0, -40]);
  });

  it("put the pawl, the hub and the cut line where P's script puts them in the 390 × 290 window", () => {
    const at = (framing: Framing, x: number, y: number) => {
      const { x: tx, y: ty, s } = pose(transformFor(framing, PHONE));
      return [x * s + tx, y * s + ty];
    };
    expect(at("A", 760, 582)).toEqual([
      expect.closeTo(215, 3),
      expect.closeTo(150, 3),
    ]);
    expect(at("B", 760, 900)).toEqual([
      expect.closeTo(120, 3),
      expect.closeTo(150, 3),
    ]);
    expect(at("C", 760, 1110)).toEqual([
      expect.closeTo(195, 3),
      expect.closeTo(170, 3),
    ]);
    expect(at("A2", 760, 582)).toEqual([
      expect.closeTo(215, 3),
      expect.closeTo(150, 3),
    ]);
    expect(PHONE_FRAMINGS.A2.s).toBe(0.5);
  });

  it("fits the whole sheet in the window at 390 and at a wider phone", () => {
    for (const width of [360, 390, 430, 699]) {
      const viewport = { width, height: 900 };
      const { h } = fitOf(viewport);
      const sheet = onScreen("WHOLE", viewport, {
        x: 0,
        y: 0,
        w: 2800,
        h: 2000,
      });
      expect(sheet.left, String(width)).toBeGreaterThanOrEqual(-0.001);
      expect(sheet.right, String(width)).toBeLessThanOrEqual(width + 0.001);
      expect(sheet.top, String(width)).toBeGreaterThanOrEqual(0);
      expect(sheet.bottom, String(width)).toBeLessThanOrEqual(h);
    }
  });

  it("keeps the pawl in the window on a phone of any width", () => {
    for (const width of [320, 360, 390, 430, 699]) {
      const viewport = { width, height: 900 };
      const { h } = fitOf(viewport);
      const tip = onScreen("A", viewport, { x: 760, y: 582, w: 0, h: 0 });
      expect(tip.left, String(width)).toBeGreaterThan(0);
      expect(tip.left, String(width)).toBeLessThan(width);
      expect(tip.top, String(width)).toBeGreaterThan(0);
      expect(tip.top, String(width)).toBeLessThan(h);
    }
  });

  it("answers for every framing", () => {
    for (const framing of ALL) {
      expect(transformFor(framing, PHONE)).toMatch(/^translate\(.*\) scale\(/);
    }
  });
});

interface Move {
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  animation: { onfinish: (() => void) | null };
  finish: () => void;
}

function stage() {
  const calls: string[] = [];
  let unrendered = false;
  const moves: Move[] = [];
  const layer = document.createElement("div");
  document.body.append(layer);
  layer.animate = ((
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions,
  ) => {
    calls.push("animate");
    const listeners: (() => void)[] = [];
    const animation = {
      onfinish: null as (() => void) | null,
      addEventListener: (type: string, listener: () => void) => {
        if (type === "finish") listeners.push(listener);
      },
      commitStyles: () => {
        calls.push("commit");
        if (unrendered) {
          throw new DOMException(
            "Target element is not rendered.",
            "InvalidStateError",
          );
        }
      },
      cancel: () => calls.push("cancel"),
    };
    moves.push({
      keyframes,
      options,
      animation,
      finish: () => {
        for (const listener of listeners) listener();
        animation.onfinish?.();
      },
    });
    return animation as unknown as Animation;
  }) as typeof layer.animate;
  let computed = "none";
  vi.spyOn(window, "getComputedStyle").mockImplementation(() => {
    calls.push("read");
    return { transform: computed } as CSSStyleDeclaration;
  });
  return {
    calls,
    moves,
    layer,
    setComputed: (value: string) => {
      computed = value;
    },
    unrender: () => {
      unrendered = true;
    },
  };
}

describe("moveTo", () => {
  it("animates the transform from one framing to the next on ease/draft, once, and holds the end", () => {
    const { layer, moves } = stage();
    moveTo(layer, "A", "B", DESKTOP);
    expect(moves).toHaveLength(1);
    const [only] = moves;
    expect(only!.keyframes).toEqual([
      { transform: transformFor("A", DESKTOP) },
      { transform: transformFor("B", DESKTOP) },
    ]);
    expect(only!.options).toEqual({
      delay: 0,
      duration: 560,
      easing: EASE.draft,
      fill: "forwards",
    });
  });

  it("starts a delayed move after its delay and holds the pose it left until then", () => {
    const { layer, moves } = stage();
    moveTo(layer, "A", "WHOLE", DESKTOP, 120);
    expect(moves[0]!.options).toEqual({
      delay: 120,
      duration: 700,
      easing: EASE.draft,
      fill: "both",
    });
    expect(moves[0]!.keyframes[0]).toEqual({
      transform: transformFor("A", DESKTOP),
    });
  });

  it("returns the animation it started", () => {
    const { layer, moves } = stage();
    expect(moveTo(layer, "A", "A2", DESKTOP)).toBe(moves[0]!.animation);
  });

  it("takes each move's duration from the camera map's MOVES", () => {
    const named: [Framing, Framing, number][] = [
      ["A", "A2", 640],
      ["A2", "A", 560],
      ["A", "WHOLE", 700],
      ["A2", "WHOLE", 700],
      ["A", "C", 700],
      ["A2", "C", 700],
      ["C", "WHOLE", 700],
      ["A", "N", 640],
      ["B", "N", 640],
      ["A", "OFF", 560],
      ["B", "OFF", 560],
      ["OFF", "A", 560],
      ["A", "B", 560],
      ["B", "A", 640],
      ["B", "TABLE", 560],
      ["B", "WHOLE", 700],
      ["N", "A", 560],
      ["N", "B", 560],
      ["N", "WHOLE", 560],
      ["N", "OFF", 560],
      ["TABLE", "B", 560],
    ];
    for (const [from, to, ms] of named) {
      const { layer, moves } = stage();
      moveTo(layer, from, to, DESKTOP);
      expect(moves[0]!.options.duration, `${from} to ${to}`).toBe(ms);
    }
  });

  it("takes any other pair's duration from how far the view travels, from 560 to 700", () => {
    const centre = (name: Framing) => ({
      x: FRAMINGS[name].x + 720 / FRAMINGS[name].s,
      y: FRAMINGS[name].y + 450 / FRAMINGS[name].s,
    });
    const others: [Framing, Framing][] = [
      ["C", "A"],
      ["WHOLE", "B"],
      ["TABLE", "C"],
      ["A2", "B"],
      ["B", "LOCK"],
      ["LOCK", "B"],
    ];
    for (const [from, to] of others) {
      const { layer, moves } = stage();
      moveTo(layer, from, to, DESKTOP);
      const a = centre(from);
      const b = centre(to);
      const far = Math.min(1, Math.hypot(a.x - b.x, a.y - b.y) / 2000);
      const ms = moves[0]!.options.duration as number;
      expect(ms, `${from} to ${to}`).toBeCloseTo(
        DUR.panMin + (DUR.panMax - DUR.panMin) * far,
        6,
      );
      expect(ms).toBeGreaterThanOrEqual(DUR.panMin);
      expect(ms).toBeLessThanOrEqual(DUR.panMax);
    }
    const { layer, moves } = stage();
    moveTo(layer, "TABLE", "C", DESKTOP);
    expect(moves[0]!.options.duration).toBe(DUR.panMax);
  });

  it("says where the camera is going on the document at once", () => {
    const { layer } = stage();
    moveTo(layer, "A", "A2", DESKTOP);
    expect(document.documentElement.dataset.framing).toBe("A2");
  });

  it("moves a phone's camera with the phone's table", () => {
    const { layer, moves } = stage();
    moveTo(layer, "A", "C", PHONE);
    expect(moves[0]!.keyframes).toEqual([
      { transform: "translate(-104.2px, -94.44px) scale(0.42)" },
      { transform: "translate(-124.2px, -296.2px) scale(0.42)" },
    ]);
  });

  it("lands on the framing: clears the held pose and the animation once it finishes", () => {
    const { layer, moves, calls } = stage();
    layer.style.transform = "matrix(1, 0, 0, 1, 0, 0)";
    moveTo(layer, "A", "A2", DESKTOP);
    moves[0]!.finish();
    expect(layer.style.transform).toBe("");
    expect(calls).toEqual(["animate", "cancel"]);
    expect(document.documentElement.dataset.framing).toBe("A2");
  });

  it("lands even when a consumer sets onfinish on the animation it was given", () => {
    const { layer, moves, calls } = stage();
    const mine = vi.fn();
    const animation = moveTo(layer, "A", "A2", DESKTOP)!;
    animation.onfinish = mine;
    layer.style.transform = "matrix(1, 0, 0, 1, 0, 0)";
    moves[0]!.finish();
    expect(mine).toHaveBeenCalledTimes(1);
    expect(layer.style.transform).toBe("");
    expect(calls).toEqual(["animate", "cancel"]);
  });

  it("creates no animation to stay where it is, and says so like setFraming", () => {
    for (const framing of ALL) {
      const { layer, calls } = stage();
      layer.style.transform = "matrix(1, 0, 0, 1, 0, 0)";
      expect(moveTo(layer, framing, framing, DESKTOP), framing).toBeNull();
      expect(calls, framing).toEqual([]);
      expect(layer.style.transform, framing).toBe("");
      expect(document.documentElement.dataset.framing, framing).toBe(framing);
    }
  });

  it("still moves, from where it is, when asked to stay while a move runs", () => {
    const { layer, moves, calls, setComputed } = stage();
    moveTo(layer, "A", "B", DESKTOP);
    setComputed("matrix(0.86, 0, 0, 0.86, -600, -300)");
    expect(moveTo(layer, "B", "B", DESKTOP)).not.toBeNull();
    expect(calls).toEqual(["animate", "read", "commit", "cancel", "animate"]);
    expect(moves[1]!.keyframes[0]).toEqual({
      transform: "matrix(0.86, 0, 0, 0.86, -600, -300)",
    });
  });

  it("starts the next move from where the layer is, not from where it was going", () => {
    const { layer, moves } = stage();
    moveTo(layer, "A", "A2", DESKTOP);
    moveTo(layer, "A2", "B", DESKTOP);
    expect(moves[1]!.keyframes[0]).toEqual({
      transform: transformFor("A2", DESKTOP),
    });
  });
});

describe("an interrupted move", () => {
  it("reads the computed transform, then commits it, then cancels, then starts from it", () => {
    const { layer, moves, calls, setComputed } = stage();
    moveTo(layer, "A", "A2", DESKTOP);
    setComputed("matrix(0.93, 0, 0, 0.93, -700.5, -30.25)");
    moveTo(layer, "A2", "WHOLE", DESKTOP);
    expect(calls).toEqual(["animate", "read", "commit", "cancel", "animate"]);
    expect(moves[1]!.keyframes).toEqual([
      { transform: "matrix(0.93, 0, 0, 0.93, -700.5, -30.25)" },
      { transform: transformFor("WHOLE", DESKTOP) },
    ]);
    expect(moves[1]!.options.duration).toBe(700);
  });

  it("chains: a third move starts from the second's pose", () => {
    const { layer, moves, calls, setComputed } = stage();
    moveTo(layer, "A", "A2", DESKTOP);
    setComputed("matrix(0.9, 0, 0, 0.9, -650, -25)");
    moveTo(layer, "A2", "B", DESKTOP);
    setComputed("matrix(0.88, 0, 0, 0.88, -640, -300)");
    moveTo(layer, "B", "A", DESKTOP);
    expect(moves[2]!.keyframes[0]).toEqual({
      transform: "matrix(0.88, 0, 0, 0.88, -640, -300)",
    });
    expect(calls.filter((call) => call === "commit")).toHaveLength(2);
    expect(calls.filter((call) => call === "cancel")).toHaveLength(2);
  });

  it("never lets a replaced move's finish clear the move that replaced it", () => {
    const { layer, moves, calls } = stage();
    moveTo(layer, "A", "A2", DESKTOP);
    moveTo(layer, "A2", "B", DESKTOP);
    layer.style.transform = "matrix(1, 0, 0, 1, 0, 0)";
    calls.length = 0;
    moves[0]!.finish();
    expect(calls).toEqual([]);
    expect(layer.style.transform).toBe("matrix(1, 0, 0, 1, 0, 0)");
  });

  it("falls back to the framing it left when the layer reports no transform", () => {
    const { layer, moves, setComputed } = stage();
    moveTo(layer, "A", "A2", DESKTOP);
    setComputed("none");
    moveTo(layer, "A2", "B", DESKTOP);
    expect(moves[1]!.keyframes[0]).toEqual({
      transform: transformFor("A2", DESKTOP),
    });
  });

  it("does not read, commit or cancel when nothing is running", () => {
    const { layer, calls } = stage();
    moveTo(layer, "A", "B", DESKTOP);
    expect(calls).toEqual(["animate"]);
  });

  it("still cancels and starts from the pose it read when the browser says the layer is not rendered", () => {
    const { layer, moves, calls, setComputed, unrender } = stage();
    moveTo(layer, "A", "A2", DESKTOP);
    setComputed("matrix(0.93, 0, 0, 0.93, -700.5, -30.25)");
    unrender();
    expect(() => moveTo(layer, "A2", "WHOLE", DESKTOP)).not.toThrow();
    expect(calls).toEqual(["animate", "read", "commit", "cancel", "animate"]);
    expect(moves[1]!.keyframes[0]).toEqual({
      transform: "matrix(0.93, 0, 0, 0.93, -700.5, -30.25)",
    });
  });
});

describe("setFraming", () => {
  it("creates no animation and names the framing on the document", () => {
    const { layer, calls } = stage();
    setFraming(layer, "C");
    expect(calls).toEqual([]);
    expect(document.documentElement.dataset.framing).toBe("C");
  });

  it("stops a move that is running and gives the layer back to the stylesheet", () => {
    const { layer, calls } = stage();
    moveTo(layer, "A", "B", DESKTOP);
    layer.style.transform = "matrix(1, 0, 0, 1, 0, 0)";
    calls.length = 0;
    setFraming(layer, "A");
    expect(calls).toEqual(["cancel"]);
    expect(layer.style.transform).toBe("");
    expect(document.documentElement.dataset.framing).toBe("A");
    moveTo(layer, "A", "B", DESKTOP);
    expect(calls).toEqual(["cancel", "animate"]);
  });
});

describe("the first paint", () => {
  const rule = (name: string): string =>
    new RegExp(`html\\[data-framing="${name}"\\] \\{([^}]*)\\}`).exec(
      flat,
    )![1]!;

  function declared(block: string, key: string): number {
    const found = new RegExp(`--${key}: (-?[\\d.]+)(?:px)?;`).exec(block);
    expect(found, key).not.toBeNull();
    return Number(found![1]);
  }

  it("gives each framing's pose to the stylesheet, desktop and phone, as the table has it", () => {
    for (const name of ALL) {
      const block = rule(name);
      const desk = pose(transformFor(name, DESKTOP));
      expect(declared(block, "world-s"), name).toBeCloseTo(desk.s, 6);
      expect(declared(block, "world-x"), name).toBeCloseTo(desk.x, 6);
      expect(declared(block, "world-y"), name).toBeCloseTo(desk.y, 6);
      const phone = pose(transformFor(name, PHONE));
      expect(declared(block, "phone-s"), name).toBeCloseTo(phone.s, 6);
      expect(declared(block, "phone-x"), name).toBeCloseTo(phone.x, 6);
      expect(declared(block, "phone-y"), name).toBeCloseTo(phone.y, 6);
    }
  });

  it("falls back to width steps of 1, 0.85 and 0.7 when no script runs", () => {
    expect(flat).toMatch(/:root \{ --fit: 1; \}/);
    expect(flat).toMatch(
      /@media \(max-width: 1439px\) \{ :root \{ --fit: 0\.85; \} \}/,
    );
    expect(flat).toMatch(
      /@media \(max-width: 1223px\) \{ :root \{ --fit: 0\.7; \} \}/,
    );
  });

  it("lets the phone's rule win over the desktop's, by coming after it", () => {
    expect(
      flat.indexOf("[data-world] { transform-origin: 0 0;"),
    ).toBeGreaterThan(-1);
    expect(flat.indexOf("[data-world] { transform-origin: 0 0;")).toBeLessThan(
      flat.indexOf("@media (width < 700px)"),
    );
  });

  it("frames the phone's window below 700 px with the phone's poses, on the sheet and not the world", () => {
    expect(flat).toMatch(
      /@media \(width < 700px\) \{[^@]*\[data-world\] \{ transform: none; \}/,
    );
    expect(flat).toMatch(
      /@media \(width < 700px\) \{[^@]*\[data-sheet\] \{[^}]*touch-action: none;[^}]*var\(--phone-s\)/,
    );
    expect(flat).toMatch(
      /\[data-world\] \{[^}]*transform-origin: 0 0;[^}]*var\(--world-s\)/,
    );
  });
});

describe("FIT_SCRIPT", () => {
  function run(width: number, height: number) {
    const properties = new Map<string, string>();
    const attributes = new Set<string>();
    const listeners = new Map<string, () => void>();
    const root = {
      style: {
        setProperty: (name: string, value: string) =>
          properties.set(name, value),
      },
      toggleAttribute: (name: string, force: boolean) =>
        force ? attributes.add(name) : attributes.delete(name),
    };
    const view = {
      innerWidth: width,
      innerHeight: height,
      addEventListener: (type: string, listener: () => void) =>
        listeners.set(type, listener),
    };
    new Function("document", "window", FIT_SCRIPT)(
      { documentElement: root },
      view,
    );
    return {
      fit: () => properties.get("--fit"),
      phone: () => attributes.has("data-phone"),
      resize: (w: number, h: number) => {
        view.innerWidth = w;
        view.innerHeight = h;
        listeners.get("resize")!();
      },
    };
  }

  it("is hashed for the content security policy and is safe inside a script element", () => {
    const digest = createHash("sha256").update(FIT_SCRIPT).digest("base64");
    expect(FIT_SCRIPT_HASH).toBe(`'sha256-${digest}'`);
    expect(FIT_SCRIPT).not.toMatch(/<\/script|<!--/i);
  });

  it("leaves no binding behind, so a second script may declare the same names", () => {
    expect(FIT_SCRIPT.startsWith("{")).toBe(true);
    expect(FIT_SCRIPT.endsWith("}")).toBe(true);
    const view = { innerWidth: 1440, innerHeight: 900, addEventListener() {} };
    const root = { style: { setProperty() {} }, toggleAttribute() {} };
    expect(() =>
      new Function("document", "window", `${FIT_SCRIPT}${FIT_SCRIPT}`)(
        { documentElement: root },
        view,
      ),
    ).not.toThrow();
  });

  it("sets --fit and data-phone to what fitOf says, for every kind of viewport", () => {
    for (const [width, height] of [
      [1440, 900],
      [1280, 720],
      [1920, 1080],
      [2560, 1080],
      [900, 1000],
      [700, 900],
      [699, 900],
      [430, 932],
      [390, 844],
      [360, 640],
    ] as const) {
      const ran = run(width, height);
      const { fit, phone } = fitOf({ width, height });
      expect(ran.fit(), `${width} × ${height}`).toBe(String(fit));
      expect(ran.phone(), `${width} × ${height}`).toBe(phone);
    }
  });

  it("updates both when the window is resized", () => {
    const ran = run(1440, 900);
    expect([ran.fit(), ran.phone()]).toEqual(["1", false]);
    ran.resize(360, 640);
    expect([ran.fit(), ran.phone()]).toEqual([String(360 / 390), true]);
    ran.resize(1280, 720);
    expect([ran.fit(), ran.phone()]).toEqual(["0.8", false]);
  });
});

interface Run {
  name: string;
  keyframes: Keyframe[];
  options: KeyframeAnimationOptions;
  cancelled: boolean;
}

function phoneStage() {
  const runs: Run[] = [];
  const calls: string[] = [];
  const computed = new Map<Element, string>();
  const make = (name: string, parent: HTMLElement): HTMLElement => {
    const el = document.createElement("div");
    el.dataset.name = name;
    parent.append(el);
    el.animate = ((
      keyframes: Keyframe[],
      options: KeyframeAnimationOptions,
    ) => {
      const run: Run = { name, keyframes, options, cancelled: false };
      runs.push(run);
      const listeners: (() => void)[] = [];
      const animation = {
        addEventListener: (type: string, listener: () => void) => {
          if (type === "finish") listeners.push(listener);
        },
        commitStyles: () => calls.push(`commit ${name}`),
        cancel: () => {
          run.cancelled = true;
          calls.push(`cancel ${name}`);
        },
        finish: () => {
          for (const listener of listeners) listener();
        },
      };
      return animation as unknown as Animation;
    }) as typeof el.animate;
    return el;
  };
  const layer = make("world", document.body);
  layer.setAttribute("data-world", "");
  const sheet = make("sheet", layer);
  sheet.setAttribute("data-sheet", "");
  const curtain = make("curtain", layer);
  curtain.setAttribute("data-curtain", "");
  const a = make("card A", layer);
  a.setAttribute("data-detail", "A");
  const b = make("card B", layer);
  b.setAttribute("data-detail", "B");
  vi.spyOn(window, "getComputedStyle").mockImplementation(
    (el) => ({ transform: computed.get(el) ?? "none" }) as CSSStyleDeclaration,
  );
  return {
    runs,
    calls,
    layer,
    sheet,
    curtain,
    a,
    b,
    still: (el: Element, value: string) => computed.set(el, value),
    of: (name: string) => runs.filter((run) => run.name === name),
  };
}

describe("where a phone's card sits", () => {
  it("is 290 under the window, 200 for the code views and 340 for the hand-off and the release", () => {
    expect(
      Object.fromEntries(ALL.map((name) => [name, cardTop(name)])),
    ).toEqual({
      WHOLE: 340,
      A: 290,
      A2: 200,
      B: 290,
      LOCK: 290,
      C: 290,
      N: 290,
      OFF: 290,
      TABLE: 290,
      SHEET: 290,
      MAIN: 290,
      D: 290,
      X: 290,
      PARTS: 290,
      OVERVIEW: 290,
    });
  });

  it("is the stylesheet's --card-y for each framing, so a page with no script puts it there", () => {
    for (const name of ALL) {
      const block = new RegExp(
        `html\\[data-framing="${name}"\\] \\{([^}]*)\\}`,
      ).exec(flat)![1]!;
      expect(block, name).toContain(`--card-y: ${cardTop(name)}px;`);
    }
    expect(flat).toMatch(/:root \{ --fit: 1; --card-y: 290px; \}/);
  });

  it("shows the active detail alone, by the framing the document names", () => {
    const shown = (at: string, framings: string[]) => {
      for (const name of framings) {
        expect(flat, `${at} at ${name}`).toContain(
          `html[data-framing="${name}"] [data-detail="${at}"]`,
        );
      }
    };
    shown("A", ["A", "A2", "WHOLE"]);
    shown("B", ["B", "LOCK"]);
    shown("C", ["C"]);
    shown("N", ["N"]);
    shown("OFF", ["OFF"]);
    shown("TABLE", ["TABLE"]);
    shown("SHEET", ["SHEET"]);
    expect(flat).toMatch(
      /@media \(width < 700px\) \{ \[data-detail\] \{ display: none; \}/,
    );
  });
});

describe("a phone's camera", () => {
  it("moves the sheet, not the world that holds the cards", () => {
    const stage = phoneStage();
    moveTo(stage.layer, "A", "C", PHONE);
    expect(stage.of("world")).toEqual([]);
    expect(stage.of("sheet")).toHaveLength(1);
    expect(stage.of("sheet")[0]!.keyframes).toEqual([
      { transform: transformFor("A", PHONE) },
      { transform: transformFor("C", PHONE) },
    ]);
  });

  it("raises the card 290 to 200 with the push-in, on the camera's own duration and ease", () => {
    const stage = phoneStage();
    moveTo(stage.layer, "A", "A2", PHONE);
    const [card] = stage.of("card A");
    expect(card!.keyframes).toEqual([
      { transform: "translateY(90px)" },
      { transform: "translateY(0px)" },
    ]);
    expect(card!.options.duration).toBe(640);
    expect(card!.options.easing).toBe(EASE.draft);
    expect(stage.of("sheet")[0]!.options.duration).toBe(640);
  });

  it("drops it back with the pull-back", () => {
    const stage = phoneStage();
    moveTo(stage.layer, "A2", "A", PHONE);
    expect(stage.of("card A")[0]!.keyframes[0]).toEqual({
      transform: "translateY(-90px)",
    });
    expect(stage.of("card A")[0]!.options.duration).toBe(560);
  });

  it("drops it to 340 as the window pulls out to the whole sheet, after the same delay", () => {
    const stage = phoneStage();
    moveTo(stage.layer, "A", "WHOLE", PHONE, 120);
    const [card] = stage.of("card A");
    expect(card!.keyframes[0]).toEqual({ transform: "translateY(-50px)" });
    expect(card!.options).toMatchObject({
      delay: 120,
      duration: 700,
      fill: "backwards",
    });
    expect(stage.of("sheet")[0]!.options.delay).toBe(120);
  });

  it("raises it again from 340 when the sheet is mended", () => {
    const stage = phoneStage();
    moveTo(stage.layer, "WHOLE", "A", PHONE);
    expect(stage.of("card A")[0]!.keyframes[0]).toEqual({
      transform: "translateY(50px)",
    });
  });

  it("leaves a card where it is when the camera moves and the card does not", () => {
    const stage = phoneStage();
    moveTo(stage.layer, "A", "B", PHONE);
    moveTo(stage.layer, "B", "C", PHONE);
    expect(stage.of("card A")).toEqual([]);
    expect(stage.of("card B")).toEqual([]);
  });

  it("starts an interrupted card from where it is on the glass", () => {
    const stage = phoneStage();
    moveTo(stage.layer, "A", "A2", PHONE);
    stage.still(stage.a, "matrix(1, 0, 0, 1, 0, 40)");
    stage.still(stage.sheet, "matrix(1, 0, 0, 1, 0, 0)");
    moveTo(stage.layer, "A2", "A", PHONE);
    const [first, second] = stage.of("card A");
    expect(first!.cancelled).toBe(true);
    expect(second!.keyframes[0]).toEqual({ transform: "translateY(-50px)" });
  });

  it("asks the desktop's layer for the move and leaves the cards alone", () => {
    const stage = phoneStage();
    moveTo(stage.layer, "A", "A2", DESKTOP);
    expect(stage.of("world")).toHaveLength(1);
    expect(stage.of("sheet")).toEqual([]);
    expect(stage.of("card A")).toEqual([]);
  });

  it("gives the sheet back to the stylesheet when the move lands, and stops a card's glide on setFraming", () => {
    const stage = phoneStage();
    moveTo(stage.layer, "A", "A2", PHONE);
    stage.sheet.style.transform = "matrix(1, 0, 0, 1, 0, 0)";
    setFraming(stage.layer, "A2");
    expect(stage.sheet.style.transform).toBe("");
    expect(stage.of("card A")[0]!.cancelled).toBe(true);
    expect(stage.of("sheet")[0]!.cancelled).toBe(true);
  });
});

describe("the keyboard", () => {
  const KEYBOARD: Viewport = { width: 390, height: 844, keyboard: true };

  it("lifts the pose 90 px, so the pawl stays in a window 120 high, on a phone only", () => {
    const shut = pose(transformFor("A", PHONE));
    const open = pose(transformFor("A", KEYBOARD));
    expect(open.x).toBe(shut.x);
    expect(open.s).toBe(shut.s);
    expect(open.y).toBeCloseTo(shut.y - 90, 6);
    const tip = (at: { y: number; s: number }) => at.y + PAWL_TIP.y * at.s;
    expect(tip(shut)).toBeCloseTo(150, 6);
    expect(tip(open)).toBeGreaterThan(0);
    expect(tip(open)).toBeLessThan(120);
    const narrow = pose(transformFor("A", { ...KEYBOARD, width: 360 }));
    const narrowShut = pose(transformFor("A", { width: 360, height: 640 }));
    expect(narrow.y).toBeCloseTo(narrowShut.y - 90 * (360 / 390), 6);
    expect(transformFor("A", { ...DESKTOP, keyboard: true })).toBe(
      transformFor("A", DESKTOP),
    );
  });

  it("shrinks the window to 120 in 200 ms on ease/out, by the sheet and a curtain, and moves no card", () => {
    const stage = phoneStage();
    setFraming(stage.layer, "A");
    stage.runs.length = 0;
    setKeyboard(stage.layer, true, PHONE);
    expect(document.documentElement).toHaveAttribute("data-keyboard");
    const [sheet] = stage.of("sheet");
    expect(sheet!.keyframes).toEqual([
      { transform: transformFor("A", PHONE) },
      { transform: transformFor("A", { ...PHONE, keyboard: true }) },
    ]);
    expect(sheet!.options).toMatchObject({
      delay: 0,
      duration: 200,
      easing: EASE.out,
    });
    const [curtain] = stage.of("curtain");
    expect(curtain!.keyframes).toEqual([
      { transform: "translateY(170px)" },
      { transform: "translateY(0px)" },
    ]);
    expect(curtain!.options).toMatchObject({ duration: 200, easing: EASE.out });
    expect(stage.of("card A")).toEqual([]);
    expect(stage.of("card B")).toEqual([]);
    expect(stage.of("world")).toEqual([]);
  });

  it("gives the window back when the keyboard goes", () => {
    const stage = phoneStage();
    setFraming(stage.layer, "B");
    setKeyboard(stage.layer, true, PHONE);
    stage.runs.length = 0;
    setKeyboard(stage.layer, false, PHONE);
    expect(document.documentElement).not.toHaveAttribute("data-keyboard");
    expect(stage.of("sheet")[0]!.keyframes).toEqual([
      { transform: transformFor("B", { ...PHONE, keyboard: true }) },
      { transform: transformFor("B", PHONE) },
    ]);
    expect(stage.of("curtain")[0]!.keyframes).toEqual([
      { transform: "translateY(0px)" },
      { transform: "translateY(170px)" },
    ]);
  });

  it("does nothing twice, and nothing at all on a desktop", () => {
    const stage = phoneStage();
    setKeyboard(stage.layer, true, PHONE);
    stage.runs.length = 0;
    setKeyboard(stage.layer, true, PHONE);
    expect(stage.runs).toEqual([]);
    document.documentElement.removeAttribute("data-keyboard");
    setKeyboard(stage.layer, true, DESKTOP);
    expect(document.documentElement).not.toHaveAttribute("data-keyboard");
    expect(stage.runs).toEqual([]);
  });

  it("takes a move that is running from where it is, and lands it on the lifted pose", () => {
    const stage = phoneStage();
    moveTo(stage.layer, "A", "A2", PHONE);
    stage.still(stage.sheet, "matrix(0.45, 0, 0, 0.45, -10, -20)");
    stage.runs.length = 0;
    setKeyboard(stage.layer, true, PHONE);
    expect(stage.calls).toContain("commit sheet");
    expect(stage.of("sheet")[0]!.keyframes).toEqual([
      { transform: "matrix(0.45, 0, 0, 0.45, -10, -20)" },
      { transform: transformFor("A2", { ...PHONE, keyboard: true }) },
    ]);
  });

  it("keeps the lifted pose in the stylesheet for the page that has no script", () => {
    expect(flat).toMatch(
      /html\[data-keyboard\] \{ --kb-y: calc\(-90px \* var\(--fit\)\); \}/,
    );
    expect(flat).toMatch(
      /var\(--phone-y\) \* var\(--fit\) \+ var\(--kb-y, 0px\)/,
    );
    expect(flat).toMatch(/\[data-curtain\] \{[^}]*translateY\(170px\)/);
    expect(flat).toMatch(
      /html\[data-keyboard\] \[data-curtain\] \{[^}]*translateY\(0px\)/,
    );
  });
});

describe("the phone's table", () => {
  it("shows the revision table whole in the 290-high window, large enough to read", () => {
    const table = onScreen("TABLE", PHONE, REVISIONS);
    expect(table.left).toBeGreaterThanOrEqual(0);
    expect(table.top).toBeGreaterThanOrEqual(0);
    expect(table.right).toBeLessThanOrEqual(390);
    expect(table.bottom).toBeLessThanOrEqual(290);
    expect(PHONE_FRAMINGS.TABLE.s).toBe(0.9);
    expect((table.left + table.right) / 2).toBeCloseTo(195, 6);
  });
});
