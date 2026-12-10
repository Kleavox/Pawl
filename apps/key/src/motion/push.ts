import { moveTo } from "@pawl/ui";
import { BAR, CELL_GAP, DUR } from "@pawl/ui/motion";

import {
  bar,
  begin,
  empty,
  flip,
  framingOf,
  grow,
  mark,
  panels,
  restAngle,
  rotor,
  some,
  sound,
  viewportOf,
  within,
  CLEAR,
  TOOTH,
  type MotionParts,
} from "./parts";

function advance(
  parts: MotionParts,
  delta: number,
  camera: () => Animation | null,
  rack: (parts: MotionParts) => Animation[],
): Animation[] {
  const bars = BAR.tooth;
  const wheel = rotor(parts.wheel);
  const pawl = rotor(parts.pawl);
  const back = delta < 0;
  const animations = [
    ...(back ? [pawl.by(CLEAR, bars.lift, "out", "pawl-lift")] : []),
    wheel.by(delta, bars.wheel, "click", "wheel", back ? undefined : "tick"),
    ...(back ? [pawl.by(-CLEAR, bars.drop, "linear", "pawl-drop")] : []),
    ...some(camera()),
    ...flip(parts.hub, bars.hub),
    ...panels(parts, delta < 0 ? -1 : 1, BAR.push.out, BAR.push.in),
    ...rack(parts),
  ];
  if (back) sound(parts.pawl, "tick", bars.tick);
  return animations;
}

export function pushIn(parts: MotionParts): Animation[] {
  begin(parts, ["hub", "panelOut", "panelIn"]);
  const bars = BAR.push;
  const root = within(parts);
  const cells = [...root.querySelectorAll('[data-part="cell"]')];
  const needle = root.querySelector('[data-part="needle"]');
  return [
    ...advance(
      parts,
      TOOTH,
      () =>
        moveTo(
          parts.world,
          framingOf(parts.world, "A"),
          "A2",
          viewportOf(parts.world),
        ),
      (shown) => grow(shown, "current", BAR.tooth.rack),
    ),
    ...cells.map((cell, at) =>
      bar(
        cell,
        [
          { transform: "translateY(10px)", opacity: 0 },
          { transform: "translateY(0)", opacity: 1 },
        ],
        [bars.cells + CELL_GAP * at, DUR.in],
        "out",
        { id: "cell" },
      ),
    ),
    ...mark(parts, bars.focus),
    ...(needle
      ? [
          bar(
            needle,
            [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }],
            bars.dial,
            "linear",
            { id: "dial" },
          ),
        ]
      : []),
  ];
}

export function redial(parts: MotionParts): Animation[] {
  begin();
  const needle = within(parts).querySelector('[data-part="needle"]');
  if (!needle) return [];
  return [
    bar(
      needle,
      [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }],
      [0, BAR.push.dial[1]],
      "linear",
      { id: "dial" },
    ),
  ];
}

export function pullBack(
  parts: MotionParts,
  { to }: { to?: number } = {},
): Animation[] {
  begin(parts, ["hub", "panelOut", "panelIn"]);
  return [
    ...advance(
      parts,
      to === undefined ? -TOOTH : to - restAngle(parts.wheel),
      () =>
        moveTo(
          parts.world,
          framingOf(parts.world, "A2"),
          "A",
          viewportOf(parts.world),
        ),
      (shown) => empty(shown, BAR.tooth.rack),
    ),
    ...mark(parts, BAR.push.back),
  ];
}

export function consent(parts: MotionParts): Animation[] {
  begin();
  const bars = BAR.consent;
  const { world } = parts;
  const camera = moveTo(world, framingOf(world), "C", viewportOf(world));
  const cut = world.querySelector('[data-part="cut-plane"]');
  const line = cut?.querySelector("[data-dash]") as
    SVGElement | null | undefined;
  const arrows = cut ? [...cut.querySelectorAll("path, text")] : [];
  const hatches = [...world.querySelectorAll('[data-part="hatch"]')];
  if (line) {
    line.style.transformBox = "fill-box";
    line.style.transformOrigin = "0 50%";
  }
  return [
    ...some(camera),
    ...(line
      ? [
          bar(
            line,
            [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
            bars.cut,
            "out",
            { id: "cut-line" },
          ),
        ]
      : []),
    ...hatches.map((hatch) =>
      bar(hatch, [{ opacity: 0 }, { opacity: 1 }], bars.hatch, "linear", {
        id: "hatch",
      }),
    ),
    ...arrows.map((arrow) =>
      bar(
        arrow,
        [{ transform: "translateY(-10px)" }, { transform: "translateY(0)" }],
        bars.arrows,
        "linear",
        { id: "arrow" },
      ),
    ),
  ];
}
