import { BAR } from "@pawl/ui/motion";

import { begin, panels, type MotionParts } from "./parts";

export function lock(parts: MotionParts): Animation[] {
  begin(parts, ["panelOut", "panelIn"]);
  return panels(parts, 1, BAR.tooth.out, BAR.tooth.in);
}
