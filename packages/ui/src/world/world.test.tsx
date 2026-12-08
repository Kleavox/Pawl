import { fireEvent, render, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { PAGE_CSS } from "../page-css";
import { Detail } from "./Detail";
import {
  DETAIL,
  HATCH,
  hatchPath,
  NOTES,
  PAWL_BOX,
  PAWL_PIVOT,
  PAWL_TIP,
  REVISIONS,
  TITLE_BLOCK,
  WHEEL,
  WORLD,
} from "./geometry";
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

function numbers(d: string): number[] {
  return (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
}

describe("the geometry of §3.3, in component space", () => {
  it("holds the sheet, the wheel, the pawl, the details, the table and the title block", () => {
    expect(WORLD).toEqual({ w: 2800, h: 2000 });
    expect(WHEEL).toEqual({
      cx: 760,
      cy: 900,
      tip: 360,
      root: 318,
      teeth: 24,
      ring: [339, 270],
      hub: 100,
      bore: 44,
      holes: { r: 50, at: 205, every: 60 },
    });
    expect(PAWL_BOX).toEqual({ x: 750, y: 472, w: 260, h: 150 });
    expect(PAWL_PIVOT).toEqual({ x: 974, y: 514 });
    expect(PAWL_TIP).toEqual({ x: 760, y: 582 });
    expect(DETAIL.A).toEqual({ x: 1300, y: 120, w: 960, h: 700 });
    expect(DETAIL.B).toEqual({ x: 1300, y: 900, w: 960, h: 640 });
    expect(DETAIL.C).toEqual({ x: 100, y: 1360, w: 1140, h: 580 });
    expect(REVISIONS).toEqual({ x: 2400, y: 120, w: 340, h: 300 });
    expect(TITLE_BLOCK).toEqual({ x: 2300, y: 1742.8, w: 440, h: 197.3 });
    expect(NOTES.x).toBe(2400);
    expect(NOTES.items.map((note) => note.y)).toEqual([
      512, 554, 596, 638, 680, 708, 750,
    ]);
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
    const values = numbers(path.getAttribute("d")!);
    expect(values).toHaveLength(96);
    const radii: number[] = [];
    const angles: number[] = [];
    for (let at = 0; at < values.length; at += 2) {
      const dx = values[at]! - WHEEL.cx;
      const dy = values[at + 1]! - WHEEL.cy;
      radii.push(Math.hypot(dx, dy));
      angles.push(((Math.atan2(dx, -dy) * 180) / Math.PI + 360) % 360);
    }
    const roots = radii.filter((_, index) => index % 2 === 0);
    const tips = radii.filter((_, index) => index % 2 === 1);
    expect(roots).toHaveLength(24);
    expect(tips).toHaveLength(24);
    for (const radius of roots) expect(radius).toBeCloseTo(318, 1);
    for (const radius of tips) expect(radius).toBeCloseTo(360, 1);
    for (let tooth = 0; tooth < 24; tooth += 1) {
      expect(angles[tooth * 2]).toBeCloseTo(tooth * 15, 1);
      expect(angles[tooth * 2 + 1]).toBeCloseTo(tooth * 15 + 0.6, 1);
    }
    const [firstX, firstY] = values;
    expect(firstX).toBeCloseTo(PAWL_TIP.x, 2);
    expect(firstY).toBeCloseTo(PAWL_TIP.y, 2);
  });

  it("holds one tooth apart at the pawl tip, unseen, for the grinding cut to drop", () => {
    const root = drawn();
    const chip = part(root, "chip");
    const gap = part(root, "gap");
    const wheel = part(root, "wheel").querySelector("path")!;
    expect(numbers(chip.getAttribute("points")!)).toEqual(
      numbers(wheel.getAttribute("d")!).slice(0, 6),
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

  it("lets a clockwise turn bring the sloped flank to the pawl tip and an anticlockwise turn the radial wall", () => {
    const root = drawn();
    const path = part(root, "wheel").querySelector("path")!;
    const values = numbers(path.getAttribute("d")!);
    const around = (vertex: number): { angle: number; radius: number } => {
      const dx = values[vertex * 2]! - WHEEL.cx;
      const dy = values[vertex * 2 + 1]! - WHEEL.cy;
      const angle = (Math.atan2(dx, -dy) * 180) / Math.PI;
      return { angle, radius: Math.hypot(dx, dy) };
    };
    const rootAtTop = around(0);
    expect(rootAtTop.angle).toBeCloseTo(0, 3);
    expect(rootAtTop.radius).toBeCloseTo(318, 1);
    const clockwiseSide = around(1);
    expect(clockwiseSide.radius).toBeCloseTo(360, 1);
    expect(clockwiseSide.angle).toBeGreaterThan(0);
    expect(clockwiseSide.angle).toBeLessThan(1);
    const anticlockwiseSide = around(47);
    expect(anticlockwiseSide.radius).toBeCloseTo(360, 1);
    expect(anticlockwiseSide.angle).toBeCloseTo(-14.4, 1);
  });

  it("draws the wheel's rings, six holes and the orange index", () => {
    const root = drawn();
    const wheel = part(root, "wheel");
    const circles = [...wheel.querySelectorAll("circle")];
    const radii = circles.map((circle) => Number(circle.getAttribute("r")));
    expect(radii.filter((r) => r === 339)).toHaveLength(1);
    expect(radii.filter((r) => r === 270)).toHaveLength(1);
    expect(radii.filter((r) => r === 50)).toHaveLength(6);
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

  it("turns the wheel about the hub, and the pawl about its pivot", () => {
    const root = drawn();
    const wheelStyle = part(root, "wheel").getAttribute("style")!;
    expect(wheelStyle).toContain("transform-box: view-box");
    expect(wheelStyle).toContain("transform-origin: 760px 900px");
    const style = part(root, "pawl").getAttribute("style")!;
    expect(style).toContain("transform-box: view-box");
    expect(style).toContain("transform-origin: 974px 514px");
    expect(part(root, "pawl").style.transformOrigin).toBe("974px 514px");
  });

  it("paints the angles it is given as a static rotate, and none as rotate(0deg)", () => {
    const at = drawn({ wheelAngle: 30, pawlLift: 4 });
    expect(part(at, "wheel").getAttribute("style")).toContain("rotate(30deg)");
    expect(part(at, "pawl").getAttribute("style")).toContain("rotate(4deg)");
    const rest = drawn();
    expect(part(rest, "wheel").getAttribute("style")).toContain("rotate(0deg)");
    expect(part(rest, "pawl").getAttribute("style")).toContain("rotate(0deg)");
  });

  it("draws the pawl's pivot at (974, 514), orange body, tip on the wheel's root", () => {
    const root = drawn();
    const pawl = part(root, "pawl");
    const pivot = pawl.querySelector("[data-pivot]")!;
    expect(pivot).toHaveAttribute("cx", "974");
    expect(pivot).toHaveAttribute("cy", "514");
    const body = pawl.querySelector("polygon")!;
    expect(body.getAttribute("class")).toContain("fill-signal-base");
    const points = numbers(body.getAttribute("points")!);
    expect(points.slice(0, 2)).toEqual([PAWL_TIP.x, PAWL_TIP.y]);
  });

  it("turns the anchor with the rest of the pawl about its pivot", () => {
    const root = drawn();
    const anchor = root.querySelector("[data-anchor]")!;
    expect(part(root, "pawl").contains(anchor)).toBe(true);
    expect(anchor.parentElement).toBe(part(root, "pawl"));
    expect(root.querySelectorAll("[data-anchor]")).toHaveLength(1);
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

describe("Pawl's spring", () => {
  it("is a part of its own that sags from its anchor", () => {
    const spring = part(drawn(), "spring");
    expect(spring.closest('[data-part="pawl"]')).not.toBeNull();
    expect(spring.style.transformBox).toBe("fill-box");
    expect(spring.style.transformOrigin).toBe("50% 0");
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
    expect(value("client")).toBe("WIKI");
    expect(value("holder")).toBe("ada");
    expect(value("session")).toBe("ENGAGED · 7 DAYS");
    expect(value("scale")).toBe("1 : 1");
    expect(value("proj")).toBe("⊕◁");
    expect(value("privacy")).toBe("NOTE 4");
    expect(value("terms")).toBe("NOTE 5");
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
      name: "PROJ ⊕◁, first-angle projection",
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
        name: "PROJ ◁⊕, third-angle projection",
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

  it("links PRIVACY and TERMS to their notes", () => {
    const root = drawn();
    const block = within(part(root, "title-block"));
    expect(block.getByRole("link", { name: /privacy/i })).toHaveAttribute(
      "href",
      "/notes/privacy",
    );
    expect(block.getByRole("link", { name: /terms/i })).toHaveAttribute(
      "href",
      "/notes/terms",
    );
    expect(block.getAllByRole("link")).toHaveLength(2);
  });

  it("truncates every cell with an ellipsis instead of widening it", () => {
    const root = drawn({
      titleBlock: { ...TITLE, holder: "a-very-long-holder-name@example.org" },
    });
    const block = part(root, "title-block");
    const cells = block.querySelectorAll("[data-cell]");
    expect(cells).toHaveLength(10);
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
    expect(html).toContain('href="/notes/privacy"');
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
    expect(label("OFF")).toBe("SHEET 2 OF 1 · NOT ON THIS DRAWING");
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
