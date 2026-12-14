import { moveTo, RELEASE_LIFT } from "@pawl/ui";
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

const FREE = -90;

export function release(parts: MotionParts): Animation[] {
  begin(parts, ["hub"]);
  const bars = BAR.release;
  const { world } = parts;
  const strike = world.querySelector(
    '[data-cell="holder"] [data-part="strike"]',
  );
  const wheel = rotor(parts.wheel);
  const animations = [
    rotor(parts.pawl).by(RELEASE_LIFT, bars.pawl, "out", "pawl"),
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
