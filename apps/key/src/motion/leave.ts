import { BAR } from "@pawl/ui/motion";

import { bar, begin, rotor, setAngle, type MotionParts } from "./parts";

const AWAY = 20;

export function leave(parts: MotionParts): Animation[] {
  begin(parts, [parts.panelIn ? "panelIn" : "panelOut"]);
  const bars = BAR.leave;
  const panel = parts.panelIn ?? parts.panelOut;
  return [
    rotor(parts.pawl).by(AWAY, bars.pawl, "out", "pawl"),
    ...(panel
      ? [bar(panel, [{ opacity: 0.6 }], bars.dim, "linear", { id: "panel" })]
      : []),
  ];
}

export function raise(parts: MotionParts): void {
  setAngle(parts.pawl, AWAY);
}

export function lower(parts: MotionParts): Animation[] {
  begin();
  const pawl = rotor(parts.pawl);
  return [pawl.by(-pawl.rest, BAR.land.pawl, "in", "pawl")];
}
