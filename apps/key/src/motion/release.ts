import { moveTo } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";

import {
  bar,
  begin,
  flip,
  framingOf,
  some,
  viewportOf,
  type MotionParts,
} from "./parts";
import { lower } from "./latch";

export function release(parts: MotionParts): Animation[] {
  begin(parts, ["hub"]);
  const bars = BAR.release;
  const { world } = parts;
  const strike = world.querySelector(
    '[data-cell="holder"] [data-part="strike"]',
  );
  return [
    ...lower(parts),
    ...some(
      moveTo(world, framingOf(world), "WHOLE", viewportOf(world), bars.camera),
    ),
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
}
