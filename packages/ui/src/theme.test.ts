import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

import { BAR, DUR, EASE } from "./motion";
import { edgeHoles } from "./world/geometry";

const theme = readFileSync(resolve(process.cwd(), "src/theme.css"), "utf8");
const flat = theme.replace(/\s+/g, " ");

describe("the theme, Tailwind's one configuration file", () => {
  it("imports Tailwind's theme and utilities, without preflight, and clears the default scales", () => {
    expect(theme).toMatch(/^@layer theme, base, components, utilities;/);
    expect(theme).toContain('@import "tailwindcss/theme.css" layer(theme);');
    expect(theme).toContain(
      '@import "tailwindcss/utilities.css" layer(utilities);',
    );
    expect(theme).not.toContain("preflight");
    for (const scale of ["color", "font", "text", "breakpoint", "animate"]) {
      expect(flat).toContain(`--${scale}-*: initial;`);
    }
  });

  it("declares only the properties of the sheet, its camera, its turns and its entrances", () => {
    const names = new Set(
      [...theme.matchAll(/^\s*(--[a-z0-9-]+):/gm)].map((found) => found[1]!),
    );
    const allowed =
      /^--(?:color|font|ease|dur|turn|enter|world|phone)-[a-z0-9-]+$|^--(?:fit|card-(?:[xy]|pad|line)|win-[wh]|mid-[xy]|kb|pan)$/;
    expect([...names].filter((name) => !allowed.test(name))).toEqual([]);
    expect(theme).not.toMatch(/@property|@utility (?:keycap|camera-|room-)/);
  });

  it("paints the page on paper in ink, with one orange focus ring and no dark room behind it", () => {
    const base = /body \{([^}]*)\}/.exec(flat)![1]!;
    expect(base).toContain("background: var(--color-paper-sunk);");
    expect(base).toContain("color: var(--color-ink-strong);");
    expect(base).toContain("font-family: var(--font-sans);");
    expect(base).toContain("user-select: none;");
    expect(flat).toContain(
      ":focus-visible { outline: 2px solid var(--color-signal-base); outline-offset: 2px; }",
    );
    expect(flat).toContain(
      "input, textarea, select { -webkit-user-select: text; user-select: text; }",
    );
  });

  it("never hides a card while exploring: no rule moves or fades a card, and no rule names the exploring state", () => {
    expect(flat).not.toContain("data-exploring");
    for (const rule of flat.matchAll(/([^{}]*data-detail[^{}]*)\{([^}]*)\}/g)) {
      expect(rule[2], rule[1]).not.toMatch(
        /opacity|transform|visibility|transition/,
      );
    }
  });

  it("outlines every region of the sheet in a dashed rule at rest and in signal on hover and focus, shows the tag of the card's own region at rest and the others' on hover and focus, in screen pixels at any camera, with no transition", () => {
    const px = "calc(1 / (var(--world-s) * var(--fit)))";
    expect(flat).toContain(
      "[data-region] { cursor: pointer; background: transparent; outline: calc(1px / (var(--world-s) * var(--fit))) dashed var(--color-ink-muted); outline-offset: 0; }",
    );
    expect(flat).toContain(
      "[data-region]:is(:hover, :focus-visible) { outline: calc(2px / (var(--world-s) * var(--fit))) solid var(--color-signal-base); outline-offset: 0; background: color-mix(in srgb, var(--color-signal-base) 10%, transparent); }",
    );
    expect(flat).toContain(
      `[data-region] [data-tag] { opacity: 0; transform: scale(${px}); transform-origin: left bottom; }`,
    );
    expect(flat).toContain(
      "[data-region][data-own] [data-tag] { transform-origin: left top; }",
    );
    expect(flat).toContain(
      "[data-region][data-own] [data-tag], [data-region]:is(:hover, :focus-visible) [data-tag] { opacity: 1; }",
    );
    for (const rule of flat.matchAll(/([^{}]*data-region[^{}]*)\{([^}]*)\}/g)) {
      expect(rule[2], rule[1]).not.toMatch(/transition|animation/);
    }
  });

  const RUN =
    'html[data-run] :is([data-part="wheel"], [data-follows="wheel"]) { animation: run calc(5 * var(--dur-lap)) linear infinite; }';
  const SWING =
    'html[data-run] [data-follows="wheel"][data-slide] { animation: swing calc(var(--dur-lap) / 2) var(--ease-swing) calc(var(--dur-lap) * (var(--phase) - 405) / 360) infinite alternate; }';

  it("runs nothing forever but the free wheel of a page whose pawl is up", () => {
    expect(flat).toContain(RUN);
    expect(flat).toContain(SWING);
    expect(flat.indexOf(SWING)).toBeGreaterThan(
      flat.indexOf(
        "html[data-page] [data-follows][data-slide] { animation: none; }",
      ),
    );
    expect(flat.replace(RUN, "").replace(SWING, "")).not.toMatch(/infinite/);
    expect(theme).toContain(`--dur-lap: ${BAR.run.turn / 1000}s;`);
    expect(flat).toContain(
      "@keyframes run { from { transform: rotate(calc(var(--ratio, 1) * 45deg)); } to { transform: rotate(calc(var(--ratio, 1) * -1755deg)); } }",
    );
  });

  it("keeps View X's holes on the running wheel of those pages, within 0.05 unit", () => {
    const list = /--ease-swing: linear\(([^)]*)\)/.exec(flat)![1]!;
    const wave = list.split(",").map(Number);
    const lap = BAR.run.turn;
    let worst = 0;
    for (const { at, phase } of edgeHoles()) {
      const delay = (lap * (phase - 405)) / 360;
      for (let t = 0; t < lap; t += 25) {
        const gone = ((t - delay) / (lap / 2)) % 2;
        const p = gone > 1 ? 2 - gone : gone;
        const spot = p * (wave.length - 1);
        const low = Math.min(Math.floor(spot), wave.length - 2);
        const eased = wave[low]! + (wave[low + 1]! - wave[low]!) * (spot - low);
        const angle = 45 - (360 * t) / lap;
        const want = at * Math.sin(((angle + phase) * Math.PI) / 180);
        worst = Math.max(worst, Math.abs(at - 2 * at * eased - want));
      }
    }
    expect(worst).toBeLessThan(0.05);
  });

  it("moves what follows the pawl and the wheel with them on the Worker's pages, by their ratio", () => {
    expect(flat).not.toContain("stretch");
    const pawl = ':is([data-part="pawl"], [data-follows="pawl"])';
    const wheel = ':is([data-part="wheel"], [data-follows="wheel"])';
    expect(flat).toContain(
      `html[data-page="ask"] ${pawl} { animation: test-dip var(--dur-pawl) var(--ease-out); animation-composition: add; }`,
    );
    expect(flat).toContain(
      `html[data-page="released"] ${pawl} { animation: fall`,
    );
    expect(flat).toContain(
      `html[data-page="released"] ${wheel} { animation: seat`,
    );
    expect(flat).toContain(
      "@keyframes fall { from { transform: rotate(calc(var(--ratio, 1) * var(--turn-open))); } }",
    );
    expect(flat).toContain(
      "@keyframes seat { from { transform: rotate(calc(var(--ratio, 1) * (45deg + var(--turn-drop)))); } }",
    );
    expect(flat).toContain(
      "50% { transform: rotate(calc(var(--ratio, 1) * var(--turn-dip))); }",
    );
  });

  it("holds every follower that slides still at its pose on the Worker's pages, after every rule that would turn it", () => {
    const still =
      "html[data-page] [data-follows][data-slide] { animation: none; }";
    expect(flat).toContain(still);
    const at = flat.indexOf(still);
    for (const rule of [
      'html[data-page="ask"] :is([data-part="pawl"], [data-follows="pawl"])',
      'html[data-page="released"] :is([data-part="pawl"], [data-follows="pawl"])',
      'html[data-page="released"] :is([data-part="wheel"], [data-follows="wheel"])',
    ]) {
      expect(flat.indexOf(rule), rule).toBeGreaterThan(-1);
      expect(flat.indexOf(rule), rule).toBeLessThan(at);
    }
    expect(flat).not.toMatch(/test-rise|@keyframes rise/);
  });
});

describe("motion the compositor can run alone", () => {
  it("moves every keyframe by transform and opacity only, so no frame repaints", () => {
    const heavy: string[] = [];
    for (const match of theme.matchAll(/@keyframes ([\w-]+)\s*\{/g)) {
      let depth = 0;
      let end = match.index;
      for (let at = match.index; at < theme.length; at += 1) {
        if (theme[at] === "{") depth += 1;
        if (theme[at] === "}") {
          depth -= 1;
          if (depth === 0) {
            end = at;
            break;
          }
        }
      }
      const body = theme.slice(match.index + match[0].length, end);
      for (const property of body.matchAll(/([a-z-]+)\s*:/g)) {
        if (!["transform", "opacity"].includes(property[1]!)) {
          heavy.push(`${match[1]}: ${property[1]}`);
        }
      }
    }
    expect([...new Set(heavy)]).toEqual([]);
  });
});

const kebab = (name: string): string =>
  name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const curve = (value: string): string =>
  value.replace(/\s+/g, "").replace(/(?<!\d)0\./g, ".");

describe("the Ratchet tokens", () => {
  it("tilts the camera 0.6 degrees on 1 April, with the individual rotate property", () => {
    expect(flat).toMatch(
      /\[data-camera\]\[data-april\] \{ rotate: -0\.6deg; \}/,
    );
  });

  it("mirrors every easing of motion.ts as a custom property", () => {
    for (const [name, value] of Object.entries(EASE)) {
      const declared = new RegExp(`--ease-${name}: ([^;]+);`).exec(flat)?.[1];
      expect(declared, name).toBeDefined();
      expect(curve(declared!), name).toBe(curve(value));
    }
  });

  it("mirrors every duration of motion.ts as a custom property", () => {
    for (const [name, ms] of Object.entries(DUR)) {
      expect(flat, name).toContain(`--dur-${kebab(name)}: ${ms}ms;`);
    }
  });

  it("declares the fifteen colours of the sheet, each with its hex", () => {
    const palette = {
      "paper-base": "#efebe2",
      "paper-raised": "#f7f4ee",
      "paper-sunk": "#e3ddd1",
      "ink-strong": "#17150f",
      "ink-body": "#3b3731",
      "ink-muted": "#7a746a",
      "rule-strong": "#17150f",
      "rule-faint": "#c9c1b2",
      "rule-grid": "#ddd6c9",
      "signal-base": "#ff5a1f",
      "signal-soft": "#ffe1d3",
      "state-ok": "#2e6b47",
      "state-warn": "#b07a12",
      "state-danger": "#b3261e",
      "state-danger-soft": "#f4d9d5",
    };
    for (const [name, hex] of Object.entries(palette)) {
      expect(flat.toLowerCase(), name).toContain(`--color-${name}: ${hex};`);
    }
    expect(Object.keys(palette)).toHaveLength(15);
    expect([
      ...theme.matchAll(/--color-[a-z-]+:\s*#[0-9a-f]{6};/gi),
    ]).toHaveLength(15);
  });

  it("names the three families and the faces they fall back to", () => {
    expect(flat).toMatch(/--font-display: "Archivo Narrow",[^;]*sans-serif;/);
    expect(flat).toMatch(/--font-sans: "IBM Plex Sans",[^;]*sans-serif;/);
    expect(flat).toMatch(/--font-mono: "IBM Plex Mono",[^;]*monospace;/);
  });

  it("gives each type role its family, weight, size, line height and spacing", () => {
    const roles = {
      "display-xl": ["display", 700, 72, 0.92, -0.01],
      "display-l": ["display", 700, 44, 1, -0.005],
      "heading-m": ["display", 600, 26, 1.1, 0],
      numeral: ["display", 600, 40, 1, 0],
      "body-m": ["sans", 400, 16, 1.5, 0],
      "body-strong": ["sans", 600, 16, 1.4, 0],
      "body-s": ["sans", 400, 14, 1.45, 0],
      data: ["mono", 400, 13, 1.4, 0],
      label: ["mono", 500, 11, 1.3, 0.08],
      button: ["sans", 600, 15, 1.2, 0.01],
    } as const;
    for (const [
      name,
      [family, weight, size, leading, tracking],
    ] of Object.entries(roles)) {
      const start = theme.indexOf(`@utility type-${name} {`);
      expect(start, name).toBeGreaterThan(-1);
      const body = theme
        .slice(start, theme.indexOf("}", start))
        .replace(/\s+/g, " ");
      expect(body, name).toContain(
        `{ font-family: var(--font-${family}); font-weight: ${weight}; font-size: ${size}px; line-height: ${leading}; letter-spacing: ${tracking}em;`,
      );
    }
    expect(Object.keys(roles)).toHaveLength(10);
  });
});

describe("the self-hosted faces", () => {
  const require = createRequire(import.meta.url);
  const faces = [
    ["Archivo Narrow", "archivo-narrow", 600],
    ["Archivo Narrow", "archivo-narrow", 700],
    ["IBM Plex Sans", "ibm-plex-sans", 400],
    ["IBM Plex Sans", "ibm-plex-sans", 600],
    ["IBM Plex Mono", "ibm-plex-mono", 400],
    ["IBM Plex Mono", "ibm-plex-mono", 500],
  ] as const;

  it("points each face at a fixed path under /fonts, and nowhere else", () => {
    for (const [family, file, weight] of faces) {
      expect(flat, `${file}-${weight}`).toContain(
        `@font-face { font-family: "${family}"; font-style: normal; font-weight: ${weight}; font-display: swap; src: url("/fonts/${file}-${weight}.woff2") format("woff2"); }`,
      );
    }
    expect(theme.match(/@font-face/g)).toHaveLength(faces.length);
    const sources = [
      ...theme.matchAll(/@font-face[^}]*?src:\s*url\(([^)]*)\)/g),
    ];
    expect(sources).toHaveLength(faces.length);
    for (const [, url] of sources) {
      expect(url).toMatch(/^"\/fonts\/[a-z-]+-\d{3}\.woff2"$/);
    }
  });

  it("serves the Latin woff2 of the fontsource packages, byte for byte", () => {
    for (const [, file, weight] of faces) {
      const served = readFileSync(
        resolve(
          process.cwd(),
          `../../apps/key/public/fonts/${file}-${weight}.woff2`,
        ),
      );
      const installed = readFileSync(
        require.resolve(
          `@fontsource/${file}/files/${file}-latin-${weight}-normal.woff2`,
        ),
      );
      expect(served.equals(installed), `${file}-${weight}`).toBe(true);
    }
  });
});

describe("the Worker pages' entrance animations", () => {
  const block = theme.slice(theme.indexOf("@keyframes draw-across"));
  const declarations = [...block.matchAll(/animation:([^;]+);/g)].map((found) =>
    found[1]!.trim(),
  );
  const named = new Set(
    [...theme.matchAll(/@keyframes ([\w-]+)\s*\{/g)].map((found) => found[1]!),
  );

  it("lays a sheet on the table with its text readable from the first frame, and nudges the sheet beneath once", () => {
    expect(flat).toContain(
      'html[data-page="sheet"] [data-enter="sheet"] { animation: lay-down var(--dur-slip) var(--ease-out) backwards; }',
    );
    expect(flat).toContain(
      'html[data-page="sheet"] [data-enter="under"] { animation: nudge var(--dur-out) var(--ease-out) var(--enter-nudge) backwards; }',
    );
    const from = /@keyframes lay-down \{ from \{([^}]*)\}/.exec(flat)![1]!;
    const opacity = Number(/opacity: ([\d.]+);/.exec(from)![1]);
    expect(opacity).toBeGreaterThanOrEqual(0.7);
    expect(from).toMatch(/transform: translate\(-?\d+px, -?\d+px\);/);
  });

  it("hides a stamp only on the consent page", () => {
    expect(theme).toContain(
      `html[data-page="consent"] [data-stamp] {
    opacity: 0;`,
    );
    expect(theme).not.toMatch(/\n\s*\[data-stamp\] \{/);
  });

  it("declares at least one animation per page that plays", () => {
    for (const page of [
      "consent",
      "ask",
      "released",
      "bad",
      "lost",
      "fault",
      "sheet",
    ]) {
      expect(block, page).toContain(`html[data-page="${page}"]`);
    }
    expect(declarations.length).toBeGreaterThanOrEqual(15);
  });

  it("plays each once: no count, no repeat, no loop", () => {
    expect(block.match(/infinite/g)).toHaveLength(2);
    expect(block).not.toMatch(/animation-iteration-count/);
    for (const text of declarations) {
      if (/^(run|swing) /.test(text)) continue;
      const words = text.replaceAll(
        /var\([^)]*\)|calc\((?:[^()]|\([^)]*\))*\)/g,
        "x",
      );
      expect(words, text).not.toMatch(/(^|\s)\d+(\s|$)/);
    }
  });

  it("names only keyframes that exist, and takes every duration and easing from the tokens", () => {
    for (const text of declarations) {
      if (text === "none") continue;
      expect(named.has(text.split(/\s+/)[0]!), text).toBe(true);
      expect(text, text).not.toMatch(/\d+m?s\b|cubic-bezier/);
      expect(text, text).toMatch(/var\(--dur-/);
    }
  });

  it("mirrors the bars of the drawing in its delays and durations", () => {
    const token = (name: string): number => {
      const found = new RegExp(`${name}: (\\d+)ms;`).exec(theme);
      expect(found, name).not.toBeNull();
      return Number(found![1]);
    };
    expect(token("--enter-hatch")).toBe(BAR.consent.hatch[0]);
    expect(token("--dur-hatch")).toBe(BAR.consent.hatch[1]);
    expect(token("--enter-arrows")).toBe(BAR.consent.arrows[0]);
    expect(token("--enter-rows")).toBe(BAR.consent.rows[0]);
    expect(token("--enter-buttons")).toBe(BAR.consent.buttons[0]);
    expect(token("--enter-sent")).toBe(BAR.consent.sent[0]);
    expect(token("--dur-sent-apart")).toBe(BAR.consent.sentApart);
    expect(token("--enter-retract")).toBe(BAR.consent.retract[0]);
    expect(token("--dur-cloud")).toBe(BAR.fault.cloud[1]);
    expect(token("--enter-delta")).toBe(BAR.fault.delta[0]);
    expect(token("--dur-note")).toBe(BAR.fault.note[1]);
    expect(token("--dur-tear")).toBe(BAR.fault.tear[1]);
    expect(token("--dur-cut")).toBe(BAR.consent.cut[1]);
    expect(token("--dur-in")).toBe(BAR.consent.rows[1]);
    expect(token("--dur-stamp")).toBe(BAR.consent.stamp[1]);
    expect(token("--dur-pawl")).toBe(BAR.consent.retract[1]);
    expect(token("--dur-out")).toBe(BAR.consent.sent[1]);
    expect(token("--dur-tick")).toBe(BAR.rows.gap);
    expect(token("--dur-slip")).toBe(BAR.sheet.land[1]);
    expect(token("--enter-nudge")).toBe(BAR.sheet.nudge[0]);
    expect(token("--dur-out")).toBe(BAR.sheet.nudge[1]);
  });
});
