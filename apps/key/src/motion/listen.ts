import { BAR } from "@pawl/ui/motion";

import { begin, rotor, type MotionParts } from "./parts";

const TAP = 3;

export function sign(parts: MotionParts): Animation[] {
  begin();
  return [rotor(parts.pawl).nod(-TAP, BAR.listen.tap, "sign")];
}
