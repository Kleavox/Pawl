import { fireEvent, render, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { FRAMINGS } from "../camera";
import { DUR, EASE } from "../motion";
import { PAGE_CSS } from "../page-css";
import { Detail } from "./Detail";
import {
  BACKLASH_DEG,
  backlash,
  BASELINE,
  BORDER,
  CALLOUT,
  CRANK,
  CUT,
  crankOf,
  crossPath,
  DETAIL,
  DETAIL_D,
  DETAIL_N,
  DETAIL_TABLE,
  camTables,
  edgeTables,
  engaged,
  EDGE_VIEW,
  fits,
  FRAME_LUG,
  GEAR_DETAILS,
  type Gear,
  HATCH,
  HATCHING,
  hatchPath,
  HEADER,
  HIDDEN_DASH,
  holeCentres,
  involute,
  ITEM_BALLOONS,
  MARK,
  NOSE_CLEAR,
  NOTES,
  outlineOf,
  PARTS_LIST,
  PAWL_BOX,
  PAWL_PIVOT,
  PAWL_SHAPE,
  PAWL_TIP,
  pawlOutline,
  pawlReach,
  type Point,
  POINTER_D,
  ratchetPath,
  RELEASE_LIFT,
  REVISIONS,
  SAFETY_PIN,
  SCREW,
  SPRING,
  STOP_REGIONS,
  TAG_HANG,
  TITLE_BLOCK,
  TRAIN,
  TRAIN_CLIP,
  WHEEL,
  WHEEL_EXTRAS,
  WHEEL_PATH,
  WORLD,
} from "./geometry";
import { RIDE, YIELD } from "./cam";
import { PAWL_SPAN, SPRING_SPAN } from "./edge";
import { dropAt, rideAt, spanAt, yieldAt } from "./ride";
import { World, type WorldProps } from "./World";

const TITLE = {
  client: "WIKI",
  holder: "ada",
  session: "ENGAGED · 7 DAYS",
  rev: "D · 3ff810f",
};

function props(over: Partial<WorldProps> = {}): WorldProps {
  return {
    issuer: "https://id.example.test",
    titleBlock: TITLE,
    ...over,
  };
}

function drawn(over: Partial<WorldProps> = {}, children?: ReactNode) {
  return render(<World {...props(over)}>{children}</World>).container;
}

function part(root: HTMLElement, name: string): HTMLElement {
  const found = root.querySelectorAll<HTMLElement>(`[data-part="${name}"]`);
  expect(found, name).toHaveLength(1);
  return found[0]!;
}

function turnOf(el: Element): number {
  const found = /rotate\((-?[\d.e+-]+)deg\)/u.exec(
    el.getAttribute("style") ?? "",
  );
  expect(found, el.getAttribute("style") ?? "").not.toBeNull();
  return Number(found![1]);
}

function numbers(d: string): number[] {
  return (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
}

type Pt = Point;

const HUB: Pt = { x: WHEEL.cx, y: WHEEL.cy };
const toDegrees = (radians: number): number => (radians * 180) / Math.PI;
const radius = (p: Pt, c: Pt = HUB): number => Math.hypot(p.x - c.x, p.y - c.y);
const angle = (p: Pt, c: Pt = HUB): number =>
  toDegrees(Math.atan2(p.y - c.y, p.x - c.x));
const wrap = (degrees: number): number => ((degrees + 540) % 360) - 180;

function endpoints(d: string): Pt[] {
  const found: Pt[] = [];
  for (const [, op, rest] of d.matchAll(/([MLAQZ])([^MLAQZ]*)/g)) {
    if (op === "Z") continue;
    const v = numbers(rest!);
    found.push({ x: v.at(-2)!, y: v.at(-1)! });
  }
  return found;
}

function outline(d: string, steps = 200): Pt[] {
  const samples: Pt[] = [];
  let start: Pt = { x: 0, y: 0 };
  let at: Pt = start;
  for (const [, op, rest] of d.matchAll(/([MLQZ])([^MLQZ]*)/g)) {
    const v = numbers(rest!);
    if (op === "M") {
      start = at = { x: v[0]!, y: v[1]! };
      samples.push(at);
      continue;
    }
    const end = op === "Z" ? start : { x: v.at(-2)!, y: v.at(-1)! };
    const via: Pt | undefined = op === "Q" ? { x: v[0]!, y: v[1]! } : undefined;
    for (let step = 1; step <= steps; step += 1) {
      const t = step / steps;
      samples.push(
        via === undefined
          ? { x: at.x + (end.x - at.x) * t, y: at.y + (end.y - at.y) * t }
          : {
              x: (1 - t) ** 2 * at.x + 2 * t * (1 - t) * via.x + t * t * end.x,
              y: (1 - t) ** 2 * at.y + 2 * t * (1 - t) * via.y + t * t * end.y,
            },
      );
    }
    at = end;
  }
  return samples;
}

function enclosed(polygon: Pt[], p: Pt): boolean {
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

function toEdge(polygon: Pt[], p: Pt): number {
  let nearest = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i, i += 1) {
    nearest = Math.min(nearest, toSegment(polygon[j]!, polygon[i]!, p));
  }
  return nearest;
}

function toSegment(a: Pt, b: Pt, p: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const span = dx * dx + dy * dy;
  const t =
    span === 0
      ? 0
      : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / span));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

const P = ([x, y]: readonly [number, number]): Pt => ({ x, y });

const wheelVertices = (): Pt[] =>
  endpoints(ratchetPath(HUB, WHEEL.tip, WHEEL.root, WHEEL.teeth));

const wheelPolygon = (): Pt[] => wheelVertices().slice(0, 96);

const tooth = (k: number): [Pt, Pt, Pt, Pt, Pt] => {
  const [r, t, l, s, e] = wheelVertices().slice(4 * k, 4 * k + 5);
  return [r!, t!, l!, s!, e!];
};

describe("the geometry of §3.3, in component space", () => {
  it("holds the sheet, the wheel, the pawl, the details, the table and the title block", () => {
    expect(WORLD).toEqual({ w: 2800, h: 2000 });
    expect(WHEEL).toEqual({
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
    });
    expect(PAWL_PIVOT).toEqual({ x: 980, y: 540 });
    expect(PAWL_TIP).toEqual({ x: 760, y: 582 });
    expect(DETAIL.A).toEqual({ x: 1300, y: 120, w: 960, h: 700 });
    expect(DETAIL.B).toEqual({ x: 1300, y: 900, w: 960, h: 640 });
    expect(DETAIL.C).toEqual({ x: 100, y: 1360, w: 1140, h: 580 });
    expect(REVISIONS).toEqual({ x: 2400, y: 120, w: 340, h: 300 });
    expect(TITLE_BLOCK).toEqual({ x: 2300, y: 1742.8, w: 440, h: 197.3 });
    expect(NOTES.x).toBe(2400);
    expect(NOTES.items.map((note) => note.y)).toEqual([
      512, 554, 596, 638, 666, 694, 736,
    ]);
  });
});

describe("the brand mark and the favicon", () => {
  const favicon = readFileSync(
    resolve(process.cwd(), "../../tooling/vite-config/favicon.svg"),
    "utf8",
  );
  const theme = readFileSync(resolve(process.cwd(), "src/theme.css"), "utf8");
  const token = (name: string): string =>
    new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6})`, "iu").exec(theme)![1]!;

  function shapes(nodes: Iterable<{ tag: string; get(name: string): string }>) {
    return [...nodes].map(({ tag, get }) =>
      tag === "path" ? get("d") : ["cx", "cy", "r"].map(get).join(" "),
    );
  }

  const fromFile = [...favicon.matchAll(/<(path|circle)\b([^>]*)>/gu)].map(
    ([, tag, attrs]) => ({
      tag: tag!,
      get: (name: string) =>
        new RegExp(`\\b${name}="([^"]*)"`, "u").exec(attrs!)![1]!,
    }),
  );

  it("is the Ratchet mark in the theme's colours, with no trace of the old chevron", () => {
    expect(favicon).not.toMatch(/#a3e635|#070810/iu);
    for (const name of [
      "paper-base",
      "paper-raised",
      "ink-strong",
      "signal-base",
    ]) {
      expect(favicon, name).toContain(token(name));
    }
    expect(favicon).toContain(`d="${MARK.wheel}"`);
    expect(favicon).toContain(`d="${MARK.pawl}"`);
    expect(shapes(fromFile)).toEqual([
      MARK.wheel,
      `${MARK.hub.cx} ${MARK.hub.cy} ${MARK.hub.r}`,
      MARK.pawl,
      `${MARK.pin.cx} ${MARK.pin.cy} ${MARK.pin.r}`,
      `${MARK.dot.cx} ${MARK.dot.cy} ${MARK.dot.r}`,
    ]);
    expect(favicon).toContain(
      `<circle cx="${MARK.hub.cx}" cy="${MARK.hub.cy}" r="${MARK.hub.r}" fill="none" stroke="${token("ink-strong")}" stroke-width="${MARK.wheelStroke}"/>`,
    );
    expect(favicon).toContain(
      `<circle cx="${MARK.pin.cx}" cy="${MARK.pin.cy}" r="${MARK.pin.r}" fill="${token("signal-base")}" stroke="${token("ink-strong")}" stroke-width="${MARK.pawlStroke}"/>`,
    );
  });

  it("draws the favicon's five shapes in the header, as high as the brand, in theme classes", () => {
    const brand = part(drawn(), "brand");
    const nodes = [...brand.querySelectorAll("path, circle")];
    expect(
      shapes(
        nodes.map((node) => ({
          tag: node.tagName.toLowerCase(),
          get: (name: string) => node.getAttribute(name)!,
        })),
      ),
    ).toEqual(shapes(fromFile));
    const { x, y, h } = HEADER.brand;
    expect(nodes[0]!.parentElement).toHaveAttribute(
      "transform",
      `translate(${x} ${y}) scale(${h / MARK.size})`,
    );
    expect(nodes[0]).toHaveClass("fill-paper-raised", "stroke-ink-strong");
    expect(nodes[1]).toHaveClass("fill-none", "stroke-ink-strong");
    expect(nodes[1]).toHaveAttribute("stroke-width", `${MARK.wheelStroke}`);
    expect(nodes[2]).toHaveClass("fill-signal-base", "stroke-ink-strong");
    expect(nodes[3]).toHaveClass("fill-signal-base", "stroke-ink-strong");
    expect(nodes[3]).toHaveAttribute("stroke-width", `${MARK.pawlStroke}`);
    expect(nodes[4]).toHaveClass("fill-ink-strong");
    expect(nodes).toHaveLength(5);
    expect(brand.innerHTML).not.toMatch(/#[0-9a-f]{3,6}\b/iu);
    expect(brand.querySelector("text")).toHaveAttribute("x", `${x + h + 8}`);
  });
});

describe("World", () => {
  it("is one inline SVG of 2800 by 2000 world units, with no raster image", () => {
    const root = drawn();
    const svgs = root.querySelectorAll("svg");
    expect(svgs).toHaveLength(1);
    expect(svgs[0]).toHaveAttribute("viewBox", "0 0 2800 2000");
    expect(root.querySelector("img")).toBeNull();
    expect(root.querySelector("[data-world]")).not.toHaveAttribute(
      "data-framing",
    );
  });

  it("marks each view's label with the stop it names, as plain text with no control", () => {
    const root = drawn();
    const labels = [...root.querySelectorAll("[data-stop]")];
    expect(
      Object.fromEntries(
        labels.map((el) => [el.getAttribute("data-stop"), el.textContent]),
      ),
    ).toEqual({
      A: "DETAIL A",
      B: "DETAIL B",
      C: "SECTION C–C",
      MAIN: "MAIN VIEW · SCALE 1 : 1",
      X: "VIEW X",
      D: "DETAIL D",
      N: "NOTES",
      PARTS: "PARTS LIST",
      TABLE: "REVISIONS · RECENT SIGN-INS",
    });
    expect(labels).toHaveLength(9);
    for (const label of labels) {
      expect(label.tagName.toLowerCase()).toBe("text");
      expect(label).not.toHaveAttribute("role");
      expect(label).not.toHaveAttribute("tabindex");
    }
  });

  it("lays one region on the sheet for each of the nine views: each holds its view, its label and nothing of another, and none overlaps", () => {
    const names = Object.keys(STOP_REGIONS);
    expect(names).toEqual([
      "A",
      "B",
      "MAIN",
      "D",
      "X",
      "C",
      "N",
      "PARTS",
      "TABLE",
    ]);
    for (const name of names) expect(FRAMINGS, name).toHaveProperty(name);
    const inside = (
      outer: { x: number; y: number; w: number; h: number },
      inner: { x: number; y: number; w: number; h: number },
    ): boolean =>
      outer.x <= inner.x &&
      outer.y <= inner.y &&
      outer.x + outer.w >= inner.x + inner.w &&
      outer.y + outer.h >= inner.y + inner.h;
    expect(STOP_REGIONS.X).toEqual(EDGE_VIEW.box);
    for (const [name, box] of [
      ["A", DETAIL.A],
      ["B", DETAIL.B],
      ["C", DETAIL.C],
      ["N", DETAIL_N],
      ["TABLE", REVISIONS],
      ["PARTS", { ...PARTS_LIST, h: PARTS_LIST.row * PARTS_LIST.rows }],
    ] as const) {
      expect(inside(STOP_REGIONS[name], box), name).toBe(true);
    }
    expect(
      inside(STOP_REGIONS.D, {
        x: DETAIL_D.cx - DETAIL_D.r,
        y: DETAIL_D.cy - DETAIL_D.r,
        w: 2 * DETAIL_D.r,
        h: 2 * DETAIL_D.r,
      }),
    ).toBe(true);
    for (const name of names) {
      expect(
        inside(BORDER.inner, STOP_REGIONS[name as keyof typeof STOP_REGIONS]),
        name,
      ).toBe(true);
    }
    for (const [at, a] of Object.entries(STOP_REGIONS)) {
      for (const [other, b] of Object.entries(STOP_REGIONS)) {
        if (at >= other) continue;
        const apart =
          a.x + a.w <= b.x ||
          b.x + b.w <= a.x ||
          a.y + a.h <= b.y ||
          b.y + b.h <= a.y;
        expect(apart, `${at} and ${other}`).toBe(true);
      }
    }
    const root = drawn();
    for (const text of root.querySelectorAll("text[data-stop]")) {
      const name = text.getAttribute("data-stop") as keyof typeof STOP_REGIONS;
      const x = Number(text.getAttribute("x"));
      const base = Number(text.getAttribute("y"));
      const rise = text.getAttribute("class")?.includes("type-heading-m")
        ? BASELINE.heading
        : BASELINE.label;
      const region = STOP_REGIONS[name];
      expect(
        inside(region, { x, y: base - rise, w: 0, h: rise }),
        `${name} holds its label`,
      ).toBe(true);
    }
  });

  it("counts the parts list's rows, which the region of the list is as tall as", () => {
    const root = drawn();
    expect(
      root.querySelectorAll("[data-part='parts-list'] [data-row]"),
    ).toHaveLength(PARTS_LIST.rows);
  });

  it("holds no header and no footer element", () => {
    const root = drawn({}, <p>panel</p>);
    expect(root.querySelector("header, footer")).toBeNull();
  });

  it("draws every part of the sheet once", () => {
    const root = drawn();
    for (const name of [
      "border",
      "zones",
      "brand",
      "header",
      "main-view",
      "edge-view",
      "callout-a",
      "callout-b",
      "cut-plane",
      "detail-a",
      "detail-b",
      "section",
      "notes",
      "revisions",
      "title-block",
      "wheel",
      "pawl",
      "lug",
      "spring",
      "pin",
      "pin-hole",
      "edge-pin",
    ]) {
      part(root, name);
    }
    expect(root.querySelector('svg [data-part="hub"]')).toBeNull();
    expect(root.querySelectorAll('[data-part="hatch"]')).toHaveLength(2);
    expect(root.querySelectorAll('[data-part="balloon"]')).toHaveLength(2);
  });

  it("numbers the columns 10 to 1 and letters the rows A to F on both sides", () => {
    const root = drawn();
    const text = (kind: string) =>
      [...root.querySelectorAll(`[data-zone="${kind}"]`)].map(
        (node) => node.textContent,
      );
    const columns = ["10", "9", "8", "7", "6", "5", "4", "3", "2", "1"];
    expect(text("column")).toEqual([...columns, ...columns]);
    const rows = ["A", "B", "C", "D", "E", "F"];
    expect(text("row")).toEqual([...rows, ...rows]);
  });

  it("ticks the zones between the two borders, at every column and row line", () => {
    const d = part(drawn(), "zones").querySelector("path")!.getAttribute("d")!;
    expect(d).toContain("M312 16v24M312 1960v24");
    expect(d).toContain("M2488 16v24M2488 1960v24");
    expect(d).toContain("M16 360h24M2760 360h24");
    expect(d).toContain("M16 1640h24M2760 1640h24");
    expect(d.match(/v24/g)).toHaveLength(18);
    expect(d.match(/h24/g)).toHaveLength(10);
  });

  it("names the drawing and the issuer it was handed, never one of its own", () => {
    const root = drawn();
    const header = part(root, "header");
    expect(header).toHaveTextContent(
      "DWG PWL-001 · THE IDENTITY PROVIDER FOR *.example.test",
    );
    expect(header).toHaveTextContent("ISSUER");
    expect(header).toHaveTextContent("https://id.example.test");
    for (const [issuer, domain] of [
      ["https://pawl.example.org", "example.org"],
      ["http://localhost:8787", "localhost"],
      ["http://127.0.0.1:8787", "127.0.0.1"],
      ["http://[::1]:8787", "[::1]"],
      ["", ""],
    ] as const) {
      const other = part(drawn({ issuer }), "header");
      expect(other).toHaveTextContent(`THE IDENTITY PROVIDER FOR *.${domain}`);
    }
    expect(part(root, "brand")).toHaveTextContent("PAWL");
  });

  it("draws the wheel with 24 teeth, tips on r 360 and roots on r 318 about the hub", () => {
    const root = drawn();
    const path = part(root, "wheel").querySelector("path")!;
    const d = path.getAttribute("d")!;
    expect(d).toBe(ratchetPath(HUB, WHEEL.tip, WHEEL.root, WHEEL.teeth));
    expect(endpoints(d)).toHaveLength(97);
    expect(d.match(/A360 360 0 0 1/g)).toHaveLength(24);
    expect(d.match(/A318 318 0 0 1/g)).toHaveLength(24);
    for (let k = 0; k < 24; k += 1) {
      const [r, t, l, s, e] = tooth(k);
      for (const p of [r, s, e]) expect(radius(p)).toBeCloseTo(318, 1);
      for (const p of [t, l]) expect(radius(p)).toBeCloseTo(360, 1);
      expect(wrap(angle(r) + 90 - k * 15)).toBeCloseTo(0, 1);
      expect(wrap(angle(e) - angle(r))).toBeCloseTo(15, 1);
      expect(wrap(angle(l) - angle(t))).toBeCloseTo(1.6, 1);
      expect(wrap(angle(e) - angle(s))).toBeCloseTo(2, 1);
    }
    expect(tooth(0)[0].x).toBeCloseTo(PAWL_TIP.x, 2);
    expect(tooth(0)[0].y).toBeCloseTo(PAWL_TIP.y, 2);
  });

  it("gives every tooth a locking face undercut 15 degrees from radial and a gentler back", () => {
    for (let k = 0; k < 24; k += 1) {
      const [r, t, l, s] = tooth(k);
      const from = (a: Pt, b: Pt): number => {
        const along = { x: b.x - a.x, y: b.y - a.y };
        const out = { x: a.x - HUB.x, y: a.y - HUB.y };
        return toDegrees(
          Math.acos(
            (along.x * out.x + along.y * out.y) /
              (Math.hypot(along.x, along.y) * Math.hypot(out.x, out.y)),
          ),
        );
      };
      expect(Math.abs(from(r, t) - 15)).toBeLessThan(0.5);
      expect(wrap(angle(t) - angle(r))).toBeLessThan(0);
      expect(from(s, l)).toBeGreaterThan(45);
    }
  });

  it("keeps the 15 degree undercut at any size", () => {
    const c = { x: 50, y: 60 };
    const ends = endpoints(ratchetPath(c, 100, 80, 8));
    expect(ends).toHaveLength(33);
    for (let k = 0; k < 8; k += 1) {
      const r = ends[4 * k]!;
      const t = ends[4 * k + 1]!;
      const along = { x: t.x - r.x, y: t.y - r.y };
      const out = { x: r.x - c.x, y: r.y - c.y };
      const cos =
        (along.x * out.x + along.y * out.y) /
        (Math.hypot(along.x, along.y) * Math.hypot(out.x, out.y));
      expect(Math.abs(toDegrees(Math.acos(cos)) - 15)).toBeLessThan(0.5);
    }
  });

  it("holds one tooth apart at the pawl tip, unseen, for the grinding cut to drop", () => {
    const root = drawn();
    const chip = part(root, "chip");
    const gap = part(root, "gap");
    expect(numbers(chip.getAttribute("points")!)).toEqual(
      tooth(0).flatMap((p) => [p.x, p.y]),
    );
    expect(chip.getAttribute("points")).toBe(gap.getAttribute("points"));
    expect(chip.classList.contains("opacity-0")).toBe(true);
    expect(gap.classList.contains("opacity-0")).toBe(true);
    expect(part(root, "wheel").contains(chip)).toBe(false);
    expect(
      gap.compareDocumentPosition(chip) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      chip.compareDocumentPosition(part(root, "pawl")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("draws the wheel's solid and dashed rings, six holes, the orange index and three hub screws", () => {
    const root = drawn();
    const wheel = part(root, "wheel");
    const circles = [...wheel.querySelectorAll("circle")];
    const radii = circles.map((circle) => Number(circle.getAttribute("r")));
    expect(radii.filter((r) => r === 339)).toHaveLength(0);
    expect(radii.filter((r) => r === 270)).toHaveLength(1);
    const dashed = circles.find(
      (circle) => circle.getAttribute("r") === "306",
    )!;
    expect(dashed.getAttribute("class")).toContain("stroke-rule-faint");
    expect(dashed).toHaveAttribute("stroke-dasharray", "6 6");
    expect(radii.filter((r) => r === 50)).toHaveLength(6);
    const screws = [...wheel.querySelectorAll("[data-screw]")];
    expect(screws).toHaveLength(3);
    screws.forEach((screw, k) => {
      const head = screw.querySelector("circle")!;
      const at = {
        x: Number(head.getAttribute("cx")),
        y: Number(head.getAttribute("cy")),
      };
      expect(head).toHaveAttribute("r", String(SCREW.r));
      expect(radius(at)).toBeCloseTo(72, 1);
      expect(wrap(angle(at) - (90 + k * 120))).toBeCloseTo(0, 1);
      const [x1, y, x2] = numbers(
        screw.querySelector("path")!.getAttribute("d")!,
      );
      expect(y).toBeCloseTo(at.y, 2);
      expect((x1! + x2!) / 2).toBeCloseTo(at.x, 2);
      expect(x2! - x1!).toBeCloseTo(2 * SCREW.slot, 2);
    });
    const holes = circles.filter((circle) => circle.getAttribute("r") === "50");
    holes.forEach((hole, at) => {
      const turn = (at * 60 * Math.PI) / 180;
      expect(Number(hole.getAttribute("cx"))).toBeCloseTo(
        WHEEL.cx + 205 * Math.sin(turn),
        2,
      );
      expect(Number(hole.getAttribute("cy"))).toBeCloseTo(
        WHEEL.cy - 205 * Math.cos(turn),
        2,
      );
    });
    expect(holes[0]).toHaveAttribute("cx", "760");
    expect(holes[0]).toHaveAttribute("cy", "695");
    const index = wheel.querySelector("[data-index]")!;
    expect(index).toHaveAttribute("cx", "760");
    expect(index).toHaveAttribute("cy", "612");
    expect(index.getAttribute("class")).toContain("fill-signal-base");
  });

  it("carries the hub, bore and keyway inside the wheel's own group, after the holes", () => {
    const wheel = part(drawn(), "wheel");
    const hub = wheel.querySelector("[data-hub]")!;
    const bore = wheel.querySelector("[data-bore]")!;
    const keyway = wheel.querySelector("[data-keyway]")!;
    expect(hub).toHaveAttribute("r", "100");
    expect(bore).toHaveAttribute("r", "44");
    expect(keyway).toHaveAttribute("width", "16");
    expect(keyway).toHaveAttribute("height", "12");
    const order = [...wheel.children];
    const lastHole = order.findLastIndex(
      (node) => node.getAttribute("r") === "50",
    );
    expect(order.indexOf(hub)).toBeGreaterThan(lastHole);
    expect(order.indexOf(bore)).toBeGreaterThan(order.indexOf(hub));
    expect(order.indexOf(keyway)).toBeGreaterThan(order.indexOf(bore));
  });

  it("cuts the shaft with hatching and sets the key across its top edge", () => {
    const root = drawn();
    const wheel = part(root, "wheel");
    const bore = wheel.querySelector("[data-bore]")!;
    expect(bore).toHaveAttribute("fill", `url(#${HATCHING.id})`);
    const patterns = root.querySelectorAll(`pattern#${HATCHING.id}`);
    expect(patterns).toHaveLength(1);
    const lining = patterns[0]!;
    expect(lining).toHaveAttribute("patternUnits", "userSpaceOnUse");
    expect(lining).toHaveAttribute("patternTransform", "rotate(45)");
    expect(lining.querySelector("line")!.getAttribute("class")).toContain(
      "stroke-ink-strong",
    );
    expect(root.querySelectorAll(`[id="${HATCHING.id}"]`)).toHaveLength(1);
    expect(root.innerHTML).not.toMatch(/="#[0-9a-f]{3,8}"/i);
    const key = wheel.querySelector("[data-keyway]")!;
    const top = Number(key.getAttribute("y"));
    const edge = WHEEL.cy - WHEEL.bore;
    expect(top).toBeLessThan(edge);
    expect(top + Number(key.getAttribute("height"))).toBeGreaterThan(edge);
  });

  it("turns the wheel about the hub, and the pawl about its pivot", () => {
    const root = drawn();
    const wheelStyle = part(root, "wheel").getAttribute("style")!;
    expect(wheelStyle).toContain("transform-box: view-box");
    expect(wheelStyle).toContain("transform-origin: 760px 900px");
    const style = part(root, "pawl").getAttribute("style")!;
    expect(style).toContain("transform-box: view-box");
    expect(style).toContain("transform-origin: 980px 540px");
    expect(part(root, "pawl").style.transformOrigin).toBe("980px 540px");
  });

  it("paints the angles it is given as a static rotate, and none as rotate(0deg)", () => {
    const at = drawn({ wheelAngle: 30, pawlLift: 4 });
    expect(part(at, "wheel").getAttribute("style")).toContain("rotate(30deg)");
    expect(part(at, "pawl").getAttribute("style")).toContain("rotate(4deg)");
    const rest = drawn();
    expect(part(rest, "wheel").getAttribute("style")).toContain("rotate(0deg)");
    expect(part(rest, "pawl").getAttribute("style")).toContain("rotate(0deg)");
  });

  it("draws the pawl orange with its boss and pin at (980, 540), all turning with it", () => {
    const root = drawn();
    const pawl = part(root, "pawl");
    const body = pawl.querySelector("path")!;
    expect(body).toHaveAttribute("d", PAWL_SHAPE.body);
    expect(body.getAttribute("class")).toContain("fill-signal-base");
    const boss = pawl.querySelector("[data-pivot]")!;
    expect(boss.getAttribute("class")).toContain("fill-signal-base");
    const circles = [...pawl.querySelectorAll("circle")];
    expect(circles.map((circle) => circle.getAttribute("r"))).toEqual([
      "28",
      "13",
      "5",
    ]);
    for (const circle of circles) {
      expect(circle).toHaveAttribute("cx", "980");
      expect(circle).toHaveAttribute("cy", "540");
    }
    expect(circles[0]).toBe(boss);
    expect(pawl.querySelector("polygon, polyline")).toBeNull();
    expect(root.querySelector("[data-anchor]")).toBeNull();
  });

  it("keeps the pawl's nose on the wheel's root, where PAWL_TIP was", () => {
    const nose = endpoints(PAWL_SHAPE.body)[0]!;
    expect(PAWL_TIP).toEqual({ x: 760, y: 582 });
    expect(Math.hypot(nose.x - PAWL_TIP.x, nose.y - PAWL_TIP.y)).toBeLessThan(
      2,
    );
  });

  it("seats the nose in the gap left of the top locking face and crosses the tip circle nowhere else", () => {
    const [root0, tip0] = tooth(0);
    const before = tooth(23)[2];
    const nose = endpoints(PAWL_SHAPE.body)[0]!;
    expect(radius(nose)).toBeLessThan(WHEEL.tip);
    expect(radius(nose)).toBeGreaterThanOrEqual(WHEEL.root - 0.5);
    const side =
      (tip0.x - root0.x) * (nose.y - root0.y) -
      (tip0.y - root0.y) * (nose.x - root0.x);
    expect(side).toBeLessThan(0);
    expect(enclosed(wheelPolygon(), nose)).toBe(false);
    const wall = angle(root0);
    const far = angle(before);
    let inside = 0;
    for (const p of outline(PAWL_SHAPE.body)) {
      if (radius(p) >= WHEEL.tip) continue;
      inside += 1;
      expect(wrap(angle(p) - far)).toBeGreaterThan(0);
      expect(wrap(angle(p) - wall)).toBeLessThan(0);
    }
    expect(inside).toBeGreaterThan(0);
  });

  it("cuts into no tooth and rests only its nose on the top locking face", () => {
    const polygon = wheelPolygon();
    const [root0, tip0] = tooth(0);
    const samples = outline(PAWL_SHAPE.body);
    for (const p of samples) {
      if (enclosed(polygon, p)) {
        expect(toEdge(polygon, p)).toBeLessThanOrEqual(0.25);
      }
    }
    const face = [root0, tip0];
    const touching = samples.filter((p) => toEdge(face, p) <= 0.25);
    expect(touching.length).toBeGreaterThan(0);
    const nose = endpoints(PAWL_SHAPE.body)[0]!;
    expect(Math.hypot(nose.x - root0.x, nose.y - root0.y)).toBeLessThan(0.5);
    for (const p of touching) {
      expect(p.x).toBeLessThanOrEqual(root0.x);
      expect(p.y).toBeLessThanOrEqual(root0.y);
      expect(p.y).toBeGreaterThanOrEqual(tip0.y - 2);
    }
  });

  it("holds the pawl, boss and all, inside PAWL_BOX", () => {
    const { x, y, w, h } = PAWL_BOX;
    for (const p of outline(PAWL_SHAPE.body)) {
      expect(p.x).toBeGreaterThanOrEqual(x);
      expect(p.x).toBeLessThanOrEqual(x + w);
      expect(p.y).toBeGreaterThanOrEqual(y);
      expect(p.y).toBeLessThanOrEqual(y + h);
    }
    expect(PAWL_PIVOT.x + PAWL_SHAPE.boss).toBeLessThanOrEqual(x + w);
    expect(PAWL_PIVOT.y - PAWL_SHAPE.boss).toBeGreaterThanOrEqual(y);
    expect(PAWL_PIVOT.y + PAWL_SHAPE.boss).toBeLessThanOrEqual(y + h);
  });

  it("draws the callouts, balloons, cutting plane, edge view and the section's hatch", () => {
    const root = drawn();
    const balloons = [...root.querySelectorAll('[data-part="balloon"]')];
    expect(balloons.map((node) => node.textContent)).toEqual(["A", "B"]);
    const cut = part(root, "cut-plane");
    expect(cut).toHaveTextContent("C");
    expect(cut.querySelector("[data-dash]")).toHaveAttribute(
      "stroke-dasharray",
      "40 8 6 8",
    );
    expect(part(root, "edge-view")).toHaveTextContent("VIEW X");
    expect(part(root, "main-view")).toHaveTextContent(
      "MAIN VIEW · SCALE 1 : 1",
    );
    expect(part(root, "detail-a")).toHaveTextContent("DETAIL A");
    expect(part(root, "detail-a")).toHaveTextContent("SIGN-IN · SCALE 2 : 1");
    expect(part(root, "detail-b")).toHaveTextContent("DETAIL B");
    expect(part(root, "detail-b")).toHaveTextContent("YOUR KEY · SCALE 2 : 1");
    expect(part(root, "section")).toHaveTextContent("SECTION C–C");
    expect(part(root, "section")).toHaveTextContent(
      "WHAT CROSSES OVER TO AN OUTSIDE APP",
    );
  });
});

describe("View X and section line C–C", () => {
  type Box = { x: number; y: number; w: number; h: number };
  const LETTER = { size: 26, step: 14.5 };
  const meets = (a: Box, b: Box): boolean =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const num = (el: Element, name: string): number =>
    Number(el.getAttribute(name));
  const viewX = (): Box => EDGE_VIEW.box;

  it("cuts at y 1110 still, through the whole wheel, and lets no line, bar, arrow or letter of it meet View X", () => {
    expect(CUT.y).toBe(1110);
    const cut = part(drawn(), "cut-plane");
    const boxes: [string, Box][] = [];
    for (const line of cut.querySelectorAll("line")) {
      const half = num(line, "stroke-width") / 2;
      const [x1, x2] = [num(line, "x1"), num(line, "x2")].sort((a, b) => a - b);
      boxes.push([
        `line ${x1}-${x2}`,
        { x: x1!, y: num(line, "y1") - half, w: x2! - x1!, h: 2 * half },
      ]);
    }
    for (const x of CUT.arrows) {
      boxes.push([
        `arrow ${x}`,
        { x, y: CUT.y + CUT.arrow.dy, w: CUT.arrow.w, h: CUT.arrow.h },
      ]);
    }
    for (const letter of cut.querySelectorAll("text")) {
      boxes.push([
        `letter ${num(letter, "x")}`,
        {
          x: num(letter, "x"),
          y: num(letter, "y") - LETTER.size,
          w: (letter.textContent ?? "").length * LETTER.step,
          h: LETTER.size * 1.25,
        },
      ]);
    }
    expect(boxes).toHaveLength(2 + 2 + 2 + 1);
    const view = viewX();
    for (const [name, box] of boxes) {
      expect(meets(box, view), `${name} over View X`).toBe(false);
    }
    const reach = Math.sqrt(WHEEL.tip ** 2 - (CUT.y - WHEEL.cy) ** 2);
    expect(CUT.x1).toBeLessThan(WHEEL.cx - reach);
    expect(CUT.ends[1]).toBeGreaterThan(WHEEL.cx + reach);
    expect(CUT.x2).toBe(CUT.ends[1] + CUT.end);
  });

  const yOfLines = (el: Element): number[] =>
    [...(el.getAttribute("d") ?? "").matchAll(/M(-?[\d.]+) (-?[\d.]+)H/gu)].map(
      (found) => Number(found[2]),
    );
  const xOfLines = (el: Element): number[] =>
    [
      ...(el.getAttribute("d") ?? "").matchAll(
        /M(-?[\d.]+) -?[\d.]+H(-?[\d.]+)/gu,
      ),
    ].flatMap((found) => [Number(found[1]), Number(found[2])]);
  const stretchOf = (el: Element): { t: number; k: number } => {
    const style = el.getAttribute("style") ?? "";
    const t = /translateY\((-?[\d.e+-]+)px\)/u.exec(style);
    const k = /scaleY\((-?[\d.e+-]+)\)/u.exec(style);
    expect(t, style).not.toBeNull();
    return { t: Number(t![1]), k: k === null ? 1 : Number(k[1]) };
  };
  const edgeView = (over: Partial<WorldProps> = {}): HTMLElement =>
    part(drawn(over), "edge-view");
  const pick = (root: Element, selector: string): Element => {
    const found = root.querySelectorAll(selector);
    expect(found, selector).toHaveLength(1);
    return found[0]!;
  };
  const traced = (d: string): Pt[] => outline(d, 400);
  const pawlExtent = (lift: number): { top: number; bottom: number } => {
    const ys = traced(PAWL_SHAPE.body)
      .map((p) => about(p, PAWL_PIVOT, lift))
      .map((p) => p.y);
    return {
      top: Math.min(...ys, PAWL_PIVOT.y - PAWL_SHAPE.boss),
      bottom: Math.max(...ys, PAWL_PIVOT.y + PAWL_SHAPE.boss),
    };
  };
  const springExtent = (lift: number): { top: number; bottom: number } => {
    const { from, control, to, clamp, ratio, width } = SPRING;
    const ys = traced(
      `M${from.x} ${from.y}Q${control.x} ${control.y} ${to.x} ${to.y}`,
    )
      .map((p) => about(p, clamp, ratio * lift))
      .map((p) => p.y);
    return {
      top: Math.min(...ys) - width / 2,
      bottom: Math.max(...ys) + width / 2,
    };
  };
  const LUG_YS = numbers(FRAME_LUG.d).filter((_, at) => at % 2 === 1);

  it("projects every edge of View X from the main view: tip, root, hub, bore, lug, pivot, spring and pawl", () => {
    const view = edgeView();
    const disc = pick(view, "[data-disc]");
    expect(num(disc, "y")).toBe(WHEEL.cy - WHEEL.tip);
    expect(num(disc, "y") + num(disc, "height")).toBe(WHEEL.cy + WHEEL.tip);
    const root = pick(view, "[data-root]");
    expect(yOfLines(root)).toEqual([
      WHEEL.cy - WHEEL.root,
      WHEEL.cy + WHEEL.root,
    ]);
    expect(root).toHaveAttribute("stroke-dasharray", HIDDEN_DASH);
    const boss = pick(view, "[data-boss]");
    expect(num(boss, "y")).toBe(WHEEL.cy - WHEEL.hub);
    expect(num(boss, "y") + num(boss, "height")).toBe(WHEEL.cy + WHEEL.hub);
    const bore = pick(view, "[data-bore]");
    expect(yOfLines(bore)).toEqual([
      WHEEL.cy - WHEEL.bore,
      WHEEL.cy + WHEEL.bore,
    ]);
    expect(bore).toHaveAttribute("stroke-dasharray", HIDDEN_DASH);
    const lug = pick(view, "[data-lug]");
    expect(num(lug, "y")).toBe(Math.min(...LUG_YS));
    expect(num(lug, "y") + num(lug, "height")).toBe(Math.max(...LUG_YS));
    expect(lug).toHaveAttribute("fill", `url(#${HATCHING.id})`);
    const pin = pick(view, "[data-pivot]");
    expect(num(pin, "y") + num(pin, "height") / 2).toBe(PAWL_PIVOT.y);
    expect(num(pin, "height")).toBe(2 * PAWL_SHAPE.disc);
    const plate = part(view, "edge-pawl").querySelector("rect")!;
    const spring = part(view, "edge-spring").querySelector("rect")!;
    for (const [name, rect, want] of [
      ["pawl", plate, pawlExtent(0)],
      ["spring", spring, springExtent(0)],
    ] as const) {
      expect(num(rect, "y"), name).toBeCloseTo(want.top, 1);
      expect(num(rect, "y") + num(rect, "height"), name).toBeCloseTo(
        want.bottom,
        1,
      );
    }
    expect(springExtent(0).bottom).toBe(SPRING.to.y + SPRING.width / 2);
    const lines = pick(view, "[data-projection]");
    expect(lines.getAttribute("class")).toContain("stroke-rule-faint");
    expect(yOfLines(lines).sort((a, b) => a - b)).toEqual(
      [
        ...new Set([
          WHEEL.cy - WHEEL.tip,
          WHEEL.cy + WHEEL.tip,
          WHEEL.cy - WHEEL.hub,
          WHEEL.cy + WHEEL.hub,
          PAWL_PIVOT.y,
          Math.min(...LUG_YS),
          Math.max(...LUG_YS),
        ]),
      ].sort((a, b) => a - b),
    );
  });

  it("puts the pawl, the spring and the pin in the wheel's plane and the lug behind it, third-angle: front toward the main view", () => {
    const view = edgeView();
    const disc = pick(view, "[data-disc]");
    const [left, right] = [num(disc, "x"), num(disc, "x") + num(disc, "width")];
    for (const name of ["edge-pawl", "edge-spring"]) {
      const rect = part(view, name).querySelector("rect")!;
      expect(num(rect, "x"), name).toBeGreaterThan(left);
      expect(num(rect, "x") + num(rect, "width"), name).toBeLessThan(right);
    }
    for (const hole of view.querySelectorAll('[data-part="edge-hole"]')) {
      expect(xOfLines(hole)).toEqual([left, right, left, right]);
    }
    const lug = pick(view, "[data-lug]");
    expect(num(lug, "x")).toBeGreaterThan(right);
    const pin = pick(view, "[data-pivot]");
    const plate = part(view, "edge-pawl").querySelector("rect")!;
    expect(num(pin, "x")).toBeLessThan(num(plate, "x"));
    expect(num(pin, "x") + num(pin, "width")).toBeGreaterThan(
      num(lug, "x") + num(lug, "width"),
    );
    const slot = EDGE_VIEW.pin;
    expect(slot.rod.x1).toBeLessThan(num(plate, "x"));
    expect(slot.rod.x2).toBe(num(lug, "x") + num(lug, "width"));
    expect(slot.plate.top).toBe(num(plate, "y"));
    expect(slot.plate.bottom).toBe(num(plate, "y") + num(plate, "height"));
  });

  it("slides each hole and the index hole edge-on to cy + r·sin(θ + φ), where the turned main-view hole is", () => {
    for (const wheel of [0, 7.5, 15, 33, -45, 90, 200]) {
      const root = drawn({ wheelAngle: wheel });
      const circles = [
        ...part(root, "wheel").querySelectorAll(
          `circle[r="${WHEEL.holes.r}"], circle[data-index]`,
        ),
      ];
      expect(circles).toHaveLength(7);
      const turned = (index: boolean): number[] =>
        circles
          .filter((el) => el.hasAttribute("data-index") === index)
          .map(
            (el) => about({ x: num(el, "cx"), y: num(el, "cy") }, HUB, wheel).y,
          )
          .sort((a, b) => a - b);
      const holes = [
        ...part(root, "edge-view").querySelectorAll('[data-part="edge-hole"]'),
      ];
      expect(holes).toHaveLength(7);
      const slid = (index: boolean): number[] =>
        holes
          .filter((el) => el.hasAttribute("data-index") === index)
          .map((el) => {
            const [top, bottom] = yOfLines(el);
            const r = index ? WHEEL_EXTRAS.index.r : WHEEL.holes.r;
            expect(bottom! - top!).toBe(2 * r);
            expect(el).toHaveAttribute("data-follows", "wheel");
            expect(el).toHaveAttribute("data-slide");
            expect(el).toHaveAttribute("data-phase");
            expect(el).toHaveAttribute("stroke-dasharray", HIDDEN_DASH);
            return (top! + bottom!) / 2 + stretchOf(el).t;
          })
          .sort((a, b) => a - b);
      for (const index of [false, true]) {
        const want = turned(index);
        const got = slid(index);
        want.forEach((y, at) =>
          expect(Math.abs(got[at]! - y), `${wheel}° ${index}`).toBeLessThan(
            0.05,
          ),
        );
      }
    }
  });

  it("spans the pawl plate and the spring at their turned outline's extent at every lift from 0 to the release", () => {
    for (let lift = -8; lift <= RELEASE_LIFT; lift += 0.5) {
      for (const [plate, exact] of [
        ["pawl", pawlExtent(lift)],
        ["spring", springExtent(lift)],
      ] as const) {
        const span = spanAt(plate, lift);
        expect(Math.abs(span.top - exact.top), `${plate} ${lift}`).toBeLessThan(
          1,
        );
        expect(
          Math.abs(span.bottom - exact.bottom),
          `${plate} ${lift}`,
        ).toBeLessThan(1);
      }
    }
    for (const lift of [0, 4, NOSE_CLEAR, 20, RELEASE_LIFT]) {
      const view = edgeView({ pawlLift: lift });
      for (const plate of ["pawl", "spring"] as const) {
        const span = spanAt(plate, lift);
        const body = part(view, `edge-${plate}`);
        expect(body).toHaveAttribute("data-follows", "pawl");
        expect(body).toHaveAttribute("data-slide");
        expect(body).toHaveAttribute("data-plate", plate);
        const rect = body.querySelector("rect")!;
        const top = num(rect, "y");
        const tall = num(rect, "height");
        const { t, k } = stretchOf(body);
        expect(top + t, `${plate} ${lift}`).toBeCloseTo(span.top, 2);
        expect(top + t + k * tall, `${plate} ${lift}`).toBeCloseTo(
          span.bottom,
          2,
        );
        const edges = [
          ...view.querySelectorAll(`[data-part="edge-${plate}-edge"]`),
        ];
        expect(edges.map((el) => el.getAttribute("data-edge")).sort()).toEqual([
          "bottom",
          "top",
        ]);
        for (const edge of edges) {
          const [y] = yOfLines(edge);
          const want =
            edge.getAttribute("data-edge") === "top" ? span.top : span.bottom;
          expect(y! + stretchOf(edge).t, `${plate} ${lift}`).toBeCloseTo(
            want,
            2,
          );
          expect(stretchOf(edge).k).toBe(1);
        }
      }
    }
  });

  it("reads the pawl's and the spring's extent from tables built from their outlines; pnpm --filter @pawl/ui edge rebuilds them", () => {
    const built = edgeTables();
    expect(PAWL_SPAN).toEqual(built.pawl);
    expect(SPRING_SPAN).toEqual(built.spring);
  });

  it("holds the whole view in its box at every lift to the release and every turn, clear of the cut plane and Detail A", () => {
    const { box } = EDGE_VIEW;
    const inside = (b: Box, name: string): void => {
      expect(b.x, name).toBeGreaterThanOrEqual(box.x);
      expect(b.y, name).toBeGreaterThanOrEqual(box.y - 1e-9);
      expect(b.x + b.w, name).toBeLessThanOrEqual(box.x + box.w);
      expect(b.y + b.h, name).toBeLessThanOrEqual(box.y + box.h);
    };
    for (const lift of [0, NOSE_CLEAR, RELEASE_LIFT]) {
      const view = edgeView({ pawlLift: lift, wheelAngle: 37 });
      for (const el of view.querySelectorAll("rect")) {
        const { t, k } = el.closest("[data-slide]")
          ? stretchOf(el.closest("[data-slide]")!)
          : { t: 0, k: 1 };
        inside(
          {
            x: num(el, "x"),
            y: num(el, "y") + t,
            w: num(el, "width"),
            h: num(el, "height") * k,
          },
          `rect at ${lift}`,
        );
      }
    }
    expect(box.x).toBeGreaterThan(CUT.x2);
    expect(box.x + box.w).toBeLessThan(DETAIL.A.x);
    expect(EDGE_VIEW.projection.x2).toBeLessThan(box.x);
  });
});

describe("the safety pin, item 8", () => {
  type Box = { x: number; y: number; w: number; h: number };
  const centre: Pt = { x: SAFETY_PIN.cx, y: SAFETY_PIN.cy };
  const num = (el: Element, name: string): number =>
    Number(el.getAttribute(name));
  const classes = (el: Element): string[] =>
    (el.getAttribute("class") ?? "").split(/\s+/u);
  const arm = (lift: number): Pt[] =>
    outline(PAWL_SHAPE.body, 400).map((p) => about(p, PAWL_PIVOT, lift));
  const springAt = (lift: number): Pt[] =>
    outline(
      `M${SPRING.from.x} ${SPRING.from.y}Q${SPRING.control.x} ${SPRING.control.y} ${SPRING.to.x} ${SPRING.to.y}`,
      400,
    ).map((p) => about(p, SPRING.clamp, SPRING.ratio * lift));
  const toLine = (line: Pt[], p: Pt): number =>
    Math.min(...line.slice(1).map((q, at) => toSegment(line[at]!, q, p)));
  const leaders = (): { name: string; from: Pt; to: Pt }[] => [
    ...(["A", "B"] as const).map((id) => ({
      name: `leader ${id}`,
      from: P(CALLOUT[id].leader[0]),
      to: P(CALLOUT[id].leader[1]),
    })),
    ...ITEM_BALLOONS.filter((each) => each.item !== 8).map(
      ({ item, at, to }) => ({ name: `leader ${item}`, from: at, to }),
    ),
    { name: "pointer D", from: POINTER_D.from, to: POINTER_D.to },
  ];
  const balloons = (): { name: string; c: Pt }[] => [
    ...(["A", "B"] as const).map((id) => ({
      name: `balloon ${id}`,
      c: { x: CALLOUT[id].balloon.cx, y: CALLOUT[id].balloon.cy },
    })),
    ...ITEM_BALLOONS.filter((each) => each.item !== 8).map(({ item, at }) => ({
      name: `balloon ${item}`,
      c: at,
    })),
  ];

  it("draws the hole behind the pawl and the spring, so a lifted arm crosses over it, and the pin and balloon 8 in front of them", () => {
    const root = drawn();
    const before = (a: Element, b: Element): boolean =>
      (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
    const hole = part(root, "pin-hole");
    const pawl = part(root, "pawl");
    const spring = part(root, "spring");
    const pin = part(root, "pin");
    const balloon = [
      ...root.querySelectorAll('[data-part="item-balloon"]'),
    ].find((each) => each.textContent === "8")!;
    expect(before(hole, pawl)).toBe(true);
    expect(before(hole, spring)).toBe(true);
    expect(before(pawl, pin)).toBe(true);
    expect(before(spring, pin)).toBe(true);
    expect(before(pin, balloon)).toBe(true);
  });

  it("keeps one hole in the back plate always drawn, and the pin and the rod hidden until the catch", () => {
    const root = drawn();
    const hole = part(root, "pin-hole");
    expect(hole.tagName.toLowerCase()).toBe("circle");
    expect([num(hole, "cx"), num(hole, "cy"), num(hole, "r")]).toEqual([
      SAFETY_PIN.cx,
      SAFETY_PIN.cy,
      SAFETY_PIN.r,
    ]);
    expect(classes(hole)).not.toContain("opacity-0");
    expect(hole).toHaveAttribute("aria-hidden", "true");
    const pin = part(root, "pin");
    expect(classes(pin)).toEqual(
      expect.arrayContaining(["opacity-0", "pointer-events-none"]),
    );
    expect(pin).toHaveAttribute("aria-hidden", "true");
    const ring = pin.querySelector("circle")!;
    expect([num(ring, "cx"), num(ring, "cy"), num(ring, "r")]).toEqual([
      SAFETY_PIN.cx,
      SAFETY_PIN.cy,
      SAFETY_PIN.r,
    ]);
    expect(classes(ring)).toEqual(
      expect.arrayContaining(["fill-signal-base", "stroke-ink-strong"]),
    );
    const cross = numbers(pin.querySelector("path")!.getAttribute("d")!);
    expect(cross).toHaveLength(6);
    for (const [at, value] of cross.entries()) {
      expect(
        Math.min(Math.abs(value - centre.x), Math.abs(value - centre.y)),
        `cross ${at}`,
      ).toBeLessThan(SAFETY_PIN.r);
    }
    expect(classes(part(root, "edge-pin"))).toContain("opacity-0");
  });

  it("sits above the arm with the arm's top within 1 unit below it at lift 0, and stops the pawl from lifting", () => {
    const flat = arm(0);
    expect(enclosed(flat, centre)).toBe(false);
    expect(
      enclosed(flat, { x: centre.x, y: centre.y + SAFETY_PIN.r + 3 }),
    ).toBe(true);
    const gap = toEdge(flat, centre) - SAFETY_PIN.r;
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThanOrEqual(1);
    for (const lift of [0.5, 1, 2, 5]) {
      expect(
        arm(lift).some((p) => radius(p, centre) < SAFETY_PIN.r),
        `the arm lifted ${lift} meets the pin`,
      ).toBe(true);
    }
  });

  it("is at least 2 units clear of the spring at every lift, and of the leaders, balloons, rings, boss and lug", () => {
    for (let lift = 0; lift <= RELEASE_LIFT; lift += 1) {
      expect(
        toLine(springAt(lift), centre) - SAFETY_PIN.r - SPRING.width / 2,
        `spring at ${lift}`,
      ).toBeGreaterThanOrEqual(2);
    }
    for (const { name, from, to } of leaders()) {
      expect(
        toSegment(from, to, centre) - SAFETY_PIN.r,
        name,
      ).toBeGreaterThanOrEqual(2);
    }
    for (const { name, c } of balloons()) {
      expect(
        radius(centre, c) - SAFETY_PIN.r - CALLOUT.balloonR,
        name,
      ).toBeGreaterThanOrEqual(2);
    }
    for (const id of ["A", "B"] as const) {
      const ring = CALLOUT[id];
      expect(
        Math.abs(radius(centre, { x: ring.cx, y: ring.cy }) - ring.r) -
          SAFETY_PIN.r,
        `ring ${id}`,
      ).toBeGreaterThanOrEqual(2);
    }
    expect(
      radius(centre, PAWL_PIVOT) - PAWL_SHAPE.boss - SAFETY_PIN.r,
    ).toBeGreaterThanOrEqual(2);
    const lug = outline(FRAME_LUG.d, 50);
    expect(enclosed(lug, centre)).toBe(false);
    expect(toEdge(lug, centre) - SAFETY_PIN.r).toBeGreaterThanOrEqual(2);
  });

  it("is item 8: a balloon straight above the pin, its leader ending on the hole's rim at the top, and a row in the parts list", () => {
    const item = ITEM_BALLOONS.find((each) => each.item === 8)!;
    expect(radius(item.to, centre)).toBeCloseTo(SAFETY_PIN.r, 1);
    expect(item.to.x).toBe(SAFETY_PIN.cx);
    expect(item.to.y).toBeCloseTo(SAFETY_PIN.cy - SAFETY_PIN.r, 1);
    expect(item.at.x).toBe(SAFETY_PIN.cx);
    expect(item.at.y - CALLOUT.balloonR).toBeLessThan(item.to.y);
    expect(item.to.y - item.at.y).toBeGreaterThan(CALLOUT.balloonR);
    const row = [...part(drawn(), "parts-list").querySelectorAll("[data-row]")]
      .map((each) =>
        [...each.querySelectorAll("text")].map((cell) => cell.textContent),
      )
      .at(-1);
    expect(row).toEqual(["8", "SAFETY PIN", "C45 HRD", "1"]);
  });

  it("lies in View X as a rod at the pin's own y, from the front over the pawl plate to the lug's back face", () => {
    const root = drawn();
    const rod = part(root, "edge-pin");
    const shaft = rod.querySelector("[data-shaft]")!;
    expect(num(shaft, "y") + num(shaft, "height") / 2).toBe(SAFETY_PIN.cy);
    expect(num(shaft, "height")).toBe(2 * SAFETY_PIN.r);
    const { rod: axle, plate: over } = EDGE_VIEW.pin;
    expect(axle.y).toBe(SAFETY_PIN.cy);
    expect(axle.r).toBe(SAFETY_PIN.r);
    expect(num(shaft, "x") + num(shaft, "width")).toBe(axle.x2);
    const head = rod.querySelector("[data-head]")!;
    expect(num(head, "x")).toBe(axle.x1);
    expect(num(head, "width")).toBe(axle.head);
    expect(num(shaft, "x")).toBe(axle.x1 + axle.head);
    const plate = part(root, "edge-pawl").querySelector("rect")!;
    expect(axle.x1).toBeLessThan(num(plate, "x"));
    const bottom = num(shaft, "y") + num(shaft, "height");
    expect(bottom).toBeLessThanOrEqual(over.top);
    expect(over.top - bottom).toBeLessThan(1);
    expect(
      part(root, "edge-pawl").compareDocumentPosition(rod) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).not.toBe(0);
    const { box } = EDGE_VIEW;
    const inside = (b: Box): void => {
      expect(b.x).toBeGreaterThanOrEqual(box.x);
      expect(b.y).toBeGreaterThanOrEqual(box.y);
      expect(b.x + b.w).toBeLessThanOrEqual(box.x + box.w);
      expect(b.y + b.h).toBeLessThanOrEqual(box.y + box.h);
    };
    for (const el of rod.querySelectorAll("rect")) {
      inside({
        x: num(el, "x"),
        y: num(el, "y"),
        w: num(el, "width"),
        h: num(el, "height"),
      });
    }
    expect(rod.getAttribute("style")).toContain(
      `translateX(${-axle.travel}px)`,
    );
  });

  it("derives the rod's y and the pin's centre from one constant, never two literals", () => {
    const source = readFileSync(
      resolve(import.meta.dirname, "geometry.ts"),
      "utf8",
    );
    const literal = String(SAFETY_PIN.cy).replace(".", "\\.");
    expect(source.match(new RegExp(`\\b${literal}\\b`, "gu"))).toHaveLength(1);
    const rods = readFileSync(
      resolve(import.meta.dirname, "../parts/SafetyPin.tsx"),
      "utf8",
    );
    expect(rods).not.toMatch(/\b\d{3}(?:\.\d+)?\b/u);
  });
});

describe("the projection lines of View X", () => {
  const ENDS = EDGE_VIEW.projection;
  const shift = 2 * (WHEEL.cx - (EDGE_VIEW.disc.x + EDGE_VIEW.disc.w / 2));
  const POSES = [
    { name: "third-angle, View X to the right", move: 0, hop: 0 },
    {
      name: "first-angle, View X to the left",
      move: shift,
      hop: ENDS.across,
    },
  ] as const;
  const reach = (y: number): number =>
    Math.sqrt(Math.max(0, WHEEL.tip ** 2 - (y - WHEEL.cy) ** 2));
  const apart = (a: Pt, b: Pt, c: Pt, d: Pt): number =>
    Math.min(
      toSegment(c, d, a),
      toSegment(c, d, b),
      toSegment(a, b, c),
      toSegment(a, b, d),
    );

  it("lie between View X and the main view in both poses of the projection egg", () => {
    const { box } = EDGE_VIEW;
    expect(ENDS.across).toBe(box.w + 2 * ENDS.gap + (ENDS.x2 - ENDS.x1));
    for (const { name, move, hop } of POSES) {
      const [left, right] = [box.x + move, box.x + box.w + move];
      const [x1, x2] = [ENDS.x1 + move + hop, ENDS.x2 + move + hop];
      for (const y of ENDS.ys) {
        if (move === 0) {
          expect(x2, `${name} at ${y}`).toBeLessThan(left);
          expect(x1, `${name} at ${y}`).toBeGreaterThan(
            WHEEL.cx + reach(y) + 2,
          );
        } else {
          expect(x1, `${name} at ${y}`).toBeGreaterThan(right);
          expect(x2, `${name} at ${y}`).toBeLessThan(WHEEL.cx - reach(y) - 2);
        }
      }
    }
  });

  it("stay at least 2 units from every balloon and every leader, item 8's too, in both poses", () => {
    const discs = [
      ...(["A", "B"] as const).map((id) => ({
        name: `balloon ${id}`,
        c: { x: CALLOUT[id].balloon.cx, y: CALLOUT[id].balloon.cy },
      })),
      ...ITEM_BALLOONS.map(({ item, at }) => ({
        name: `balloon ${item}`,
        c: at,
      })),
    ];
    const leaders = [
      ...(["A", "B"] as const).map((id) => ({
        name: `leader ${id}`,
        from: P(CALLOUT[id].leader[0]),
        to: P(CALLOUT[id].leader[1]),
      })),
      ...ITEM_BALLOONS.map(({ item, at, to }) => ({
        name: `leader ${item}`,
        from: at,
        to,
      })),
    ];
    expect(discs.map((each) => each.name)).toContain("balloon 8");
    for (const { name, move, hop } of POSES) {
      for (const y of ENDS.ys) {
        const a = { x: ENDS.x1 + move + hop, y };
        const b = { x: ENDS.x2 + move + hop, y };
        for (const { name: what, c } of discs) {
          expect(
            toSegment(a, b, c) - CALLOUT.balloonR,
            `${what} at ${y}, ${name}`,
          ).toBeGreaterThanOrEqual(2);
        }
        for (const { name: what, from, to } of leaders) {
          expect(
            apart(a, b, from, to),
            `${what} at ${y}, ${name}`,
          ).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });
});

describe("the section's hatch", () => {
  it("clips 45 degree lines to the rectangle and draws no zero-length segment", () => {
    const d = hatchPath({ x: 0, y: 0, w: 20, h: 10 }, 8);
    expect(d).toBe("M0 8L8 0M6 10L16 0M14 10L20 4");
    expect(d.split("M").filter(Boolean)).toHaveLength(3);
  });

  it("keeps every segment of both bands inside its band", () => {
    const root = drawn();
    const paths = [...root.querySelectorAll('[data-part="hatch"] path')];
    expect(paths).toHaveLength(2);
    [HATCH.top, HATCH.bottom].forEach((band, at) => {
      const values = numbers(paths[at]!.getAttribute("d")!);
      expect(values).toHaveLength(147 * 4);
      for (let line = 0; line < values.length; line += 4) {
        const [x1, y1, x2, y2] = values.slice(line, line + 4) as [
          number,
          number,
          number,
          number,
        ];
        expect(Math.hypot(x2 - x1, y2 - y1)).toBeGreaterThan(0);
        for (const x of [x1, x2]) {
          expect(x).toBeGreaterThanOrEqual(band.x);
          expect(x).toBeLessThanOrEqual(band.x + band.w);
        }
        for (const y of [y1, y2]) {
          expect(y).toBeGreaterThanOrEqual(band.y);
          expect(y).toBeLessThanOrEqual(band.y + band.h);
        }
      }
    });
  });
});

describe("the frame lug and the leaf spring", () => {
  const follows = (a: Element, b: Element): boolean =>
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;

  it("hatches the lug, holds two screws well inside it and draws it under the wheel and the pawl", () => {
    const root = drawn();
    const lug = part(root, "lug");
    const body = lug.querySelector("path")!;
    expect(body).toHaveAttribute("d", FRAME_LUG.d);
    expect(body).toHaveAttribute("fill", `url(#${HATCHING.id})`);
    expect(body.getAttribute("class")).toContain("stroke-ink-strong");
    const polygon = endpoints(FRAME_LUG.d);
    const screws = [...lug.querySelectorAll("[data-screw]")];
    expect(screws).toHaveLength(2);
    for (const screw of screws) {
      const head = screw.querySelector("circle")!;
      const at = {
        x: Number(head.getAttribute("cx")),
        y: Number(head.getAttribute("cy")),
      };
      expect(head).toHaveAttribute("r", String(SCREW.r));
      expect(enclosed(polygon, at)).toBe(true);
      expect(toEdge(polygon, at)).toBeGreaterThan(SCREW.r);
    }
    expect(follows(lug, part(root, "wheel"))).toBe(true);
    expect(follows(lug, part(root, "pawl"))).toBe(true);
  });

  it("notches the lug to the pawl's boss, which overlaps it and is drawn over it", () => {
    const polygon = endpoints(FRAME_LUG.d);
    expect(enclosed(polygon, PAWL_PIVOT)).toBe(false);
    const gap = toEdge(polygon, PAWL_PIVOT);
    expect(gap).toBeGreaterThan(0);
    expect(gap).toBeLessThan(PAWL_SHAPE.boss);
  });

  it("clamps the spring to the lug, outside the pawl, and draws it over the pawl", () => {
    const root = drawn();
    const spring = part(root, "spring");
    const polygon = endpoints(FRAME_LUG.d);
    expect(spring.closest('[data-part="pawl"]')).toBeNull();
    expect(follows(part(root, "pawl"), spring)).toBe(true);
    expect(enclosed(polygon, SPRING.from)).toBe(true);
    expect(enclosed(polygon, SPRING.clamp)).toBe(true);
    const [strap, core] = [...spring.querySelectorAll("path")];
    expect(strap).toHaveAttribute("stroke-width", String(SPRING.width));
    expect(core).toHaveAttribute("stroke-width", String(SPRING.core));
    for (const stroke of [strap!, core!]) {
      expect(stroke).toHaveAttribute(
        "d",
        `M${SPRING.from.x} ${SPRING.from.y}Q${SPRING.control.x} ${SPRING.control.y} ${SPRING.to.x} ${SPRING.to.y}`,
      );
    }
  });

  it("makes the spring a follower of the pawl, turning about its clamp at ratio times the lift", () => {
    const rest = part(drawn(), "spring");
    expect(rest).toHaveAttribute("data-follows", "pawl");
    expect(rest).toHaveAttribute("data-ratio", String(SPRING.ratio));
    expect(rest.style.transformBox).toBe("view-box");
    expect(rest.style.transformOrigin).toBe(
      `${SPRING.clamp.x}px ${SPRING.clamp.y}px`,
    );
    expect(rest.style.getPropertyValue("--ratio")).toBe(String(SPRING.ratio));
    expect(turnOf(rest)).toBeCloseTo(0, 6);
    const lifted = part(drawn({ pawlLift: 10 }), "spring");
    expect(turnOf(lifted)).toBeCloseTo(SPRING.ratio * 10, 6);
  });

  it("keeps the spring's free end on the pawl's top edge across the pawl's lift", () => {
    const edge = outline(PAWL_SHAPE.body, 400);
    const about = (p: Pt, c: Pt, degrees: number): Pt => {
      const turn = (degrees * Math.PI) / 180;
      const x = p.x - c.x;
      const y = p.y - c.y;
      return {
        x: c.x + x * Math.cos(turn) - y * Math.sin(turn),
        y: c.y + x * Math.sin(turn) + y * Math.cos(turn),
      };
    };
    const stand = (lift: number): { end: Pt; back: Pt[] } => ({
      end: about(SPRING.to, SPRING.clamp, SPRING.ratio * lift),
      back: edge.map((p) => about(p, PAWL_PIVOT, lift)),
    });
    const gap = (lift: number): number => {
      const { end, back } = stand(lift);
      return Math.min(...back.map((p) => Math.hypot(p.x - end.x, p.y - end.y)));
    };
    for (let lift = 0; lift <= 20; lift += 0.5) {
      expect(
        Math.abs(gap(lift) - SPRING.width / 2),
        `at ${lift} degrees`,
      ).toBeLessThanOrEqual(1);
    }
    for (let lift = -8; lift <= 24; lift += 0.5) {
      expect(
        Math.abs(gap(lift) - SPRING.width / 2),
        `at ${lift} degrees`,
      ).toBeLessThanOrEqual(2.5);
      const { end, back } = stand(lift);
      expect(enclosed(back, end), `the end at ${lift} degrees`).toBe(false);
    }
  });

  it("lets a tap on the lug or the spring reach whatever lies under it", () => {
    const root = drawn();
    for (const el of [part(root, "lug"), part(root, "spring").parentElement!]) {
      expect(el.getAttribute("class")).toContain("pointer-events-none");
    }
  });

  it("rests the spring's free end on the pawl's top edge, and not inside it", () => {
    const edge = outline(PAWL_SHAPE.body);
    const gap = Math.min(
      ...edge.map((p) => Math.hypot(p.x - SPRING.to.x, p.y - SPRING.to.y)),
    );
    expect(gap).toBeLessThanOrEqual(SPRING.width / 2 + 0.75);
    expect(enclosed(edge, SPRING.to)).toBe(false);
    const nearest = edge.reduce((best, p) =>
      Math.hypot(p.x - SPRING.to.x, p.y - SPRING.to.y) <
      Math.hypot(best.x - SPRING.to.x, best.y - SPRING.to.y)
        ? p
        : best,
    );
    expect(nearest.y).toBeLessThan(PAWL_PIVOT.y);
    expect(nearest.y).toBeGreaterThan(SPRING.to.y);
  });
});

function about(p: Pt, centre: Pt, degrees: number): Pt {
  const turn = (degrees * Math.PI) / 180;
  const dx = p.x - centre.x;
  const dy = p.y - centre.y;
  return {
    x: centre.x + dx * Math.cos(turn) - dy * Math.sin(turn),
    y: centre.y + dx * Math.sin(turn) + dy * Math.cos(turn),
  };
}

function overlap(wheel: number, lift: number): number {
  const polygon = wheelPolygon();
  const pawl = outline(PAWL_SHAPE.body).map((p) => about(p, PAWL_PIVOT, lift));
  let deepest = 0;
  for (const p of pawl) {
    const seen = about(p, HUB, -wheel);
    if (enclosed(polygon, seen)) {
      deepest = Math.max(deepest, toEdge(polygon, seen));
    }
  }
  for (const corner of polygon) {
    const seen = about(corner, HUB, wheel);
    if (enclosed(pawl, seen)) deepest = Math.max(deepest, toEdge(pawl, seen));
  }
  return deepest;
}

describe("the backlash and the lifted pawl", () => {
  it("lets the wheel back from its seat only until the locking face meets the nose", () => {
    expect(BACKLASH_DEG).toBe(backlash());
    expect(BACKLASH_DEG).toBeGreaterThan(0);
    expect(BACKLASH_DEG).toBeLessThan(0.1);
    for (let step = 0; step <= 20; step += 1) {
      expect(overlap((-BACKLASH_DEG * step) / 20, 0)).toBeLessThanOrEqual(0.25);
    }
    expect(overlap(-BACKLASH_DEG - 0.1, 0)).toBeGreaterThan(0.25);
  });

  it("measures the room from wherever the wheel stands, a tooth apart", () => {
    for (const seat of [-90, -15, 15, 345]) {
      expect(backlash(seat)).toBeCloseTo(BACKLASH_DEG, 6);
    }
    expect(backlash(2.5)).toBeCloseTo(2.5 + BACKLASH_DEG, 6);
    expect(backlash(7.5)).toBeCloseTo(7.5 + BACKLASH_DEG, 6);
  });

  it("frees the wheel once the pawl's nose has left the tip circle", () => {
    expect(pawlReach(0)).toBeLessThan(WHEEL.tip);
    expect(pawlReach(6)).toBeLessThan(WHEEL.tip);
    for (const lift of [12, 20, 24]) {
      expect(pawlReach(lift)).toBeGreaterThanOrEqual(WHEEL.tip);
      expect(backlash(0, lift)).toBe(Infinity);
      for (let wheel = -30; wheel <= 30; wheel += 0.5) {
        expect(overlap(wheel, lift)).toBe(0);
      }
    }
    expect(backlash(0, 6)).toBeLessThan(0.1);
  });

  it("is the drawn outline that it turns about the pivot", () => {
    const drawn = outline(PAWL_SHAPE.body);
    const lifted = pawlOutline(10);
    for (const p of pawlOutline(0)) {
      expect(drawn.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < 1)).toBe(
        true,
      );
    }
    for (const [index, p] of pawlOutline(0).entries()) {
      const q = about(p, PAWL_PIVOT, 10);
      expect(lifted[index]!.x).toBeCloseTo(q.x, 9);
      expect(lifted[index]!.y).toBeCloseTo(q.y, 9);
    }
  });
});

describe("the pawl as a follower of the teeth", () => {
  it("clears the tip circle at the lift the nose reaches it, and not before", () => {
    expect(pawlReach(NOSE_CLEAR)).toBeCloseTo(WHEEL.tip, 6);
    expect(pawlReach(NOSE_CLEAR - 0.01)).toBeLessThan(WHEEL.tip);
    expect(NOSE_CLEAR).toBeGreaterThan(6);
    expect(NOSE_CLEAR).toBeLessThan(12);
  });

  it("reads the cam from tables built from the outline; pnpm --filter @pawl/ui cam rebuilds them", () => {
    const built = camTables();
    expect(RIDE).toEqual(built.ride);
    expect(YIELD).toEqual(built.yield);
  });

  it("names the failure when no lift up to the clear one fits", () => {
    expect(() => camTables(() => false)).toThrow(
      expect.objectContaining({
        name: "NoFit",
        message: expect.stringContaining("pawl lift"),
      }),
    );
    expect(() => camTables((_wheel, lift) => lift >= NOSE_CLEAR)).toThrow(
      expect.objectContaining({
        name: "NoFit",
        message: expect.stringContaining("wheel turn (deg) up to one pitch"),
      }),
    );
  });

  it("rides the back of the tooth from the seat to the tip, never lower than it fits and never cutting it", () => {
    expect(rideAt(0)).toBe(0);
    expect(rideAt(-BACKLASH_DEG)).toBe(0);
    expect(rideAt(15)).toBe(NOSE_CLEAR);
    let last = 0;
    for (let at = 0; at <= 15; at += 0.05) {
      const lift = rideAt(at);
      expect(lift).toBeGreaterThanOrEqual(last - 1e-9);
      expect(lift).toBeLessThanOrEqual(NOSE_CLEAR);
      expect(overlap(at, lift), `at ${at}`).toBeLessThanOrEqual(0.25);
      if (lift > 0.1) {
        expect(overlap(at, lift - 0.1), `under at ${at}`).toBeGreaterThan(0);
      }
      last = lift;
    }
  });

  it("gives the wheel the turn the hooked face needs for the nose to lift off the seat", () => {
    expect(yieldAt(0)).toBe(0);
    expect(yieldAt(NOSE_CLEAR)).toBe(0);
    expect(dropAt()).toBeGreaterThan(0.5);
    expect(dropAt()).toBeLessThan(2);
    for (let lift = 0.25; lift < NOSE_CLEAR; lift += 0.25) {
      expect(yieldAt(lift)).toBeLessThanOrEqual(dropAt() + 1e-9);
      expect(overlap(yieldAt(lift), lift), `lift ${lift}`).toBeLessThanOrEqual(
        0.25,
      );
      if (lift >= 1 && lift <= NOSE_CLEAR - 1) {
        expect(overlap(0, lift), `static at ${lift}`).toBeGreaterThan(0.25);
      }
    }
  });

  it("knows a fit as the drawn outlines do", () => {
    expect(fits(0, 0)).toBe(true);
    expect(fits(0, 2)).toBe(false);
    expect(fits(dropAt(), 10)).toBe(true);
    expect(fits(7.5, NOSE_CLEAR)).toBe(true);
    expect(fits(-1, 0)).toBe(false);
  });
});

function eased(css: string): (x: number) => number {
  const [x1, y1, x2, y2] = css.match(/-?\d*\.?\d+/gu)!.map(Number) as [
    number,
    number,
    number,
    number,
  ];
  const along = (a: number, b: number, s: number): number =>
    3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
  return (x) => {
    let [low, high] = [0, 1];
    for (let step = 0; step < 40; step += 1) {
      const s = (low + high) / 2;
      if (along(x1, x2, s) < x) low = s;
      else high = s;
    }
    return along(y1, y2, (low + high) / 2);
  };
}

describe("the Worker's pages, where the pawl moves in CSS", () => {
  const theme = readFileSync(resolve(process.cwd(), "src/theme.css"), "utf8");
  const turn = (name: string): number =>
    Number(new RegExp(`--turn-${name}:\\s*([\\d.]+)deg`, "u").exec(theme)![1]);
  const span = (x: number): number => Math.min(1, Math.max(0, x));

  it("states the wheel's give and the overtravel the geometry needs, rounded up", () => {
    let most = 0;
    for (let lift = 0.01; lift <= turn("hold"); lift += 0.01) {
      most = Math.max(most, yieldAt(lift) / lift);
    }
    expect(turn("yield")).toBeGreaterThanOrEqual(turn("hold") * most);
    expect(turn("yield")).toBeCloseTo(turn("hold") * most, 2);
    expect(turn("drop")).toBeGreaterThanOrEqual(dropAt());
    expect(turn("drop")).toBeCloseTo(dropAt(), 2);
  });

  it("asks: the pawl is tried and the wheel gives under it, never cutting a tooth", () => {
    const out = eased(EASE.out);
    for (let t = 0; t <= DUR.pawl; t += 1) {
      const half = t / DUR.pawl < 0.5;
      const local = half ? (2 * t) / DUR.pawl : 2 - (2 * t) / DUR.pawl;
      const share = half ? out(span(local)) : 1 - out(span(1 - local));
      const lift = turn("hold") * share;
      const wheel = 45 + turn("yield") * share;
      expect(overlap(wheel, lift), `at ${t}`).toBeLessThanOrEqual(0.25);
    }
  });

  it("lets go: the pawl clears before the wheel runs back, never cutting a tooth", () => {
    const out = eased(EASE.out);
    const free = eased(EASE.free);
    const end = DUR.tick + DUR.coast;
    for (let t = 0; t <= end; t += 2) {
      const lift = 24 * out(span(t / DUR.pawl));
      const coasted = free(span((t - DUR.tick) / DUR.coast));
      const from = 45 + turn("drop");
      const wheel = from + (-45 - from) * coasted;
      expect(overlap(wheel, lift), `at ${t}`).toBeLessThanOrEqual(0.25);
    }
  });
});

describe("involute", () => {
  it("draws a module 20 gear of 28 teeth between its root and tip circles", () => {
    const c = { x: 100, y: 200 };
    const gear = involute(c, 20, 28, 0);
    expect(gear).toMatchObject({ pitch: 280, tip: 300, root: 255 });
    for (const p of endpoints(gear.d)) {
      expect(radius(p, c)).toBeGreaterThanOrEqual(255 - 0.05);
      expect(radius(p, c)).toBeLessThanOrEqual(300 + 0.05);
    }
    expect(gear.d.match(/A300 300 0 0 1/g)).toHaveLength(28);
    expect(gear.d.match(/A255 255 0 0 1/g)).toHaveLength(56);
  });

  it("turns the whole gear by the rotation it is given", () => {
    const c = { x: 0, y: 0 };
    const at = (turn: number): Pt => endpoints(involute(c, 20, 10, turn).d)[0]!;
    expect(wrap(angle(at(90), c) - angle(at(0), c))).toBeCloseTo(90, 1);
    expect(radius(at(90), c)).toBeCloseTo(radius(at(0), c), 1);
  });
});

describe("the gear train", () => {
  const follows = (a: Element, b: Element): boolean =>
    (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const followers = (root: HTMLElement, name: string): HTMLElement[] => [
    ...root.querySelectorAll<HTMLElement>(
      `[data-part="train"][data-name="${name}"]`,
    ),
  ];
  const pitchOf = (g: Gear): number => (20 * g.teeth) / 2;
  const polygonOf = (g: Gear, turn = 0): Pt[] =>
    endpoints(involute(g.centre, 20, g.teeth, g.rotation + turn).d);
  const pitchPoint = (a: Gear, b: Gear): Pt => {
    const reach = radius(b.centre, a.centre);
    const k = pitchOf(a) / reach;
    return {
      x: a.centre.x + (b.centre.x - a.centre.x) * k,
      y: a.centre.y + (b.centre.y - a.centre.y) * k,
    };
  };
  const overlap = (a: Pt[], b: Pt[], at: Pt): number => {
    let count = 0;
    for (let x = at.x - 70; x <= at.x + 70; x += 1) {
      for (let y = at.y - 70; y <= at.y + 70; y += 1) {
        const p = { x, y };
        if (enclosed(a, p) && enclosed(b, p)) count += 1;
      }
    }
    return count;
  };
  const meshes: [Gear, Gear][] = [
    [TRAIN.gear, TRAIN.pinion],
    [TRAIN.pinion, TRAIN.drive],
  ];

  it("seats each gear on its mate's pitch radii: a = 380 and 240", () => {
    const { gear, pinion, drive } = TRAIN;
    expect(gear.centre).toEqual(HUB);
    expect(pinion.centre.x).toBeCloseTo(491.3, 1);
    expect(pinion.centre.y).toBeCloseTo(631.3, 1);
    expect(drive.centre.x).toBeCloseTo(251.3, 1);
    expect(drive.centre.y).toBeCloseTo(631.3, 1);
    expect(radius(pinion.centre, gear.centre)).toBeCloseTo(
      pitchOf(gear) + pitchOf(pinion),
      6,
    );
    expect(radius(pinion.centre, gear.centre)).toBeCloseTo(380, 6);
    expect(radius(drive.centre, pinion.centre)).toBeCloseTo(
      pitchOf(pinion) + pitchOf(drive),
      6,
    );
    expect(radius(drive.centre, pinion.centre)).toBeCloseTo(240, 6);
    expect([gear.teeth, pinion.teeth, drive.teeth]).toEqual([28, 10, 14]);
    expect([gear.ratio, pinion.ratio, drive.ratio]).toEqual([1, -2.8, 2]);
  });

  it("meshes each pair with a tooth facing a gap at the pitch point, on both sides of the line of centres", () => {
    for (const [a, b] of meshes) {
      const at = pitchPoint(a, b);
      const along = {
        x: b.centre.x - a.centre.x,
        y: b.centre.y - a.centre.y,
      };
      const reach = Math.hypot(along.x, along.y);
      const normal = { x: -along.y / reach, y: along.x / reach };
      const first = polygonOf(a);
      const second = polygonOf(b);
      for (const side of [-1, 1]) {
        const p = { x: at.x + side * normal.x, y: at.y + side * normal.y };
        expect(enclosed(first, p), `${a.name} ${side}`).not.toBe(
          enclosed(second, p),
        );
      }
    }
    const [hub, pinion] = meshes[0]!;
    expect(enclosed(polygonOf(hub), pitchPoint(hub, pinion))).toBe(true);
    expect(enclosed(polygonOf(pinion), pitchPoint(hub, pinion))).toBe(false);
  });

  it("never lets two meshed gears overlap, and leaves no slack, at any wheel angle", () => {
    for (const [a, b] of meshes) {
      const at = pitchPoint(a, b);
      for (const wheel of [0, 7, 15, 30]) {
        expect(
          overlap(
            polygonOf(a, a.ratio * wheel),
            polygonOf(b, b.ratio * wheel),
            at,
          ),
          `${a.name} and ${b.name} at ${wheel}`,
        ).toBe(0);
      }
      for (const slip of [-1, 1]) {
        expect(
          overlap(polygonOf(a), polygonOf(b, slip), at),
          `${b.name} slipped ${slip}`,
        ).toBeGreaterThan(0);
      }
    }
  });

  it("draws gear 4, pinion 5 and drive gear 6 as followers of the wheel, each about its own centre", () => {
    const root = drawn();
    const all = [...root.querySelectorAll('[data-part="train"]')];
    expect(all.map((el) => el.getAttribute("data-name")).sort()).toEqual([
      "drive-6",
      "gear-4",
      "pinion-5",
      "pinion-5",
    ]);
    for (const gear of Object.values(TRAIN)) {
      const found = followers(root, gear.name);
      expect(found.length).toBeGreaterThan(0);
      for (const el of found) {
        expect(el).toHaveAttribute("data-follows", "wheel");
        expect(el).toHaveAttribute("data-ratio", String(gear.ratio));
        expect(el.style.transformBox).toBe("view-box");
        const [originX, originY] = el.style.transformOrigin
          .split(" ")
          .map((value) => Number.parseFloat(value));
        expect(originX).toBeCloseTo(gear.centre.x, 2);
        expect(originY).toBeCloseTo(gear.centre.y, 2);
        expect(turnOf(el)).toBeCloseTo(0, 6);
        expect(el.style.getPropertyValue("--ratio")).toBe(String(gear.ratio));
      }
    }
  });

  it("paints the followers at ratio times the wheel's angle: 30, -84 and 60 degrees at 30", () => {
    const root = drawn({ wheelAngle: 30 });
    expect(part(root, "wheel").getAttribute("style")).toContain(
      "rotate(30deg)",
    );
    for (const [name, turn] of [
      ["gear-4", 30],
      ["pinion-5", -84],
      ["drive-6", 60],
    ] as const) {
      for (const el of followers(root, name)) {
        expect(turnOf(el), name).toBeCloseTo(turn, 6);
      }
    }
  });

  it("draws gear 4 as hidden lines only, above the wheel and under the pawl", () => {
    const root = drawn();
    const hidden = part(root, "hidden-lines");
    const [gear] = followers(root, "gear-4");
    expect(followers(root, "gear-4")).toHaveLength(1);
    expect(hidden).toContainElement(gear!);
    expect(hidden.getAttribute("class")).toContain("stroke-ink-muted");
    expect(hidden.getAttribute("class")).toContain("fill-none");
    expect(hidden).toHaveAttribute("stroke-dasharray", HIDDEN_DASH);
    expect(HIDDEN_DASH).toBe("8 5");
    const lines = gear!.querySelectorAll("*");
    expect(lines).toHaveLength(1);
    expect(lines[0]).toHaveAttribute("d", outlineOf(TRAIN.gear).d);
    expect(gear!.innerHTML).not.toContain("fill-paper");
    expect(follows(part(root, "wheel"), hidden)).toBe(true);
    expect(follows(hidden, part(root, "pawl"))).toBe(true);
  });

  it("draws pinion 5 solid outside the wheel's tip circle and dashed inside it", () => {
    const root = drawn();
    const [solid, dashed] = followers(root, "pinion-5");
    const outside = solid!.parentElement!;
    const inside = dashed!.parentElement!;
    expect(outside).toHaveAttribute("clip-path", `url(#${TRAIN_CLIP.outside})`);
    expect(inside).toHaveAttribute("clip-path", `url(#${TRAIN_CLIP.inside})`);
    expect(outside.getAttribute("style")).toBeNull();
    expect(inside.getAttribute("style")).toBeNull();
    const body = solid!.querySelector("path")!;
    expect(body).toHaveAttribute("d", outlineOf(TRAIN.pinion).d);
    expect(body.getAttribute("class")).toContain("fill-paper-raised");
    expect(body.getAttribute("class")).toContain("stroke-ink-strong");
    expect(body).not.toHaveAttribute("stroke-dasharray");
    expect(solid!.closest('[data-part="hidden-lines"]')).toBeNull();
    const line = dashed!.querySelector("path")!;
    expect(line).toHaveAttribute("d", outlineOf(TRAIN.pinion).d);
    expect(dashed!.querySelectorAll("*")).toHaveLength(1);
    expect(dashed!.closest('[data-part="hidden-lines"]')).toBe(
      part(root, "hidden-lines"),
    );
    expect(follows(solid!, part(root, "wheel"))).toBe(true);
    expect(follows(part(root, "wheel"), dashed!)).toBe(true);
  });

  it("clips on the wheel's tip circle with ids of its own, outside the turning groups", () => {
    const root = drawn();
    expect(TRAIN_CLIP.outside).toBe("world-outside-wheel");
    expect(TRAIN_CLIP.inside).toBe("world-inside-wheel");
    for (const id of Object.values(TRAIN_CLIP)) {
      expect(root.querySelectorAll(`[id="${id}"]`)).toHaveLength(1);
      expect(root.querySelector(`[id="${id}"]`)!.closest("[data-part]")).toBe(
        null,
      );
    }
    const circle = root.querySelector(`#${TRAIN_CLIP.inside} circle`)!;
    expect(circle).toHaveAttribute("cx", String(WHEEL.cx));
    expect(circle).toHaveAttribute("cy", String(WHEEL.cy));
    expect(circle).toHaveAttribute("r", String(WHEEL.tip));
    const cut = root.querySelector(`#${TRAIN_CLIP.outside} path`)!;
    expect(cut).toHaveAttribute("clip-rule", "evenodd");
    expect(cut.getAttribute("d")).toContain(
      `M${WHEEL.cx - WHEEL.tip} ${WHEEL.cy}a${WHEEL.tip} ${WHEEL.tip} 0 1 0 ${2 * WHEEL.tip} 0a${WHEEL.tip} ${WHEEL.tip} 0 1 0 ${-2 * WHEEL.tip} 0Z`,
    );
  });

  it("gives drive gear 6 its web, hub, bore, centre lines and a crank that turns with it", () => {
    const root = drawn();
    const [drive] = followers(root, "drive-6");
    const { centre } = TRAIN.drive;
    expect(drive!.querySelector("path")).toHaveAttribute(
      "d",
      outlineOf(TRAIN.drive).d,
    );
    const rings = [...drive!.querySelectorAll("circle")].map((c) =>
      c.getAttribute("r"),
    );
    expect(rings).toEqual([
      String(outlineOf(TRAIN.drive).pitch),
      String(GEAR_DETAILS.drive.web),
      String(GEAR_DETAILS.drive.hub),
      String(GEAR_DETAILS.drive.bore),
      String(CRANK.knob),
      String(CRANK.pin),
    ]);
    const crank = crankOf(centre);
    const strokes = [...drive!.querySelectorAll("path")].slice(1);
    expect(strokes.map((p) => p.getAttribute("d"))).toEqual([crank.d, crank.d]);
    expect(strokes.map((p) => p.getAttribute("stroke-width"))).toEqual([
      String(CRANK.strap),
      String(CRANK.core),
    ]);
    const knob = drive!.querySelectorAll("circle")[4]!;
    expect(Number(knob.getAttribute("cx"))).toBeCloseTo(
      centre.x + CRANK.to.x,
      1,
    );
    expect(Number(knob.getAttribute("cy"))).toBeCloseTo(
      centre.y + CRANK.to.y,
      1,
    );
  });

  it("draws the centre lines of pinion 5 and drive gear 6 still, outside the turning groups", () => {
    const root = drawn({ wheelAngle: 30 });
    for (const [gear, reach] of [
      [TRAIN.pinion, GEAR_DETAILS.pinion.axis],
      [TRAIN.drive, GEAR_DETAILS.drive.axis],
    ] as const) {
      const lines = root.querySelectorAll(
        `path[d="${crossPath(gear.centre, reach)}"]`,
      );
      expect(lines).toHaveLength(1);
      expect(lines[0]!.closest('[data-part="train"]')).toBeNull();
      expect(lines[0]!.getAttribute("class")).toContain("stroke-rule-faint");
    }
  });

  it("draws the wheel's centre lines still as well, over the hidden lines and under the pawl", () => {
    const root = drawn({ wheelAngle: 30 });
    const lines = root.querySelectorAll(
      `path[d="${crossPath(HUB, WHEEL.tip + 20)}"]`,
    );
    expect(lines).toHaveLength(1);
    const cross = lines[0]!;
    expect(cross.closest('[data-part="wheel"]')).toBeNull();
    expect(cross.closest('[data-part="train"]')).toBeNull();
    expect(cross.getAttribute("class")).toContain("stroke-rule-faint");
    expect(follows(part(root, "hidden-lines"), cross)).toBe(true);
    expect(follows(cross, part(root, "pawl"))).toBe(true);
  });

  it("keeps every centre line out of a tap's way", () => {
    const root = drawn();
    for (const [gear, reach] of [
      [{ centre: HUB }, WHEEL.tip + 20],
      [TRAIN.pinion, GEAR_DETAILS.pinion.axis],
      [TRAIN.drive, GEAR_DETAILS.drive.axis],
    ] as const) {
      const line = root.querySelector(
        `path[d="${crossPath(gear.centre, reach)}"]`,
      )!;
      expect(line.getAttribute("class")).toContain("pointer-events-none");
    }
  });

  it("fades the hidden lines by their stroke, not by a layer of the whole group", () => {
    const hidden = part(drawn(), "hidden-lines");
    expect(hidden).toHaveAttribute("stroke-opacity", "0.8");
    expect(hidden.getAttribute("class")).not.toMatch(/(^|\s)opacity-/u);
  });

  it("hangs the HOLD and LOCKED OUT tags' string from the pawl's pivot", () => {
    expect(TAG_HANG.x + 66).toBe(PAWL_PIVOT.x);
    expect(TAG_HANG.y).toBe(PAWL_PIVOT.y);
  });
});

describe("Detail D, the parts list, the pitch dimension, the balloons and the pointer", () => {
  type Box = { x: number; y: number; w: number; h: number };
  const FACE: Record<string, [number, number]> = {
    "type-heading-m": [26, 14.5],
    "type-data": [13, 7.8],
    "type-label": [11, 7.5],
  };
  const around = (c: Pt, r: number): Box => ({
    x: c.x - r,
    y: c.y - r,
    w: 2 * r,
    h: 2 * r,
  });
  const num = (el: Element, name: string): number =>
    Number(el.getAttribute(name));
  const discOf = (el: Element): { c: Pt; r: number } => ({
    c: { x: num(el, "cx"), y: num(el, "cy") },
    r: num(el, "r"),
  });
  const meets = (a: Box, b: Box): boolean =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  const touches = (box: Box, c: Pt, r: number): boolean =>
    Math.hypot(
      c.x - Math.max(box.x, Math.min(c.x, box.x + box.w)),
      c.y - Math.max(box.y, Math.min(c.y, box.y + box.h)),
    ) < r;
  const walk = (a: Pt, b: Pt): Pt[] =>
    Array.from({ length: 401 }, (_, at) => ({
      x: a.x + ((b.x - a.x) * at) / 400,
      y: a.y + ((b.y - a.y) * at) / 400,
    }));
  const crosses = (a: Pt, b: Pt, c: Pt, d: Pt): boolean => {
    const side = (p: Pt, q: Pt, r: Pt): number =>
      Math.sign((q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x));
    return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
  };
  const textBox = (el: Element): Box => {
    const name = Object.keys(FACE).find((each) =>
      el.getAttribute("class")?.includes(each),
    )!;
    const [size, step] = FACE[name]!;
    const w = (el.textContent ?? "").length * step;
    const x = num(el, "x");
    return {
      x: el.getAttribute("text-anchor") === "middle" ? x - w / 2 : x,
      y: num(el, "y") - size,
      w,
      h: size * 1.25,
    };
  };
  const union = (boxes: Box[]): Box => {
    const x = Math.min(...boxes.map((b) => b.x));
    const y = Math.min(...boxes.map((b) => b.y));
    return {
      x,
      y,
      w: Math.max(...boxes.map((b) => b.x + b.w)) - x,
      h: Math.max(...boxes.map((b) => b.y + b.h)) - y,
    };
  };
  const PANELS: [string, Box][] = [
    ["detail A", DETAIL.A],
    ["detail B", DETAIL.B],
    ["section C", DETAIL.C],
    ["title block", TITLE_BLOCK],
    [
      "notes",
      {
        x: NOTES.x,
        y: NOTES.headingY,
        w: NOTES.w,
        h: NOTES.items.at(-1)!.y + 30 - NOTES.headingY,
      },
    ],
    ["notes card", DETAIL_N],
    ["revisions", REVISIONS],
    ["revisions card", DETAIL_TABLE],
    ["View X", EDGE_VIEW.box],
  ];
  const CALLOUTS = (["A", "B"] as const).map((id) => {
    const at = CALLOUT[id];
    const [from, to] = at.leader;
    return {
      id,
      ring: { c: { x: at.cx, y: at.cy }, r: at.r },
      leader: [
        { x: from[0], y: from[1] },
        { x: to[0], y: to[1] },
      ] as [Pt, Pt],
      balloon: {
        c: { x: at.balloon.cx, y: at.balloon.cy },
        r: CALLOUT.balloonR,
      },
    };
  });
  const leaders = (): { name: string; from: Pt; to: Pt }[] => [
    ...ITEM_BALLOONS.map(({ item, at, to }) => ({
      name: `balloon ${item}`,
      from: at,
      to,
    })),
    { name: "pointer D", from: POINTER_D.from, to: POINTER_D.to },
  ];
  const shapes = (root: HTMLElement): [string, Box][] => {
    const found: [string, Box][] = [];
    for (const el of root.querySelectorAll(
      '[data-part="item-balloon"] circle',
    )) {
      const { c, r } = discOf(el);
      found.push([`balloon ${c.x},${c.y}`, around(c, r)]);
    }
    const { c, r } = discOf(part(root, "detail-d").querySelector("circle")!);
    found.push(["detail D", around(c, r)]);
    found.push([
      "parts list",
      union(
        [...part(root, "parts-list").querySelectorAll("rect")].map((el) => ({
          x: num(el, "x"),
          y: num(el, "y"),
          w: num(el, "width"),
          h: num(el, "height"),
        })),
      ),
    ]);
    for (const name of [
      "detail-d",
      "parts-list",
      "pitch-dimension",
      "pointer-d",
    ]) {
      for (const el of part(root, name).querySelectorAll("text")) {
        if (el.getAttribute("dominant-baseline") === "central") continue;
        if (el.style.opacity === "0") continue;
        found.push([`${name} "${el.textContent}"`, textBox(el)]);
      }
    }
    return found;
  };

  it("draws Detail D as a circle of r 165 at (1780, 1760)", () => {
    const detail = part(drawn(), "detail-d");
    const ring = [...detail.children].find((el) => el.tagName === "circle")!;
    expect(discOf(ring)).toEqual({ c: { x: 1780, y: 1760 }, r: 165 });
    expect(DETAIL_D).toMatchObject({ cx: 1780, cy: 1760, r: 165, scale: 2.6 });
    expect(ring.getAttribute("class")).toContain("stroke-ink-strong");
  });

  it("shows the engagement at 2.6 : 1 about (756, 556), clipped to the circle by an id of its own", () => {
    const root = drawn();
    const detail = part(root, "detail-d");
    const clip = detail.querySelector("clipPath")!;
    expect(root.querySelectorAll(`[id="${clip.id}"]`)).toHaveLength(1);
    expect(clip.id).toBe(DETAIL_D.clip);
    expect([...Object.values(TRAIN_CLIP), HATCHING.id]).not.toContain(clip.id);
    expect(discOf(clip.querySelector("circle")!)).toEqual({
      c: { x: 1780, y: 1760 },
      r: 165,
    });
    const clipped = detail.querySelector(`[clip-path="url(#${clip.id})"]`)!;
    const scaled = [...clipped.querySelectorAll("g[transform]")];
    expect(scaled.length).toBeGreaterThan(0);
    for (const shown of scaled) {
      expect(shown.getAttribute("transform")).toBe(
        "translate(1780 1760) scale(2.6) translate(-756 -556)",
      );
    }
    const paths = [...clipped.querySelectorAll("path")];
    const wheel = part(root, "wheel").querySelector("path")!;
    expect(paths[0]).toHaveAttribute("d", wheel.getAttribute("d")!);
    expect(WHEEL_PATH).toBe(
      ratchetPath(HUB, WHEEL.tip, WHEEL.root, WHEEL.teeth),
    );
    expect(paths[1]).toHaveAttribute("d", PAWL_SHAPE.body);
    expect(paths[0]!.getAttribute("class")).toContain("fill-paper-raised");
    expect(paths[1]!.getAttribute("class")).toContain("fill-signal-base");
    const onSheet = (p: Pt): Pt => ({
      x: 1780 + (p.x - 756) * 2.6,
      y: 1760 + (p.y - 556) * 2.6,
    });
    expect(onSheet({ x: 756, y: 556 })).toEqual({ x: 1780, y: 1760 });
    for (const p of [PAWL_TIP, endpoints(PAWL_SHAPE.body)[0]!]) {
      expect(radius(onSheet(p), { x: 1780, y: 1760 })).toBeLessThan(165);
    }
  });

  it("writes the drawing's copy, the angle and the load on it", () => {
    const text = part(drawn(), "detail-d").textContent;
    for (const line of [
      "DETAIL D",
      "PAWL ENGAGED · SCALE 2.6 : 1",
      "THE LOAD PULLS THE PAWL IN",
      "15°",
      "F",
    ]) {
      expect(text).toContain(line);
    }
  });

  const magnified = (p: Pt): Pt => ({
    x: DETAIL_D.cx + (p.x - DETAIL_D.at.x) * DETAIL_D.scale,
    y: DETAIL_D.cy + (p.y - DETAIL_D.at.y) * DETAIL_D.scale,
  });

  it.each([
    ["wheel", HUB, 30],
    ["pawl", PAWL_PIVOT, 4],
  ] as const)(
    "turns its %s with the main one, 1 : 1, about the magnified centre",
    (driver, centre, degrees) => {
      const root = drawn({ wheelAngle: 30, pawlLift: 4 });
      const detail = part(root, "detail-d");
      const found = [
        ...detail.querySelectorAll<HTMLElement>(`[data-follows="${driver}"]`),
      ];
      expect(found).toHaveLength(1);
      const el = found[0]!;
      expect(el).toHaveAttribute("data-part", `detail-${driver}`);
      expect(el).toHaveAttribute("data-ratio", "1");
      expect(el.style.transformBox).toBe("view-box");
      const [x, y] = el.style.transformOrigin
        .split(" ")
        .map((value) => Number.parseFloat(value));
      expect(x).toBeCloseTo(magnified(centre).x, 6);
      expect(y).toBeCloseTo(magnified(centre).y, 6);
      expect(el.style.getPropertyValue("--ratio")).toBe("1");
      expect(turnOf(el)).toBeCloseTo(degrees, 6);
      expect(el.closest(`[clip-path="url(#${DETAIL_D.clip})"]`)).not.toBeNull();
      const inner = el.querySelector("g[transform]")!;
      expect(inner.getAttribute("transform")).toBe(
        "translate(1780 1760) scale(2.6) translate(-756 -556)",
      );
      expect(inner.querySelector("path")).toHaveAttribute(
        "d",
        driver === "wheel" ? WHEEL_PATH : PAWL_SHAPE.body,
      );
    },
  );

  it("puts the wheel's magnified centre outside the circle and the nose inside it", () => {
    const centre = { x: DETAIL_D.cx, y: DETAIL_D.cy };
    expect(radius(magnified(HUB), centre)).toBeGreaterThan(DETAIL_D.r);
    expect(radius(magnified(PAWL_TIP), centre)).toBeLessThan(DETAIL_D.r);
  });

  it("draws nothing of its parts outside its circle", () => {
    const detail = part(drawn({ wheelAngle: 30, pawlLift: 20 }), "detail-d");
    const clipped = detail.querySelector(
      `[clip-path="url(#${DETAIL_D.clip})"]`,
    )!;
    for (const el of detail.querySelectorAll("path, [data-follows]")) {
      expect(clipped.contains(el), el.outerHTML.slice(0, 80)).toBe(true);
    }
    const free = [...detail.querySelectorAll("circle")].filter(
      (el) => !el.closest("clipPath"),
    );
    expect(free).toHaveLength(1);
    expect(discOf(free[0]!)).toEqual({
      c: { x: DETAIL_D.cx, y: DETAIL_D.cy },
      r: DETAIL_D.r,
    });
  });

  const shownNote = (lift: number): string[] =>
    [...part(drawn({ pawlLift: lift }), "detail-d").querySelectorAll("text")]
      .filter((el) => el.style.opacity !== "0")
      .map((el) => el.textContent ?? "")
      .filter((text) => text.startsWith("PAWL"));

  it.each([
    [0, "PAWL ENGAGED · SCALE 2.6 : 1"],
    [NOSE_CLEAR, "PAWL ENGAGED · SCALE 2.6 : 1"],
    [NOSE_CLEAR + 0.01, "PAWL CLEAR · SCALE 2.6 : 1"],
    [24, "PAWL CLEAR · SCALE 2.6 : 1"],
  ])("reads the pawl's state at a lift of %f: %s", (lift, note) => {
    expect(shownNote(lift)).toEqual([note]);
  });

  it("lets the pawl's lift choose the note, by opacity alone", () => {
    const detail = part(drawn(), "detail-d");
    const signs = [...detail.querySelectorAll<HTMLElement>("[data-shows]")];
    expect(signs.map((el) => el.getAttribute("data-shows"))).toEqual([
      "engaged",
      "clear",
    ]);
    const [engagedNote, clearNote] = signs;
    expect(engagedNote!.getAttribute("x")).toBe(clearNote!.getAttribute("x"));
    expect(engagedNote!.getAttribute("y")).toBe(clearNote!.getAttribute("y"));
    expect(signs.map((el) => el.style.opacity)).toEqual(["1", "0"]);
    for (const el of signs) expect(el.closest("[data-follows]")).toBeNull();
  });

  it("knows the pawl is engaged while its nose is inside the tip circle", () => {
    expect(engaged(0)).toBe(true);
    expect(engaged(NOSE_CLEAR)).toBe(true);
    expect(engaged(NOSE_CLEAR + 0.01)).toBe(false);
    expect(engaged(24)).toBe(false);
    const inside = (lift: number): boolean =>
      pawlReach(lift) < WHEEL.tip + 1e-3;
    let checked = 0;
    for (let lift = -400; lift <= 400; lift += 0.25) {
      if (inside(lift - 1e-6) !== inside(lift + 1e-6)) continue;
      expect(engaged(lift), String(lift)).toBe(inside(lift));
      checked += 1;
    }
    expect(checked).toBeGreaterThan(3_000);
    expect(engaged(-150)).toBe(false);
    expect(engaged(360)).toBe(true);
  });

  it("tells engaged from clear at once, many times in a frame", () => {
    const start = performance.now();
    for (let at = 0; at < 10_000; at += 1) engaged((at % 300) / 10);
    expect(performance.now() - start).toBeLessThan(50);
  });

  it("lists the eight parts under a header, at (2393, 1010)", () => {
    const list = part(drawn(), "parts-list");
    expect(list).toHaveTextContent("PARTS LIST");
    const rows = [...list.querySelectorAll("[data-row]")];
    expect(
      rows.map((row) =>
        [...row.querySelectorAll("text")].map((cell) => cell.textContent),
      ),
    ).toEqual([
      ["ITEM", "PART", "MATL", "QTY"],
      ["1", "RATCHET WHEEL z24", "C45", "1"],
      ["2", "PAWL", "C45 HRD", "1"],
      ["3", "LEAF SPRING", "SPRING STL", "1"],
      ["4", "GEAR z28 m20", "C45", "1"],
      ["5", "PINION z10 m20", "C45", "1"],
      ["6", "DRIVE GEAR z14 + CRANK", "C45", "1"],
      ["7", "FRAME LUG", "S235", "1"],
      ["8", "SAFETY PIN", "C45 HRD", "1"],
    ]);
    expect(PARTS_LIST).toMatchObject({ x: 2393, y: 1010, w: 350, row: 28 });
    rows.forEach((row, at) => {
      const rect = row.querySelector("rect")!;
      expect(num(rect, "x")).toBe(2393);
      expect(num(rect, "y")).toBe(1010 + 28 * at);
      expect(num(rect, "width")).toBe(350);
      expect(num(rect, "height")).toBe(28);
      expect(rect.getAttribute("class")).toContain(
        at === 0 ? "fill-paper-sunk" : "fill-paper-raised",
      );
    });
  });

  it("keeps every cell of the parts list inside its column", () => {
    const list = part(drawn(), "parts-list");
    const { x, w, columns, pad } = PARTS_LIST;
    const edges = [x, ...columns.map((at) => x + at), x + w];
    for (const row of list.querySelectorAll("[data-row]")) {
      [...row.querySelectorAll("text")].forEach((cell, at) => {
        const start = num(cell, "x");
        expect(start, cell.textContent!).toBeGreaterThanOrEqual(
          edges[at]! + pad,
        );
        expect(
          start + cell.textContent!.length * FACE["type-label"]![1],
          cell.textContent!,
        ).toBeLessThan(edges[at + 1]!);
      });
    }
    const rules = [...list.children]
      .find((el) => el.tagName === "path")!
      .getAttribute("d")!;
    expect(
      [...rules.matchAll(/M(\d+(?:\.\d+)?) /g)].map((found) =>
        Number(found[1]),
      ),
    ).toEqual(columns.map((at) => x + at));
  });

  it("draws the 15 degree tooth pitch under the wheel, with the wheel's z and hook", () => {
    const dimension = part(drawn(), "pitch-dimension");
    const texts = [...dimension.querySelectorAll("text")];
    expect(texts.map((each) => each.textContent)).toEqual([
      "15°",
      "z 24 · HOOK 15°",
    ]);
    const [arc, extensions] = [...dimension.querySelectorAll("path")];
    const ends = endpoints(arc!.getAttribute("d")!);
    expect(ends).toHaveLength(2);
    expect(wrap(angle(ends[1]!) - angle(ends[0]!))).toBeCloseTo(15, 1);
    for (const end of ends) {
      expect(radius(end)).toBeCloseTo(395, 0);
      expect(end.y).toBeGreaterThan(WHEEL.cy + WHEEL.tip * 0.85);
    }
    const lines = endpoints(extensions!.getAttribute("d")!);
    expect(lines).toHaveLength(4);
    [0, 1].forEach((at) => {
      expect(radius(lines[at * 2]!)).toBeCloseTo(WHEEL.tip + 4, 0);
      expect(wrap(angle(lines[at * 2 + 1]!) - angle(ends[at]!))).toBeCloseTo(
        0,
        1,
      );
    });
    for (const each of texts) {
      expect(num(each, "y")).toBeGreaterThan(WHEEL.cy + WHEEL.tip);
      expect(num(each, "x")).toBeGreaterThan(WHEEL.cx);
      expect(num(each, "x")).toBeLessThan(WHEEL.cx + WHEEL.tip);
    }
  });

  it("numbers the parts 1 to 8 in balloons placed as in the design", () => {
    const root = drawn();
    const balloons = [...root.querySelectorAll('[data-part="item-balloon"]')];
    expect(balloons.map((each) => each.textContent)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
      "8",
    ]);
    expect(
      balloons.map((each) => {
        const { c } = discOf(each.querySelector("circle")!);
        return [c.x, c.y];
      }),
    ).toEqual([
      [520, 1060],
      [990, 395],
      [1125, 405],
      [700, 1080],
      [420, 470],
      [120, 820],
      [1130, 640],
      [800, 420],
    ]);
    for (const each of balloons) {
      expect(discOf(each.querySelector("circle")!).r).toBe(CALLOUT.balloonR);
    }
    expect(root.querySelectorAll('[data-part="balloon"]')).toHaveLength(2);
  });

  it("ends each balloon's leader on the part it numbers", () => {
    const target = (item: number): Pt =>
      ITEM_BALLOONS.find((each) => each.item === item)!.to;
    const pawl = outline(PAWL_SHAPE.body);
    const spring = outline(
      `M${SPRING.from.x} ${SPRING.from.y}Q${SPRING.control.x} ${SPRING.control.y} ${SPRING.to.x} ${SPRING.to.y}`,
    );
    expect(enclosed(wheelPolygon(), target(1))).toBe(true);
    expect(enclosed(pawl, target(2)) || toEdge(pawl, target(2)) <= 3).toBe(
      true,
    );
    expect(
      Math.min(...spring.map((p) => radius(p, target(3)))),
    ).toBeLessThanOrEqual(SPRING.width / 2);
    for (const [item, gear] of [
      [4, TRAIN.gear],
      [5, TRAIN.pinion],
      [6, TRAIN.drive],
    ] as const) {
      expect(radius(target(item), gear.centre)).toBeLessThan(
        outlineOf(gear).root,
      );
      expect(enclosed(endpoints(outlineOf(gear).d), target(item))).toBe(true);
    }
    expect(enclosed(endpoints(FRAME_LUG.d), target(7))).toBe(true);
  });

  it("lands dot 4 on the wheel's material, inside gear 4's root circle", () => {
    const dot = ITEM_BALLOONS.find((each) => each.item === 4)!.to;
    expect(enclosed(wheelPolygon(), dot)).toBe(true);
    for (const hole of holeCentres()) {
      expect(radius(dot, { x: hole.cx, y: hole.cy })).toBeGreaterThan(
        WHEEL.holes.r,
      );
    }
    expect(radius(dot)).toBeGreaterThan(WHEEL.hub);
    expect(radius(dot)).toBeLessThan(outlineOf(TRAIN.gear).root);
  });

  it("keeps dot 2 on the pawl's outline at every lift, on the pivot boss rim that turns in place", () => {
    const dot = ITEM_BALLOONS.find((each) => each.item === 2)!.to;
    const turned = (p: Pt, degrees: number): Pt => {
      const turn = (degrees * Math.PI) / 180;
      const x = p.x - PAWL_PIVOT.x;
      const y = p.y - PAWL_PIVOT.y;
      return {
        x: PAWL_PIVOT.x + x * Math.cos(turn) - y * Math.sin(turn),
        y: PAWL_PIVOT.y + x * Math.sin(turn) + y * Math.cos(turn),
      };
    };
    const body = outline(PAWL_SHAPE.body, 400);
    const boss = Array.from({ length: 720 }, (_, k) => ({
      x: PAWL_PIVOT.x + PAWL_SHAPE.boss * Math.cos((k * Math.PI) / 360),
      y: PAWL_PIVOT.y + PAWL_SHAPE.boss * Math.sin((k * Math.PI) / 360),
    }));
    for (let lift = -8; lift <= 24; lift += 0.5) {
      const near = Math.min(
        toEdge(
          body.map((p) => turned(p, lift)),
          dot,
        ),
        toEdge(
          boss.map((p) => turned(p, lift)),
          dot,
        ),
      );
      expect(near, `at ${lift} degrees`).toBeLessThan(1);
    }
    expect(radius(dot, PAWL_PIVOT)).toBeCloseTo(PAWL_SHAPE.boss, 0);
  });

  it("points D at the pawl's nose with an arrow", () => {
    const pointer = part(drawn(), "pointer-d");
    expect(pointer).toHaveTextContent("D");
    expect(
      toEdge(outline(PAWL_SHAPE.body), POINTER_D.from),
    ).toBeLessThanOrEqual(3);
    const [line, head] = [...pointer.querySelectorAll("path")];
    expect(endpoints(line!.getAttribute("d")!)).toEqual([
      POINTER_D.from,
      POINTER_D.to,
    ]);
    expect(head!.getAttribute("class")).toContain("fill-ink-strong");
    expect(endpoints(head!.getAttribute("d")!)[0]).toEqual(POINTER_D.from);
  });

  it("lets no balloon, pointer, Detail D, parts list or dimension meet a panel, the notes, the title block, the revisions or the callouts", () => {
    const root = drawn();
    for (const [name, box] of shapes(root)) {
      for (const [other, panel] of PANELS) {
        expect(meets(box, panel), `${name} over ${other}`).toBe(false);
      }
      for (const { id, ring, balloon } of CALLOUTS) {
        expect(touches(box, ring.c, ring.r), `${name} over callout ${id}`).toBe(
          false,
        );
        expect(
          touches(box, balloon.c, balloon.r),
          `${name} over balloon ${id}`,
        ).toBe(false);
      }
    }
    for (const { name, from, to } of leaders()) {
      const along = walk(from, to);
      for (const [other, panel] of PANELS) {
        expect(
          along.some(
            (p) =>
              p.x > panel.x &&
              p.x < panel.x + panel.w &&
              p.y > panel.y &&
              p.y < panel.y + panel.h,
          ),
          `${name} through ${other}`,
        ).toBe(false);
      }
      for (const { id, leader, balloon } of CALLOUTS) {
        expect(
          crosses(from, to, leader[0], leader[1]),
          `${name} across leader ${id}`,
        ).toBe(false);
        expect(
          along.some((p) => radius(p, balloon.c) < balloon.r),
          `${name} through balloon ${id}`,
        ).toBe(false);
      }
    }
  });

  it("leaves the parts list clear of the notes card above it", () => {
    expect(DETAIL_N.y + DETAIL_N.h).toBeLessThan(PARTS_LIST.y - 11);
  });

  it("takes no tap and says nothing to assistive technology", () => {
    const root = drawn();
    for (const name of [
      "detail-d",
      "parts-list",
      "pitch-dimension",
      "pointer-d",
      "items",
    ]) {
      expect(part(root, name).getAttribute("class")).toContain(
        "pointer-events-none",
      );
      expect(part(root, name)).toHaveAttribute("aria-hidden", "true");
    }
  });
});

describe("TitleBlock", () => {
  it("shows the values it is given and the fixed cells", () => {
    const root = drawn();
    const block = part(root, "title-block");
    const cell = (name: string) =>
      block.querySelector<HTMLElement>(`[data-cell="${name}"]`)!;
    const value = (name: string) =>
      cell(name).querySelector("[data-value]")!.textContent;
    expect(value("title")).toBe("PAWL — IDENTITY");
    expect(value("dwg-no")).toBe("PWL-001");
    expect(value("sheet")).toBe("1 OF 3");
    expect(cell("sheet")).toHaveTextContent("SHEET");
    expect(value("client")).toBe("WIKI");
    expect(value("holder")).toBe("ada");
    expect(value("session")).toBe("ENGAGED · 7 DAYS");
    expect(value("scale")).toBe("1 : 1");
    expect(value("proj")).toBe("⊕◁");
    expect(value("privacy")).toBe("SHEET 2");
    expect(value("terms")).toBe("SHEET 3");
    expect(value("rev")).toBe("D · 3ff810f");
    expect(cell("session")).toHaveTextContent("SESSION");
  });

  it("takes a scale and a projection of its own", () => {
    const root = drawn({
      titleBlock: { ...TITLE, scale: "NTS", proj: "◁⊕" },
    });
    const block = part(root, "title-block");
    expect(block).toHaveTextContent("NTS");
    expect(block).toHaveTextContent("◁⊕");
    expect(block).not.toHaveTextContent("1 : 1");
  });

  it("draws every cell as plain text until a handler is given", () => {
    const block = part(drawn(), "title-block");
    expect(block.querySelectorAll("button")).toHaveLength(0);
    expect(block.querySelector('[data-cell="rev"]')!.tagName).toBe("DIV");
    expect(block.querySelector('[data-cell="proj"]')!.tagName).toBe("DIV");
  });

  it("makes REV a sound switch and PROJ a click, only when asked", () => {
    const rev = vi.fn();
    const proj = vi.fn();
    const root = drawn({
      titleBlock: { ...TITLE, onRev: rev, onProj: proj, sound: true },
    });
    const block = within(part(root, "title-block"));
    const sound = block.getByRole("button", {
      name: "REV D · 3ff810f, sound",
    });
    expect(sound).toHaveAttribute("data-cell", "rev");
    expect(sound).toHaveAttribute("aria-pressed", "true");
    expect(sound).not.toHaveAttribute("tabindex");
    expect(sound).toHaveTextContent("D · 3ff810f");
    fireEvent.click(sound);
    expect(rev).toHaveBeenCalledTimes(1);
    const symbol = block.getByRole("button", {
      name: "PROJ ⊕◁, third-angle projection",
    });
    expect(symbol).toHaveAttribute("data-cell", "proj");
    expect(symbol).not.toHaveAttribute("tabindex");
    expect(symbol).not.toHaveAttribute("aria-pressed");
    fireEvent.click(symbol);
    expect(proj).toHaveBeenCalledTimes(1);
    expect(rev).toHaveBeenCalledTimes(1);
  });

  it("names the projection it shows, and draws no block inside a button", () => {
    const root = drawn({
      titleBlock: {
        ...TITLE,
        proj: "◁⊕",
        onProj: () => undefined,
        onRev: () => undefined,
      },
    });
    const block = part(root, "title-block");
    expect(
      within(block).getByRole("button", {
        name: "PROJ ◁⊕, first-angle projection",
      }),
    ).toBeInTheDocument();
    for (const button of block.querySelectorAll("button")) {
      expect(button.querySelector("div")).toBeNull();
      expect(button.querySelector("[data-label]")).not.toBeNull();
      expect(button.querySelector("[data-value]")).not.toBeNull();
    }
  });

  it("reads sound as off by default", () => {
    const root = drawn({ titleBlock: { ...TITLE, onRev: () => undefined } });
    expect(
      within(part(root, "title-block")).getByRole("button", {
        name: /sound$/,
      }),
    ).toHaveAttribute("aria-pressed", "false");
  });

  it("links PRIVACY and TERMS to their sheets", () => {
    const root = drawn();
    const block = within(part(root, "title-block"));
    expect(block.getByRole("link", { name: /privacy/i })).toHaveAttribute(
      "href",
      "/privacy",
    );
    expect(block.getByRole("link", { name: /terms/i })).toHaveAttribute(
      "href",
      "/terms",
    );
    expect(block.getAllByRole("link")).toHaveLength(2);
  });

  it("keeps the PRIVACY and TERMS cells in the same tab", () => {
    const links = within(part(drawn(), "title-block")).getAllByRole("link");
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).not.toHaveAttribute("target");
      expect(link).not.toHaveAttribute("rel");
    }
  });

  it("divides its first row between the title, the drawing number and the sheet, without growing", () => {
    const block = part(drawn(), "title-block");
    const row = block.querySelector('[data-cell="title"]')!.parentElement!;
    expect(
      [...row.children].map((cell) => cell.getAttribute("data-cell")),
    ).toEqual(["title", "dwg-no", "sheet"]);
    expect(row.className).toContain("grid-cols-[240px_100px_100px]");
  });

  it("truncates every cell with an ellipsis instead of widening it", () => {
    const root = drawn({
      titleBlock: { ...TITLE, holder: "a-very-long-holder-name@example.org" },
    });
    const block = part(root, "title-block");
    const cells = block.querySelectorAll("[data-cell]");
    expect(cells).toHaveLength(11);
    for (const cell of cells) {
      expect(cell.className).toContain("min-w-0");
      expect(cell.querySelector("[data-value]")!.className).toContain(
        "truncate",
      );
      expect(cell.querySelector("[data-label]")!.className).toContain(
        "truncate",
      );
    }
  });

  it("keeps one strike line in the holder cell, drawn at zero width, for the release to draw", () => {
    const root = drawn();
    const block = part(root, "title-block");
    const lines = block.querySelectorAll('[data-part="strike"]');
    expect(lines).toHaveLength(1);
    const [line] = lines;
    expect(block.querySelector('[data-cell="holder"]')!.contains(line!)).toBe(
      true,
    );
    expect(line).toHaveAttribute("aria-hidden", "true");
    expect(line!.className).toContain("[transform:scaleX(0)]");
    expect(line!.className).toContain("origin-left");
    expect(
      block.querySelector('[data-cell="holder"] [data-value]'),
    ).toHaveTextContent("ada");
  });

  it("sits in the lower right corner of the sheet, in world units", () => {
    const root = drawn();
    const box = part(root, "title-block").closest("foreignObject")!;
    expect(box).toHaveAttribute("x", "2300");
    expect(box).toHaveAttribute("y", "1742.8");
    expect(box).toHaveAttribute("width", "440");
    expect(box).toHaveAttribute("height", "197.3");
  });
});

describe("Notes", () => {
  it("renders notes 1 to 7 in order, each at its own y", () => {
    const root = drawn();
    const notes = [...root.querySelectorAll<HTMLElement>("[data-note]")];
    expect(notes.map((note) => note.dataset.note)).toEqual([
      "1",
      "2",
      "3",
      "4",
      "5",
      "6",
      "7",
    ]);
    notes.forEach((note, index) => {
      expect(note.textContent).toMatch(new RegExp(`^${index + 1}\\. `));
      const box = note.closest("foreignObject")!;
      expect(box).toHaveAttribute("x", "2400");
      expect(box).toHaveAttribute("y", String(NOTES.items[index]!.y));
      expect(box).toHaveAttribute("width", "340");
    });
    expect(notes[0]).toHaveTextContent(
      "1. YOUR PASSWORD IS HASHED ON YOUR DEVICE. PAWL NEVER RECEIVES IT.",
    );
    expect(notes[3]!.textContent).toBe("4. PRIVACY — SEE SHEET 2.");
    expect(notes[4]!.textContent).toBe("5. TERMS OF USE — SEE SHEET 3.");
    expect(notes[6]).toHaveTextContent("7. DO NOT SCALE DRAWING.");
    expect(part(root, "notes")).toHaveTextContent("NOTES");
  });

  it("takes the text of the notes from its caller", () => {
    const root = drawn({
      notes: [
        "1. ONE.",
        "2. TWO.",
        "3. THREE.",
        "4. FOUR.",
        "5. FIVE.",
        "6. SIX.",
        "7. SEVEN.",
      ],
    });
    const notes = [...root.querySelectorAll("[data-note]")];
    expect(notes.map((note) => note.textContent)).toEqual([
      "1. ONE.",
      "2. TWO.",
      "3. THREE.",
      "4. FOUR.",
      "5. FIVE.",
      "6. SIX.",
      "7. SEVEN.",
    ]);
    expect(root.querySelectorAll("[data-note] a")).toHaveLength(0);
  });

  it("links note 4 to sheet 2 and note 5 to sheet 3, by name and by address, and nothing else", () => {
    const notes = within(part(drawn(), "notes"));
    const privacy = notes.getByRole("link", { name: "See sheet 2: privacy" });
    const terms = notes.getByRole("link", {
      name: "See sheet 3: terms of use",
    });
    expect(privacy).toHaveAttribute("href", "/privacy");
    expect(terms).toHaveAttribute("href", "/terms");
    expect(privacy.textContent).toBe("SEE SHEET 2");
    expect(terms.textContent).toBe("SEE SHEET 3");
    expect(privacy.closest("[data-note]")).toHaveAttribute("data-note", "4");
    expect(terms.closest("[data-note]")).toHaveAttribute("data-note", "5");
    expect(privacy.previousSibling?.textContent).toBe("4. PRIVACY — ");
    expect(privacy.nextSibling?.textContent).toBe(".");
    expect(terms.previousSibling?.textContent).toBe("5. TERMS OF USE — ");
    expect(terms.nextSibling?.textContent).toBe(".");
    expect(notes.getAllByRole("link")).toHaveLength(2);
  });

  it("keeps notes 4 and 5 in the same tab", () => {
    const links = within(part(drawn(), "notes")).getAllByRole("link");
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).not.toHaveAttribute("target");
      expect(link).not.toHaveAttribute("rel");
    }
  });

  it("puts each link in the tab order and underlines it, so it reads as a link without a pointer", () => {
    const notes = within(part(drawn(), "notes"));
    for (const link of notes.getAllByRole("link")) {
      expect(link.getAttribute("tabindex")).toBeNull();
      expect(link.tabIndex).toBe(0);
      link.focus();
      expect(document.activeElement).toBe(link);
      expect(link.className).toContain("underline");
    }
  });

  it("changes the colour of the underline on hover and on focus, and moves nothing", () => {
    const notes = within(part(drawn(), "notes"));
    for (const link of notes.getAllByRole("link")) {
      const tokens = link.className.split(/\s+/u);
      expect(tokens).toContain("decoration-ink-muted");
      expect(tokens).toContain("hover:decoration-signal-base");
      expect(tokens).toContain("focus-visible:decoration-signal-base");
      expect(link.className).not.toMatch(
        /transition|animate|duration|ease|translate|scale|rotate/u,
      );
    }
    expect(PAGE_CSS).toContain("hover\\:decoration-signal-base");
    expect(PAGE_CSS).toContain("focus-visible\\:decoration-signal-base");
  });
});

describe("Revisions", () => {
  it("heads the table REV, DESCRIPTION and DATE and keeps six empty rows", () => {
    const root = drawn();
    const table = part(root, "revisions");
    expect(table).toHaveTextContent("REVISIONS · RECENT SIGN-INS");
    const heads = [...table.querySelectorAll("th")].map((th) => th.textContent);
    expect(heads).toEqual(["REV", "DESCRIPTION", "DATE"]);
    expect(table.querySelectorAll("tbody tr")).toHaveLength(6);
  });

  it("fills the rows it is given, truncating the description, and never draws a seventh", () => {
    const rows = Array.from({ length: 8 }, (_, index) => ({
      rev: String(index + 1),
      description: `Chrome on Windows · Jakarta ${index + 1}`,
      date: "07 DEC",
    }));
    const root = drawn({ revisions: rows });
    const table = part(root, "revisions");
    const body = [...table.querySelectorAll("tbody tr")];
    expect(body).toHaveLength(6);
    expect(body[0]!.textContent).toBe("1Chrome on Windows · Jakarta 107 DEC");
    expect(body[5]!.querySelectorAll("td")[0]).toHaveTextContent("6");
    for (const row of body) {
      for (const cell of row.querySelectorAll("td")) {
        expect(cell.className).toContain("truncate");
      }
    }
  });
});

describe("the children layer and Detail", () => {
  it("lays the children over the sheet in a layer of the same size", () => {
    const root = drawn({}, <p>panel</p>);
    const layer = root.querySelector<HTMLElement>("[data-layer]")!;
    expect(layer.style.width).toBe("2800px");
    expect(layer.style.height).toBe("2000px");
    expect(layer).toHaveTextContent("panel");
    const svg = root.querySelector("svg")!;
    expect(
      svg.compareDocumentPosition(layer) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("puts each detail's children at that detail's rectangle", () => {
    const root = drawn(
      {},
      <>
        <Detail at="A">a</Detail>
        <Detail at="B">b</Detail>
        <Detail at="C">c</Detail>
        <Detail at="N">n</Detail>
        <Detail at="OFF">o</Detail>
      </>,
    );
    const rect = (at: string) => {
      const node = root.querySelector<HTMLElement>(`[data-detail="${at}"]`)!;
      return {
        x: node.style.getPropertyValue("--dx"),
        y: node.style.getPropertyValue("--dy"),
        w: node.style.getPropertyValue("--dw"),
        h: node.style.getPropertyValue("--dh"),
      };
    };
    expect(rect("A")).toEqual({
      x: "1300px",
      y: "120px",
      w: "960px",
      h: "700px",
    });
    expect(rect("B")).toEqual({
      x: "1300px",
      y: "900px",
      w: "960px",
      h: "640px",
    });
    expect(rect("C")).toEqual({
      x: "100px",
      y: "1360px",
      w: "1140px",
      h: "580px",
    });
    expect(rect("N")).toEqual({
      x: "2393.75px",
      y: "830px",
      w: "350px",
      h: "135.625px",
    });
    expect(rect("OFF").x).toBe("2500px");
    expect(rect("OFF").y).toBe("1300px");
  });
});

describe("static markup", () => {
  it("renders without a DOM, for the prerender and the Worker's pages", () => {
    const html = renderToStaticMarkup(
      <World {...props()}>
        <Detail at="A">hello</Detail>
      </World>,
    );
    expect(html).toContain('viewBox="0 0 2800 2000"');
    expect(html).toContain("<foreignObject");
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/terms"');
    expect(html).not.toContain("/notes/");
    expect(html).not.toMatch(/<(header|footer)[\s>]/);
  });
});

describe("the phone's window and card", () => {
  function whole(over: Partial<WorldProps> = {}, children?: ReactNode) {
    return render(<World {...props(over)}>{children}</World>).container;
  }

  it("keeps the sheet, the curtain and the details side by side in the world, in that paint order", () => {
    const root = whole({ details: <Detail at="A">a</Detail> }, <p>over</p>);
    const world = root.querySelector("[data-world]")!;
    expect([...world.children].map((el) => el.getAttributeNames()[0])).toEqual([
      "data-sheet",
      "data-curtain",
      "data-details",
    ]);
  });

  it("holds the svg and the children's layer in the sheet and no detail", () => {
    const root = whole({ details: <Detail at="A">a</Detail> }, <p>over</p>);
    const sheet = root.querySelector("[data-sheet]")!;
    expect(sheet.querySelector("svg")).not.toBeNull();
    expect(sheet.querySelector("[data-layer]")).toHaveTextContent("over");
    expect(sheet.querySelector("[data-detail]")).toBeNull();
    expect(
      root.querySelector("[data-details] [data-detail='A']"),
    ).toHaveTextContent("a");
  });

  it("is invisible to the desktop's layout and a 2800 by 2000 box on the phone", () => {
    const root = whole();
    const sheet = root.querySelector("[data-sheet]")!;
    expect(sheet.className).toContain("contents");
    expect(sheet.className).toContain("max-[700px]:absolute");
    expect(sheet.className).toContain("max-[700px]:h-[2000px]");
    expect(sheet.className).toContain("max-[700px]:w-[2800px]");
    const world = root.querySelector("[data-world]")!;
    expect(world.className).toContain("max-[700px]:h-dvh");
    expect(world.className).toContain("max-[700px]:w-full");
    const details = root.querySelector("[data-details]")!;
    expect(details.className).toContain("max-[700px]:contents");
    expect(details.className).toContain("pointer-events-none");
  });

  it("hides the curtain from the desktop and from assistive technology", () => {
    const curtain = whole().querySelector("[data-curtain]")!;
    expect(curtain).toHaveAttribute("aria-hidden", "true");
    expect(curtain.className).toContain("hidden");
    expect(curtain.className).toContain("max-[700px]:block");
  });

  it("makes each detail a card at the stylesheet's --card-y, with its label first", () => {
    const root = whole({
      details: (
        <>
          <Detail at="A">a</Detail>
          <Detail at="B">b</Detail>
          <Detail at="C">c</Detail>
          <Detail at="N">n</Detail>
          <Detail at="OFF">o</Detail>
          <Detail at="TABLE">t</Detail>
        </>
      ),
    });
    const label = (at: string) => {
      const card = root.querySelector(`[data-detail="${at}"]`)!;
      expect(card.firstElementChild).toHaveAttribute("data-part", "card-label");
      expect(card.className).toContain("max-[700px]:fixed");
      expect(card.className).toContain("max-[700px]:top-(--card-y)");
      expect(card.className).toContain("max-[700px]:inset-x-[12px]");
      return card.firstElementChild!.textContent;
    };
    expect(label("A")).toBe("DETAIL A · SIGN-IN");
    expect(label("B")).toBe("DETAIL B · YOUR KEY");
    expect(label("C")).toBe("SECTION C–C · WHAT CROSSES OVER");
    expect(label("N")).toBe("NOTES · FROM THE DRAWING");
    expect(label("OFF")).toBe("SHEET 4 OF 3 · NOT ON THIS DRAWING");
    expect(label("TABLE")).toBe("DETAIL B · REVISIONS");
  });

  it("takes the label it is given, and shows it on the phone only", () => {
    const root = whole({
      details: (
        <Detail at="A" label={["DETAIL A", "SCALE 4 : 1"]}>
          a
        </Detail>
      ),
    });
    const label = root.querySelector('[data-part="card-label"]')!;
    expect(label.textContent).toBe("DETAIL A · SCALE 4 : 1");
    expect(label).toHaveAttribute("aria-hidden", "true");
    expect(label.className).toContain("hidden");
    expect(label.className).toContain("max-[700px]:flex");
  });

  it("turns its four variables into top, left, width and height with classes the compiled stylesheet defines", () => {
    const root = whole({
      details: (
        <>
          <Detail at="A">a</Detail>
          <Detail at="N" grow>
            n
          </Detail>
        </>
      ),
    });
    const mapped: [string, string, string][] = [
      ["--dy", "top-(--dy)", ".top-\\(--dy\\){top:var(--dy)}"],
      ["--dx", "left-(--dx)", ".left-\\(--dx\\){left:var(--dx)}"],
      ["--dw", "w-(--dw)", ".w-\\(--dw\\){width:var(--dw)}"],
      ["--dh", "h-(--dh)", ".h-\\(--dh\\){height:var(--dh)}"],
    ];
    const classes = (at: string) =>
      root.querySelector(`[data-detail="${at}"]`)!.className.split(" ");
    for (const [, name, rule] of mapped) {
      expect(classes("A"), name).toContain(name);
      expect(PAGE_CSS, name).toContain(rule);
    }
    expect(classes("N")).toContain("h-auto");
    expect(classes("N")).not.toContain("h-(--dh)");
    expect(PAGE_CSS).toContain(".h-auto{height:auto}");
  });

  it("puts the revision table's own detail under the table at 2400, 410", () => {
    const root = whole({ details: <Detail at="TABLE">t</Detail> });
    const card = root.querySelector<HTMLElement>('[data-detail="TABLE"]')!;
    expect(card.style.getPropertyValue("--dx")).toBe("2400px");
    expect(card.style.getPropertyValue("--dy")).toBe("410px");
    expect(card.style.getPropertyValue("--dw")).toBe("340px");
  });

  it("renders the same without a DOM", () => {
    const html = renderToStaticMarkup(
      <World {...props()} details={<Detail at="A">hello</Detail>} />,
    );
    expect(html).toContain("data-sheet");
    expect(html).toContain('data-curtain=""');
    expect(html.indexOf("data-sheet")).toBeLessThan(
      html.indexOf("data-detail"),
    );
  });
});

describe("the world's box", () => {
  it("is 2800 by 2000 on a desktop and the phone's width and height on a phone, by class alone", () => {
    const world = render(
      <World {...props()} />,
    ).container.querySelector<HTMLElement>("[data-world]")!;
    expect(world.style.width).toBe("");
    expect(world.style.height).toBe("");
    expect(world.className).toContain("h-[2000px]");
    expect(world.className).toContain("w-[2800px]");
    expect(world.className).toContain("max-[700px]:h-dvh");
    expect(world.className).toContain("max-[700px]:w-full");
  });

  it("keeps a finger from panning the page over the sheet on a phone", () => {
    const svg = render(<World {...props()} />).container.querySelector("svg")!;
    expect(svg.getAttribute("class")).toContain("max-[700px]:touch-none");
  });
});
