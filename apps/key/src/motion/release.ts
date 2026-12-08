import { moveTo } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";

import {
  bar,
  begin,
  flip,
  framingOf,
  rotor,
  some,
  sound,
  viewportOf,
  type MotionParts,
} from "./parts";

const UP = 24;
const FREE = -90;

export function release(parts: MotionParts): Animation[] {
  begin(parts, ["hub"]);
  const bars = BAR.release;
  const { world } = parts;
  const spring = parts.pawl.querySelector("polyline") as SVGElement | null;
  const strike = world.querySelector(
    '[data-cell="holder"] [data-part="strike"]',
  );
  if (spring) {
    spring.style.transformBox = "fill-box";
    spring.style.transformOrigin = "50% 0";
  }
  const wheel = rotor(parts.wheel);
  const animations = [
    rotor(parts.pawl).by(UP, bars.pawl, "out", "pawl"),
    ...(spring
      ? [
          bar(
            spring,
            [{ transform: "scaleY(1)" }, { transform: "scaleY(1.25)" }],
            bars.spring,
            "linear",
            { id: "spring" },
          ),
        ]
      : []),
    ...some(
      moveTo(world, framingOf(world), "WHOLE", viewportOf(world), bars.camera),
    ),
    wheel.by(FREE, bars.wheel, "free", "wheel"),
    ...flip(parts.hub, bars.hub),
    ...(strike
      ? [
          bar(
            strike,
            [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
            bars.strike,
            "linear",
            { id: "strike" },
          ),
        ]
      : []),
  ];
  sound(parts.wheel, "whirr", bars.whirr);
  return animations;
}
