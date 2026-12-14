import { BAR } from "@pawl/ui/motion";

import { bar, begin, type MotionParts } from "./parts";

export function leave(parts: MotionParts): Animation[] {
  begin(parts, [parts.panelIn ? "panelIn" : "panelOut"]);
  const bars = BAR.leave;
  const panel = parts.panelIn ?? parts.panelOut;
  return panel
    ? [bar(panel, [{ opacity: 0.6 }], bars.dim, "linear", { id: "panel" })]
    : [];
}
