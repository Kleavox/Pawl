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
  ring: [339, 270],
  hub: 100,
  bore: 44,
  holes: { r: 50, at: 205, every: 60 },
} as const;

export const WHEEL_EXTRAS = {
  index: { at: 288, r: 9 },
  keyway: { x: 752, y: 850, w: 16, h: 12 },
} as const;

export const PAWL_BOX = { x: 750, y: 472, w: 260, h: 150 } as const;
export const PAWL_PIVOT = { x: 974, y: 514 } as const;
export const PAWL_TIP = { x: 760, y: 582 } as const;

export const PAWL_SHAPE = {
  body: [
    [760, 582],
    [778, 556],
    [964, 496],
    [990, 512],
    [978, 534],
    [792, 584],
  ],
  pin: 4,
  disc: 15,
  anchor: { x: 848, y: 472, w: 40, h: 12 },
  spring: [
    [862, 484],
    [853, 490],
    [871, 499],
    [853, 508],
    [871, 517],
    [853, 526],
    [862, 532],
  ],
} as const;

export const HEADER = {
  brand: { x: 80, y: 80, w: 112, h: 32 },
  title: { x: 80, y: 128 },
  issuer: { x: 80, y: 150, gap: 62.4 },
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
    { n: 5, y: 680 },
    { n: 6, y: 708 },
    { n: 7, y: 750 },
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

function polar(
  centre: { x: number; y: number },
  radius: number,
  degrees: number,
): string {
  const turn = (degrees * Math.PI) / 180;
  const x = centre.x + radius * Math.sin(turn);
  const y = centre.y - radius * Math.cos(turn);
  return `${x.toFixed(3)} ${y.toFixed(3)}`;
}

export function toothPoints(
  centre: { x: number; y: number },
  root: number,
  tip: number,
  teeth: number,
): string {
  const pitch = 360 / teeth;
  return [
    polar(centre, root, 0),
    polar(centre, tip, pitch * 0.04),
    polar(centre, root, pitch),
  ].join(" ");
}

export function toothPath(
  centre: { x: number; y: number },
  root: number,
  tip: number,
  teeth: number,
): string {
  const pitch = 360 / teeth;
  const at = (radius: number, degrees: number): string =>
    polar(centre, radius, degrees);
  const points: string[] = [];
  for (let tooth = 0; tooth < teeth; tooth += 1) {
    points.push(at(root, tooth * pitch));
    points.push(at(tip, tooth * pitch + pitch * 0.04));
  }
  return `M${points.join("L")}Z`;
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
