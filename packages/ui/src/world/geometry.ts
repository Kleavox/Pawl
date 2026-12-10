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
    "M13 11.2L11.8 7.56L13.8 7.53L18.52 13.48L18.52 13.48L20.24 10.06L21.68 11.46L20.8 19L20.8 19L24.44 17.8L24.47 19.8L18.52 24.52L18.52 24.52L21.94 26.24L20.54 27.68L13 26.8L13 26.8L14.2 30.44L12.2 30.47L7.48 24.52L7.48 24.52L5.76 27.94L4.32 26.54L5.2 19L5.2 19L1.56 20.2L1.53 18.2L7.48 13.48L7.48 13.48L4.06 11.76L5.46 10.32L13 11.2Z",
  hub: { cx: 13, cy: 19, r: 2.6 },
  pawl: "M12.2 11.6L11.6 6.2Q13 3.6 17 4.2L26.5 6.4L27.5 11.2L16.5 9.6Q14.6 9.6 14 11.4Z",
  pin: { cx: 26.6, cy: 8.6, r: 1.8 },
  wheelStroke: 2,
  pawlStroke: 1.5,
} as const;

export const MAIN_VIEW = { x: 560, y: 1300 } as const;

export const EDGE_VIEW = {
  disc: { x: 1192, y: 520, w: 36, h: 760 },
  boss: { x: 1180, y: 800, w: 60, h: 200 },
  bore: { x: 1200, y: 856, w: 20, h: 88 },
  axis: { x1: 1156, x2: 1264, y: 900 },
  label: { x: 1186, y: 1292 },
} as const;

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
  x2: 1220,
  dash: "40 8 6 8",
  end: 40,
  ends: [300, 1180],
  arrow: { w: 16, h: 40, dy: 2 },
  arrows: [312, 1192],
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
  notes: [
    { x: 1969, y: 1744, text: "PAWL ENGAGED · SCALE 2.6 : 1" },
    { x: 1969, y: 1766, text: "THE LOAD PULLS THE PAWL IN" },
  ],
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
