import { BAR } from "@pawl/ui/motion";

import { begin, flip, panels, rotor, type MotionParts } from "./parts";

const LOOSE = 10;

export function loose(parts: MotionParts, wait = 0): Animation[] {
  begin(parts, ["hub", "panelOut", "panelIn"]);
  const [start, dur] = BAR.loose.pawl;
  return [
    rotor(parts.pawl).nod(-LOOSE, [start + wait, dur], "pawl"),
    ...flip(parts.hub, BAR.tooth.hub),
    ...panels(parts, 1, BAR.tooth.out, BAR.tooth.in),
  ];
}
