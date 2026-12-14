import type { CSSProperties } from "react";

export const WORLD = { w: 2800, h: 2000 } as const;

export const BORDER = {
  outer: { x: 16, y: 16, w: 2768, h: 1968 },
  inner: { x: 40, y: 40, w: 2720, h: 1920 },
} as const;

export const ZONES = {
  columns: 10,
  rows: 6,
  columnW: 272,
  rowH: 320,
  tick: 24,
} as const;

export const WHEEL = {
  cx: 760,
  cy: 900,
  tip: 360,
  root: 318,
  teeth: 24,
  ring: 270,
  dashed: 306,
  hub: 100,
  bore: 44,
  holes: { r: 50, at: 205, every: 60 },
} as const;

export const WHEEL_EXTRAS = {
  index: { at: 288, r: 9 },
  keyway: { x: 752, y: 850, w: 16, h: 12 },
  screws: { at: 72, from: 90, every: 120, count: 3 },
} as const;

const TOOTH = { hook: 15, tipLand: 1.6, rootLand: 2 } as const;

export const HATCHING = { id: "world-hatch", pitch: 10, angle: 45 } as const;

export const SCREW = { r: 8, slot: 5, stroke: 1.5 } as const;

export const PAWL_BOX = { x: 730, y: 496, w: 278, h: 86 } as const;
export const PAWL_PIVOT = { x: 980, y: 540 } as const;
export const PAWL_TIP = { x: 760, y: 582 } as const;

export const SAFETY_PIN = { cx: 800, cy: 487.1, r: 9, travel: 40 } as const;

export const PAWL_SHAPE = {
  body: "M759.8 581.9L748.4 539.4Q751 530 768 528Q870 522 958 553L986 567L992 513Q880 488 760 500Q734 506 730 530L740 566Q746 580 759.8 581.9Z",
  boss: 28,
  disc: 13,
  pin: 5,
} as const;

export const SPRING = {
  from: { x: 1024, y: 452 },
  control: { x: 950, y: 430 },
  to: { x: 884, y: 494 },
  clamp: { x: 1030, y: 452 },
  width: 7,
  core: 3,
  ratio: 0.77,
} as const;

export const FRAME_LUG = {
  d: "M1000 430L1095 430L1095 610L1000 610L1000 578L986 570L986 510L1000 498Z",
  screws: [
    { x: 1072, y: 455 },
    { x: 1060, y: 585 },
  ],
} as const;

const TAG_HALF = 66;

export const TAG_HANG = {
  x: PAWL_PIVOT.x - TAG_HALF,
  y: PAWL_PIVOT.y,
} as const;

export const HEADER = {
  brand: { x: 80, y: 80, w: 112, h: 32 },
  title: { x: 80, y: 128 },
  issuer: { x: 80, y: 150, gap: 62.4 },
} as const;

export const MARK = {
  size: 32,
  wheel:
    "M7.86 13.4L12.4 8.06L12.99 8.21L13.12 10.91L20.11 10.34L20.41 10.86L18.6 12.86L23.94 17.4L23.79 17.99L21.09 18.12L21.66 25.11L21.14 25.41L19.14 23.6L14.6 28.94L14.01 28.79L13.88 26.09L6.89 26.66L6.59 26.14L8.4 24.14L3.06 19.6L3.21 19.01L5.91 18.88L5.34 11.89L5.86 11.59Z",
  hub: { cx: 13.5, cy: 18.5, r: 3 },
  pawl: "M24.92 4.85L14.43 10.05L26.08 11.15Z",
  pin: { cx: 25.5, cy: 8, r: 3.4 },
  dot: { cx: 25.5, cy: 8, r: 1.2 },
  wheelStroke: 2,
  pawlStroke: 1.5,
} as const;

export const MAIN_VIEW = { x: 560, y: 1300 } as const;

export const RELEASE_LIFT = 24;

export const CALLOUT = {
  A: {
    cx: 790,
    cy: 560,
    r: 92,
    leader: [
      [866, 508],
      [930, 440],
    ],
    balloon: { cx: 944, cy: 428 },
  },
  B: {
    cx: 760,
    cy: 900,
    r: 132,
    leader: [
      [880, 960],
      [980, 1020],
    ],
    balloon: { cx: 994, cy: 1024 },
  },
  balloonR: 18,
} as const;

export const CUT = {
  y: 1110,
  x1: 300,
  x2: 1130,
  dash: "40 8 6 8",
  end: 40,
  ends: [300, 1090],
  arrow: { w: 16, h: 40, dy: 2 },
  arrows: [312, 1102],
  letter: { dx: 20, dy: 40 },
} as const;

export const DETAIL = {
  A: { x: 1300, y: 120, w: 960, h: 700 },
  B: { x: 1300, y: 900, w: 960, h: 640 },
  C: { x: 100, y: 1360, w: 1140, h: 580 },
} as const;

export const DETAIL_N = { x: 2393.75, y: 830, w: 350, h: 135.625 } as const;
export const DETAIL_OFF = { x: 2500, y: 1300, w: 1680, h: 1050 } as const;
export const DETAIL_TABLE = { x: 2400, y: 410, w: 340, h: 60 } as const;

export const SHEETS = { x: 4300, y: 0, w: 1414, h: 2000, under: 40 } as const;
export const DETAIL_SHEET = {
  x: SHEETS.x,
  y: SHEETS.y,
  w: SHEETS.w,
  h: SHEETS.h,
} as const;
export const SHEET_ZONES = { columns: 4, rows: 6 } as const;

export const DETAIL_D = {
  cx: 1780,
  cy: 1760,
  r: 165,
  scale: 2.6,
  at: { x: 756, y: 556 },
  clip: "world-detail-d",
  head: { x: 1969, y: 1720, text: "DETAIL D" },
  state: {
    x: 1969,
    y: 1744,
    engaged: "PAWL ENGAGED · SCALE 2.6 : 1",
    clear: "PAWL CLEAR · SCALE 2.6 : 1",
  },
  notes: [{ x: 1969, y: 1766, text: "THE LOAD PULLS THE PAWL IN" }],
  angle: { x: 1758, y: 1652, text: "15°" },
  force: { x: 1826, y: 1766, text: "F" },
  axis: 60,
  arc: 50,
  load: {
    from: { x: 790, y: 560 },
    to: { x: 768, y: 560 },
    head: { length: 5, half: 2.2 },
  },
} as const;

export const PARTS_LIST = {
  x: 2393,
  y: 1010,
  w: 350,
  row: 28,
  pad: 8,
  columns: [44, 225, 314],
  title: 10,
  rows: 9,
} as const;

export const POINTER_D = {
  from: { x: 742, y: 566 },
  to: { x: 690, y: 520 },
  head: { length: 10, half: 3 },
  label: { x: 672, y: 514 },
} as const;

export const DETAIL_LABELS = {
  A: {
    head: "DETAIL A",
    note: "SIGN-IN · SCALE 2 : 1",
    x: 1300,
    y: 836,
    noteX: 1410,
  },
  B: {
    head: "DETAIL B",
    note: "YOUR KEY · SCALE 2 : 1",
    x: 1300,
    y: 1556,
    noteX: 1411,
  },
  C: {
    head: "SECTION C–C",
    note: "WHAT CROSSES OVER TO AN OUTSIDE APP",
    x: 100,
    y: 1318,
    noteX: 258,
  },
} as const;

export const HATCH = {
  top: { x: 100, y: 1360, w: 1140, h: 40 },
  bottom: { x: 100, y: 1900, w: 1140, h: 40 },
  step: 8,
} as const;

export const REVISIONS = { x: 2400, y: 120, w: 340, h: 300 } as const;

export const REVISION_GRID = {
  titleY: 98,
  head: 30,
  row: 45,
  rows: 6,
  columns: [50, 210, 80],
} as const;

export const NOTES = {
  x: 2400,
  w: 340,
  headingY: 470,
  items: [
    { n: 1, y: 512 },
    { n: 2, y: 554 },
    { n: 3, y: 596 },
    { n: 4, y: 638 },
    { n: 5, y: 666 },
    { n: 6, y: 694 },
    { n: 7, y: 736 },
  ],
} as const;

export const TITLE_BLOCK = { x: 2300, y: 1742.8, w: 440, h: 197.3 } as const;

export const BASELINE = { label: 11.3, data: 14, heading: 23 } as const;

type Rect = { x: number; y: number; w: number; h: number };

export function turnAbout(
  origin: { x: number; y: number },
  degrees: number,
): CSSProperties {
  return {
    transformBox: "view-box",
    transformOrigin: `${origin.x}px ${origin.y}px`,
    transform: `rotate(${degrees}deg)`,
  };
}

export function followAbout(
  origin: { x: number; y: number },
  ratio: number,
  degrees: number,
): CSSProperties {
  return {
    ...turnAbout(origin, ratio * degrees),
    "--ratio": ratio,
  } as CSSProperties;
}

export interface Point {
  x: number;
  y: number;
}

const HUB: Point = { x: WHEEL.cx, y: WHEEL.cy };

const radians = (degrees: number): number => (degrees * Math.PI) / 180;
const trim = (n: number): number => Math.round(n * 100) / 100;
const spot = (p: Point): string => `${trim(p.x)} ${trim(p.y)}`;

function ray(centre: Point, r: number, theta: number): Point {
  return {
    x: centre.x + r * Math.cos(theta),
    y: centre.y + r * Math.sin(theta),
  };
}

function onCircle(centre: Point, r: number, degrees: number): Point {
  return ray(centre, r, radians(degrees));
}

function hookOffset(tip: number, root: number): number {
  return (
    (Math.atan(((tip - root) * Math.tan(radians(TOOTH.hook))) / tip) * 180) /
    Math.PI
  );
}

function toothAt(
  centre: Point,
  tip: number,
  root: number,
  teeth: number,
  index: number,
): [Point, Point, Point, Point, Point] {
  const step = 360 / teeth;
  const hook = hookOffset(tip, root);
  const from = -90 + index * step;
  return [
    onCircle(centre, root, from),
    onCircle(centre, tip, from - hook),
    onCircle(centre, tip, from - hook + TOOTH.tipLand),
    onCircle(centre, root, from + step - TOOTH.rootLand),
    onCircle(centre, root, from + step),
  ];
}

export function toothPoints(
  centre: Point,
  tip: number,
  root: number,
  teeth: number,
): string {
  return toothAt(centre, tip, root, teeth, 0).map(spot).join(" ");
}

export function ratchetPath(
  centre: Point,
  tip: number,
  root: number,
  teeth: number,
): string {
  let d = "";
  for (let index = 0; index < teeth; index += 1) {
    const [base, hook, land, back, end] = toothAt(
      centre,
      tip,
      root,
      teeth,
      index,
    );
    d += index === 0 ? `M${spot(base)}` : "";
    d += `L${spot(hook)}A${tip} ${tip} 0 0 1 ${spot(land)}`;
    d += `L${spot(back)}A${root} ${root} 0 0 1 ${spot(end)}`;
  }
  return `${d}Z`;
}

export const WHEEL_PATH = ratchetPath(HUB, WHEEL.tip, WHEEL.root, WHEEL.teeth);

const PAWL_STEPS = 40;

function trace(d: string, steps: number): Point[] {
  const points: Point[] = [];
  let start: Point = { x: 0, y: 0 };
  let at = start;
  for (const [, op, rest] of d.matchAll(/([MLQZ])([^MLQZ]*)/gu)) {
    const v = (rest?.match(/-?\d*\.?\d+/gu) ?? []).map(Number);
    if (op === "M") {
      start = at = { x: v[0] ?? 0, y: v[1] ?? 0 };
      points.push(at);
      continue;
    }
    const end = op === "Z" ? start : { x: v.at(-2) ?? 0, y: v.at(-1) ?? 0 };
    const via = op === "Q" ? { x: v[0] ?? 0, y: v[1] ?? 0 } : null;
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      const s = 1 - t;
      points.push(
        via === null
          ? { x: at.x + (end.x - at.x) * t, y: at.y + (end.y - at.y) * t }
          : {
              x: s * s * at.x + 2 * t * s * via.x + t * t * end.x,
              y: s * s * at.y + 2 * t * s * via.y + t * t * end.y,
            },
      );
    }
    at = end;
  }
  return points;
}

const PAWL_EDGE = trace(PAWL_SHAPE.body, PAWL_STEPS);
const PAWL_COARSE = trace(PAWL_SHAPE.body, PAWL_STEPS / 4);

function turner(centre: Point, degrees: number): (p: Point) => Point {
  const cos = Math.cos(radians(degrees));
  const sin = Math.sin(radians(degrees));
  return (p) => {
    const dx = p.x - centre.x;
    const dy = p.y - centre.y;
    return {
      x: centre.x + dx * cos - dy * sin,
      y: centre.y + dx * sin + dy * cos,
    };
  };
}

const about = (p: Point, centre: Point, degrees: number): Point =>
  turner(centre, degrees)(p);

export function pawlOutline(lift: number): Point[] {
  return PAWL_EDGE.map(turner(PAWL_PIVOT, lift));
}

const fromHub = (p: Point): number => Math.hypot(p.x - HUB.x, p.y - HUB.y);

export function pawlReach(lift: number): number {
  return Math.min(...pawlOutline(lift).map(fromHub));
}

const [FACE_ROOT, FACE_TIP] = toothAt(
  HUB,
  WHEEL.tip,
  WHEEL.root,
  WHEEL.teeth,
  0,
);

function faceAt(r: number): number {
  const d = { x: FACE_TIP.x - FACE_ROOT.x, y: FACE_TIP.y - FACE_ROOT.y };
  const f = { x: FACE_ROOT.x - HUB.x, y: FACE_ROOT.y - HUB.y };
  const a = d.x * d.x + d.y * d.y;
  const b = 2 * (f.x * d.x + f.y * d.y);
  const c = f.x * f.x + f.y * f.y - r * r;
  const t = (-b + Math.sqrt(Math.max(0, b * b - 4 * a * c))) / (2 * a);
  return (Math.atan2(f.y + t * d.y, f.x + t * d.x) * 180) / Math.PI;
}

export function backlash(wheel = 0, lift = 0): number {
  const pitch = 360 / WHEEL.teeth;
  let room = Infinity;
  for (const p of pawlOutline(lift)) {
    const r = fromHub(p);
    if (r >= WHEEL.tip) continue;
    const bearing = (Math.atan2(p.y - HUB.y, p.x - HUB.x) * 180) / Math.PI;
    const gap = faceAt(Math.max(r, WHEEL.root)) + wheel - bearing;
    room = Math.min(room, ((gap % pitch) + pitch) % pitch);
  }
  return room;
}

export const BACKLASH_DEG = backlash();

const PITCH = 360 / WHEEL.teeth;

function bisect(
  low: number,
  high: number,
  ok: (x: number) => boolean,
  steps = 12,
): number {
  let [bad, good] = [low, high];
  for (let step = 0; step < steps; step += 1) {
    const middle = (bad + good) / 2;
    if (ok(middle)) good = middle;
    else bad = middle;
  }
  return good;
}

export const NOSE_CLEAR = bisect(
  0,
  90,
  (lift) => pawlReach(lift) >= WHEEL.tip,
  40,
);

const SEAT_EDGE = 1e-3;

const reaches = (lift: number): boolean =>
  pawlReach(lift) >= WHEEL.tip + SEAT_EDGE;

const CLEAR_ABOVE = bisect(0, 90, reaches, 40);
const CLEAR_BELOW = bisect(0, -180, reaches, 40);

export function engaged(lift: number): boolean {
  const turn = ((((lift + 180) % 360) + 360) % 360) - 180;
  return turn < CLEAR_ABOVE && turn > CLEAR_BELOW;
}

const [, , BACK_TIP, BACK_ROOT] = toothAt(
  HUB,
  WHEEL.tip,
  WHEEL.root,
  WHEEL.teeth,
  0,
);

const cross = (a: Point, b: Point, p: Point): number =>
  (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

const BODY = ((corners: Point[]) => ({
  x: corners.reduce((sum, p) => sum + p.x, 0) / corners.length,
  y: corners.reduce((sum, p) => sum + p.y, 0) / corners.length,
}))(toothAt(HUB, WHEEL.tip, WHEEL.root, WHEEL.teeth, 0).slice(0, 4));
const FACE_SIDE = Math.sign(cross(FACE_ROOT, FACE_TIP, BODY));
const BACK_SIDE = Math.sign(cross(BACK_TIP, BACK_ROOT, BODY));
const LEAD = -90 - hookOffset(WHEEL.tip, WHEEL.root);
const HOME = Array.from({ length: WHEEL.teeth }, (_, k) =>
  turner(HUB, -k * PITCH),
);

function inTooth(p: Point): boolean {
  const r = fromHub(p);
  if (r >= WHEEL.tip) return false;
  if (r <= WHEEL.root) return true;
  const bearing = (Math.atan2(p.y - HUB.y, p.x - HUB.x) * 180) / Math.PI;
  const k = Math.floor((bearing - LEAD) / PITCH);
  const q = HOME[((k % WHEEL.teeth) + WHEEL.teeth) % WHEEL.teeth]!(p);
  return (
    cross(FACE_ROOT, FACE_TIP, q) * FACE_SIDE >= 0 &&
    cross(BACK_TIP, BACK_ROOT, q) * BACK_SIDE >= 0
  );
}

const CORNERS: Point[] = Array.from({ length: WHEEL.teeth }, (_, index) =>
  toothAt(HUB, WHEEL.tip, WHEEL.root, WHEEL.teeth, index).slice(0, 4),
).flat();

function enclosedBy(polygon: readonly Point[], p: Point): boolean {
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

const NEAR = 2;

let nose: Point[] | null = null;

function noseOf(): Point[] {
  nose ??= PAWL_COARSE.filter((p) =>
    [0, NOSE_CLEAR / 2, NOSE_CLEAR].some(
      (lift) => fromHub(about(p, PAWL_PIVOT, lift)) < WHEEL.tip + NEAR,
    ),
  );
  return nose;
}

export function fits(wheel: number, lift: number): boolean {
  const near = noseOf().map(turner(PAWL_PIVOT, lift));
  const back = turner(HUB, -wheel);
  for (const p of near) {
    if (fromHub(p) < WHEEL.tip && inTooth(back(p))) return false;
  }
  const xs = near.map((p) => p.x);
  const ys = near.map((p) => p.y);
  const [left, right] = [Math.min(...xs), Math.max(...xs)];
  const [top, bottom] = [Math.min(...ys), Math.max(...ys)];
  let pawl: Point[] | null = null;
  const forth = turner(HUB, wheel);
  for (const corner of CORNERS) {
    const p = forth(corner);
    if (p.x < left || p.x > right || p.y < top || p.y > bottom) continue;
    pawl ??= PAWL_COARSE.map(turner(PAWL_PIVOT, lift));
    if (enclosedBy(pawl, p)) return false;
  }
  return true;
}

export const TABLE_STEP = 0.1;
const SEARCH = 0.1;

interface Bound {
  limit: number;
  what: string;
}

const LIFT_BOUND: Bound = {
  limit: NOSE_CLEAR,
  what: "pawl lift (deg) up to NOSE_CLEAR",
};
const TURN_BOUND: Bound = {
  limit: PITCH,
  what: "wheel turn (deg) up to one pitch",
};

function lowest(
  from: number,
  ok: (x: number) => boolean,
  { limit, what }: Bound,
): number {
  let at = from;
  while (!ok(at)) {
    if (at >= limit) {
      const error = new Error(`no ${what} fits, from ${from} to ${limit}`);
      error.name = "NoFit";
      throw error;
    }
    at = Math.min(limit, at + SEARCH);
  }
  return at === from ? from : bisect(Math.max(from, at - SEARCH), at, ok);
}

function climb(
  length: number,
  ok: (index: number, x: number) => boolean,
  bound: Bound,
): number[] {
  const table: number[] = [];
  for (let index = 0; index < length; index += 1) {
    table.push(lowest(table.at(-1) ?? 0, (x) => ok(index, x), bound));
  }
  return table;
}

export function camTables(
  check: (wheel: number, lift: number) => boolean = fits,
): { ride: number[]; yield: number[] } {
  return {
    ride: climb(
      Math.round(PITCH / TABLE_STEP) + 1,
      (index, lift) => check(index * TABLE_STEP, lift),
      LIFT_BOUND,
    ),
    yield: climb(
      Math.ceil(NOSE_CLEAR / TABLE_STEP) + 1,
      (index, at) => check(at, Math.min(index * TABLE_STEP, NOSE_CLEAR)),
      TURN_BOUND,
    ),
  };
}

export function involute(
  centre: Point,
  module: number,
  teeth: number,
  rotation: number,
): { d: string; pitch: number; tip: number; root: number } {
  const pitch = (module * teeth) / 2;
  const base = pitch * Math.cos(radians(20));
  const tip = pitch + module;
  const root = pitch - 1.25 * module;
  const inv = (a: number): number => Math.tan(a) - a;
  const half = Math.PI / (2 * teeth) + inv(radians(20));
  const from = Math.max(base, root);
  const bearing = (p: Point): number =>
    Math.atan2(p.y - centre.y, p.x - centre.x);
  const side = (sign: 1 | -1, middle: number, at: number): Point => {
    const r = from + ((tip - from) * at) / 6;
    const alpha = Math.acos(Math.min(1, base / r));
    return ray(centre, r, middle + sign * (half - inv(alpha)));
  };
  const arc = (r: number, to: Point): string =>
    `A${trim(r)} ${trim(r)} 0 0 1 ${spot(to)}`;
  let d = "";
  for (let index = 0; index < teeth; index += 1) {
    const middle = radians(rotation) + (2 * Math.PI * index) / teeth;
    const footLeft = side(-1, middle, 0);
    const footRight = side(1, middle, 0);
    if (index === 0)
      d += `M${spot(ray(centre, root, middle - Math.PI / teeth))}`;
    d += arc(root, ray(centre, root, bearing(footLeft)));
    for (let at = 0; at <= 6; at += 1) d += `L${spot(side(-1, middle, at))}`;
    d += arc(tip, side(1, middle, 6));
    for (let at = 5; at >= 0; at -= 1) d += `L${spot(side(1, middle, at))}`;
    d += `L${spot(ray(centre, root, bearing(footRight)))}`;
    d += arc(root, ray(centre, root, middle + Math.PI / teeth));
  }
  return { d: `${d}Z`, pitch, tip, root };
}

export interface Gear {
  name: "gear-4" | "pinion-5" | "drive-6";
  centre: Point;
  teeth: number;
  rotation: number;
  ratio: number;
}

const TRAIN_MODULE = 20;
const PINION_DIRECTION = 225;
const PINION_TEETH = 10;
const DRIVE_TEETH = 14;
const GEAR_TEETH = 28;
const PINION_PITCH = 360 / PINION_TEETH;
const PINION_TURN = PINION_DIRECTION + 180 + PINION_PITCH / 2;
const PINION_OFF =
  (((180 - PINION_TURN) % PINION_PITCH) + PINION_PITCH) % PINION_PITCH;
const PINION_BELOW =
  PINION_OFF > PINION_PITCH / 2 ? PINION_OFF - PINION_PITCH : PINION_OFF;
const apart = (a: number, b: number): number => (TRAIN_MODULE * (a + b)) / 2;
const PINION_AT = onCircle(
  HUB,
  apart(GEAR_TEETH, PINION_TEETH),
  PINION_DIRECTION,
);

export const TRAIN: Record<"gear" | "pinion" | "drive", Gear> = {
  gear: {
    name: "gear-4",
    centre: HUB,
    teeth: GEAR_TEETH,
    rotation: PINION_DIRECTION,
    ratio: 1,
  },
  pinion: {
    name: "pinion-5",
    centre: PINION_AT,
    teeth: PINION_TEETH,
    rotation: PINION_TURN,
    ratio: -GEAR_TEETH / PINION_TEETH,
  },
  drive: {
    name: "drive-6",
    centre: {
      x: PINION_AT.x - apart(PINION_TEETH, DRIVE_TEETH),
      y: PINION_AT.y,
    },
    teeth: DRIVE_TEETH,
    rotation: -(PINION_BELOW / PINION_PITCH) * (360 / DRIVE_TEETH),
    ratio: GEAR_TEETH / DRIVE_TEETH,
  },
};

const rounded = (p: Point): Point => ({ x: trim(p.x), y: trim(p.y) });

export const ITEM_BALLOONS: readonly {
  item: number;
  at: Point;
  to: Point;
}[] = [
  { item: 1, at: { x: 520, y: 1060 }, to: rounded(onCircle(HUB, 340, 135)) },
  {
    item: 2,
    at: { x: 990, y: 395 },
    to: rounded(onCircle(PAWL_PIVOT, PAWL_SHAPE.boss, -86)),
  },
  { item: 3, at: { x: 1125, y: 405 }, to: { x: 1006, y: 448 } },
  { item: 4, at: { x: 700, y: 1080 }, to: rounded(onCircle(HUB, 230, 120)) },
  {
    item: 5,
    at: { x: 420, y: 470 },
    to: rounded({
      x: TRAIN.pinion.centre.x - 25,
      y: TRAIN.pinion.centre.y - 50,
    }),
  },
  {
    item: 6,
    at: { x: 120, y: 820 },
    to: rounded({
      x: TRAIN.drive.centre.x - 65,
      y: TRAIN.drive.centre.y + 70,
    }),
  },
  { item: 7, at: { x: 1130, y: 640 }, to: { x: 1090, y: 600 } },
  {
    item: 8,
    at: { x: SAFETY_PIN.cx, y: 420 },
    to: rounded(
      onCircle({ x: SAFETY_PIN.cx, y: SAFETY_PIN.cy }, SAFETY_PIN.r, -90),
    ),
  },
];

export const TRAIN_CLIP = {
  outside: "world-outside-wheel",
  inside: "world-inside-wheel",
} as const;

export const HIDDEN_DASH = "8 5";

export const GEAR_DETAILS = {
  pinion: { hub: 26, bore: 11, axis: 140 },
  drive: { web: 70, hub: 34, bore: 15, axis: 190 },
} as const;

export const CRANK = {
  from: { x: -10, y: -52 },
  to: { x: -92, y: -104 },
  strap: 14,
  core: 10,
  knob: 16,
  pin: 5,
} as const;

export function outlineOf(gear: Gear): ReturnType<typeof involute> {
  return involute(gear.centre, TRAIN_MODULE, gear.teeth, gear.rotation);
}

export function crankOf(centre: Point): { d: string; knob: Point } {
  const at = (p: Point): Point => ({
    x: trim(centre.x + p.x),
    y: trim(centre.y + p.y),
  });
  return {
    d: `M${spot(at(CRANK.from))}L${spot(at(CRANK.to))}`,
    knob: at(CRANK.to),
  };
}

export function arrowhead(
  tip: Point,
  toward: Point,
  length: number,
  half: number,
): string {
  const reach = Math.hypot(toward.x - tip.x, toward.y - tip.y);
  const along = {
    x: (toward.x - tip.x) / reach,
    y: (toward.y - tip.y) / reach,
  };
  const base = { x: tip.x + along.x * length, y: tip.y + along.y * length };
  const side = { x: -along.y * half, y: along.x * half };
  return `M${spot(tip)}L${spot({ x: base.x + side.x, y: base.y + side.y })}L${spot({ x: base.x - side.x, y: base.y - side.y })}Z`;
}

export function engagementMarks(): {
  axis: string;
  arc: string;
  load: string;
  head: string;
} {
  const [root, tip] = toothAt(HUB, WHEEL.tip, WHEEL.root, WHEEL.teeth, 0);
  const reach = Math.hypot(tip.x - root.x, tip.y - root.y);
  const face = { x: (tip.x - root.x) / reach, y: (tip.y - root.y) / reach };
  const { axis, arc, load } = DETAIL_D;
  const up = (distance: number): Point => ({ x: root.x, y: root.y - distance });
  const along: Point = { x: root.x + arc * face.x, y: root.y + arc * face.y };
  return {
    axis: `M${spot(root)}L${spot(up(axis))}`,
    arc: `M${spot(up(arc))}A${arc} ${arc} 0 0 0 ${spot(along)}`,
    load: `M${spot(load.from)}L${spot(load.to)}`,
    head: arrowhead(load.to, load.from, load.head.length, load.head.half),
  };
}

const PITCH_DIMENSION = {
  from: 60,
  arcRadius: 395,
  extensionGap: 4,
  extensionReach: 410,
  labelRadius: 412,
  labelDrop: 16,
  angleShift: -4,
  noteShift: 34,
} as const;

export function pitchDimension(): {
  arc: string;
  extensions: string;
  angle: { x: number; y: number; text: string };
  note: { x: number; y: number; text: string };
} {
  const { tip, root, teeth } = WHEEL;
  const d = PITCH_DIMENSION;
  const to = d.from + 360 / teeth;
  const offset = hookOffset(tip, root);
  const label = onCircle(HUB, d.labelRadius, (d.from + to) / 2);
  const y = trim(label.y + d.labelDrop);
  return {
    arc: `M${spot(onCircle(HUB, d.arcRadius, d.from))}A${d.arcRadius} ${d.arcRadius} 0 0 1 ${spot(onCircle(HUB, d.arcRadius, to))}`,
    extensions: [d.from, to]
      .map(
        (at) =>
          `M${spot(onCircle(HUB, tip + d.extensionGap, at - offset))}L${spot(onCircle(HUB, d.extensionReach, at))}`,
      )
      .join(""),
    angle: { x: trim(label.x + d.angleShift), y, text: `${360 / teeth}°` },
    note: {
      x: trim(label.x + d.noteShift),
      y,
      text: `z ${teeth} · HOOK ${TOOTH.hook}°`,
    },
  };
}

export function crossPath(centre: Point, reach: number): string {
  const { x, y } = centre;
  return `M${trim(x - reach)} ${trim(y)}H${trim(x + reach)}M${trim(x)} ${trim(y - reach)}V${trim(y + reach)}`;
}

export function screwCentres(): Point[] {
  const { at, from, every, count } = WHEEL_EXTRAS.screws;
  return Array.from({ length: count }, (_, k) => {
    const p = onCircle({ x: WHEEL.cx, y: WHEEL.cy }, at, from + k * every);
    return { x: trim(p.x), y: trim(p.y) };
  });
}

export function holeCentres(): { cx: number; cy: number }[] {
  return Array.from({ length: 360 / WHEEL.holes.every }, (_, hole) => {
    const turn = (hole * WHEEL.holes.every * Math.PI) / 180;
    return {
      cx: Number((WHEEL.cx + WHEEL.holes.at * Math.sin(turn)).toFixed(3)),
      cy: Number((WHEEL.cy - WHEEL.holes.at * Math.cos(turn)).toFixed(3)),
    };
  });
}

export function hatchPath(rect: Rect, step: number): string {
  const right = rect.x + rect.w;
  const bottom = rect.y + rect.h;
  const lines: string[] = [];
  for (let start = rect.x - rect.h + step; start < right; start += step) {
    const fromX = Math.max(start, rect.x);
    const toX = Math.min(start + rect.h, right);
    lines.push(
      `M${fromX} ${bottom - (fromX - start)}L${toX} ${bottom - (toX - start)}`,
    );
  }
  return lines.join("");
}

export type Plate = "pawl" | "spring";

const SPRING_LINE = trace(
  `M${SPRING.from.x} ${SPRING.from.y}Q${SPRING.control.x} ${SPRING.control.y} ${SPRING.to.x} ${SPRING.to.y}`,
  200,
);

function plateSpan(
  plate: Plate,
  lift: number,
): { top: number; bottom: number } {
  if (plate === "pawl") {
    const ys = pawlOutline(lift).map((p) => p.y);
    return {
      top: Math.min(...ys, PAWL_PIVOT.y - PAWL_SHAPE.boss),
      bottom: Math.max(...ys, PAWL_PIVOT.y + PAWL_SHAPE.boss),
    };
  }
  const ys = SPRING_LINE.map(turner(SPRING.clamp, SPRING.ratio * lift)).map(
    (p) => p.y,
  );
  const half = SPRING.width / 2;
  return { top: Math.min(...ys) - half, bottom: Math.max(...ys) + half };
}

export const EDGE_TABLE = { from: -30, to: 90, step: 0.5 } as const;

const thousandth = (n: number): number => Math.round(n * 1000) / 1000;

function settled(plate: Plate, lift: number): { top: number; bottom: number } {
  const { top, bottom } = plateSpan(plate, lift);
  return { top: thousandth(top), bottom: thousandth(bottom) };
}

export function edgeTables(): Record<Plate, [number, number][]> {
  const count =
    Math.round((EDGE_TABLE.to - EDGE_TABLE.from) / EDGE_TABLE.step) + 1;
  const table = (plate: Plate): [number, number][] =>
    Array.from({ length: count }, (_, at) => {
      const { top, bottom } = settled(
        plate,
        EDGE_TABLE.from + at * EDGE_TABLE.step,
      );
      return [top, bottom];
    });
  return { pawl: table("pawl"), spring: table("spring") };
}

export interface EdgeHole {
  phase: number;
  at: number;
  r: number;
  index: boolean;
}

export function edgeHoles(): EdgeHole[] {
  const { at, r, every } = WHEEL.holes;
  return [
    ...Array.from({ length: 360 / every }, (_, hole) => ({
      phase: hole * every - 90,
      at,
      r,
      index: false,
    })),
    {
      phase: -90,
      at: WHEEL_EXTRAS.index.at,
      r: WHEEL_EXTRAS.index.r,
      index: true,
    },
  ];
}

const EDGE_X = 1210;
const DEPTH = {
  disc: 36,
  boss: 60,
  plate: 24,
  spring: 12,
  lug: 30,
  gap: 6,
  reach: 6,
  head: 12,
  axis: 54,
} as const;
const PROJECTION = { reach: 30, gap: 8 } as const;
const EDGE_LABEL = { x: 1186, y: 1292, h: 16 } as const;

const across = (w: number): { x: number; w: number } => ({
  x: EDGE_X - w / 2,
  w,
});

const LUG_YS = trace(FRAME_LUG.d, 1).map((p) => p.y);
const EDGE_DISC = {
  ...across(DEPTH.disc),
  y: WHEEL.cy - WHEEL.tip,
  h: 2 * WHEEL.tip,
};
const EDGE_BOSS = {
  ...across(DEPTH.boss),
  y: WHEEL.cy - WHEEL.hub,
  h: 2 * WHEEL.hub,
};
const EDGE_PLATE = { ...across(DEPTH.plate), ...settled("pawl", 0) };
const EDGE_LUG = {
  x: EDGE_DISC.x + EDGE_DISC.w + DEPTH.gap,
  w: DEPTH.lug,
  y: Math.min(...LUG_YS),
  h: Math.max(...LUG_YS) - Math.min(...LUG_YS),
};
const EDGE_PIVOT = {
  x1: EDGE_PLATE.x - DEPTH.reach,
  x2: EDGE_LUG.x + EDGE_LUG.w + DEPTH.reach,
  y: PAWL_PIVOT.y,
  r: PAWL_SHAPE.disc,
};
const EDGE_AXIS = {
  x1: EDGE_X - DEPTH.axis,
  x2: EDGE_X + DEPTH.axis,
  y: WHEEL.cy,
};
const EDGE_TOP = Math.min(
  EDGE_LUG.y,
  ...[0, RELEASE_LIFT].flatMap((lift) =>
    (["pawl", "spring"] as const).map((plate) => settled(plate, lift).top),
  ),
);
const EDGE_LEFT = Math.min(EDGE_AXIS.x1, EDGE_BOSS.x, EDGE_PIVOT.x1);
const EDGE_RIGHT = Math.max(EDGE_AXIS.x2, EDGE_PIVOT.x2);

export const EDGE_VIEW = {
  disc: EDGE_DISC,
  root: [WHEEL.cy - WHEEL.root, WHEEL.cy + WHEEL.root],
  boss: EDGE_BOSS,
  bore: [WHEEL.cy - WHEEL.bore, WHEEL.cy + WHEEL.bore],
  axis: EDGE_AXIS,
  pawl: EDGE_PLATE,
  spring: { ...across(DEPTH.spring), ...settled("spring", 0) },
  lug: EDGE_LUG,
  pivot: EDGE_PIVOT,
  pin: {
    rod: {
      x1: EDGE_PLATE.x - DEPTH.head,
      x2: EDGE_LUG.x + EDGE_LUG.w,
      y: SAFETY_PIN.cy,
      r: SAFETY_PIN.r,
      head: DEPTH.head,
      travel: SAFETY_PIN.travel,
    },
    plate: { top: EDGE_PLATE.top, bottom: EDGE_PLATE.bottom },
  },
  projection: {
    x1: EDGE_LEFT - PROJECTION.gap - PROJECTION.reach,
    x2: EDGE_LEFT - PROJECTION.gap,
    gap: PROJECTION.gap,
    across: EDGE_RIGHT - EDGE_LEFT + 2 * PROJECTION.gap + PROJECTION.reach,
    ys: [
      ...new Set([
        EDGE_LUG.y,
        EDGE_DISC.y,
        PAWL_PIVOT.y,
        EDGE_LUG.y + EDGE_LUG.h,
        EDGE_BOSS.y,
        EDGE_BOSS.y + EDGE_BOSS.h,
        EDGE_DISC.y + EDGE_DISC.h,
      ]),
    ],
  },
  label: { x: EDGE_LABEL.x, y: EDGE_LABEL.y },
  box: {
    x: EDGE_LEFT,
    y: EDGE_TOP,
    w: EDGE_RIGHT - EDGE_LEFT,
    h: EDGE_LABEL.y + EDGE_LABEL.h - EDGE_TOP,
  },
} as const;

const HEADING_H = 32;
const LABEL_H = 16;
const MONO_ADVANCE = 8;

function hull(...rects: Rect[]): Rect {
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  return {
    x,
    y,
    w: Math.max(...rects.map((rect) => rect.x + rect.w)) - x,
    h: Math.max(...rects.map((rect) => rect.y + rect.h)) - y,
  };
}

const heading = (at: Point): Rect => ({ ...at, w: 0, h: HEADING_H });
const label = (at: Point): Rect => ({ ...at, w: 0, h: LABEL_H });

const D_TEXTS = [
  DETAIL_D.state.engaged,
  DETAIL_D.state.clear,
  ...DETAIL_D.notes.map((note) => note.text),
];

const MAIN_TOP =
  Math.min(...ITEM_BALLOONS.map((balloon) => balloon.at.y)) - CALLOUT.balloonR;

export const STOP_REGIONS = {
  A: hull(DETAIL.A, heading(DETAIL_LABELS.A)),
  B: hull(DETAIL.B, heading(DETAIL_LABELS.B)),
  MAIN: {
    x: HEADER.brand.x,
    y: MAIN_TOP,
    w: EDGE_VIEW.box.x - HEADER.brand.x,
    h: DETAIL_LABELS.C.y - MAIN_TOP,
  },
  D: hull(
    {
      x: DETAIL_D.cx - DETAIL_D.r,
      y: DETAIL_D.cy - DETAIL_D.r,
      w: 2 * DETAIL_D.r,
      h: 2 * DETAIL_D.r,
    },
    {
      x: DETAIL_D.state.x,
      y: DETAIL_D.head.y,
      w: Math.max(...D_TEXTS.map((text) => text.length)) * MONO_ADVANCE,
      h: 0,
    },
  ),
  X: EDGE_VIEW.box,
  C: hull(DETAIL.C, heading(DETAIL_LABELS.C)),
  N: hull({ x: NOTES.x, y: NOTES.headingY, w: NOTES.w, h: LABEL_H }, DETAIL_N),
  PARTS: {
    x: PARTS_LIST.x,
    y: PARTS_LIST.y - PARTS_LIST.title - LABEL_H,
    w: PARTS_LIST.w,
    h: PARTS_LIST.row * PARTS_LIST.rows + PARTS_LIST.title + LABEL_H,
  },
  TABLE: hull(REVISIONS, label({ x: REVISIONS.x, y: REVISION_GRID.titleY })),
} as const;

export type Region = keyof typeof STOP_REGIONS;
