import { BAR } from "@pawl/ui/motion";

import { begin, flip, panels, rotor, type MotionParts } from "./parts";

const LOOSE = 10;

export function loose(parts: MotionParts): Animation[] {
  begin(parts, ["hub", "panelOut", "panelIn"]);
  return [
    rotor(parts.pawl).nod(-LOOSE, BAR.loose.pawl, "pawl"),
    ...flip(parts.hub, BAR.tooth.hub),
    ...panels(parts, 1, BAR.tooth.out, BAR.tooth.in),
  ];
}
