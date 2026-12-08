import { moveTo } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";

import {
  bar,
  begin,
  calm,
  framingOf,
  rotor,
  some,
  viewportOf,
  type MotionParts,
} from "./parts";

const FALL = 8;
const DROP = 20;

export function grind(parts: MotionParts): Animation[] {
  begin(parts);
  const bars = BAR.grind;
  const { world } = parts;
  const chip = world.querySelector('[data-part="chip"]');
  const gap = world.querySelector('[data-part="gap"]');
  return [
    ...(chip
      ? [
          bar(
            chip,
            [
              { opacity: 1, transform: "translateY(0px)" },
              { opacity: 0, transform: `translateY(${DROP}px)` },
            ],
            bars.tooth,
            "in",
            { id: "tooth" },
          ),
        ]
      : []),
    ...(gap
      ? [
          bar(gap, [{ opacity: 0 }, { opacity: 1 }], bars.tooth, "linear", {
            id: "gap",
          }),
        ]
      : []),
    rotor(parts.pawl).by(-FALL, bars.pawl, "in", "pawl"),
    ...some(
      moveTo(world, framingOf(world), "WHOLE", viewportOf(world), bars.camera),
    ),
  ];
}

export function mend(parts: MotionParts): void {
  for (const name of ["chip", "gap"]) {
    const piece = parts.world.querySelector<SVGElement>(
      `[data-part="${name}"]`,
    );
    if (!piece) continue;
    calm(piece);
    piece.style.removeProperty("opacity");
    piece.style.removeProperty("transform");
  }
}
