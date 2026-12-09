import { BAR, DUR } from "@pawl/ui/motion";

import {
  begin,
  flip,
  panels,
  rotor,
  sound,
  RIDE,
  TOOTH,
  type MotionParts,
} from "./parts";

const MOST = 2;

export function tab(
  parts: MotionParts,
  { from, to }: { from: number; to: number },
): Animation[] {
  begin(parts, ["hub", "panelOut", "panelIn"]);
  const teeth = Math.min(Math.abs(to - from), MOST);
  if (teeth === 0) return [];
  const bars = BAR.tab;
  const turn = ((to - from) * TOOTH) / teeth;
  const wheel = rotor(parts.wheel);
  const pawl = rotor(parts.pawl);
  const animations: Animation[] = [];
  for (let step = 0; step < teeth; step += 1) {
    const at = DUR.tooth * step;
    animations.push(
      wheel.by(turn, [at, DUR.tooth], "click", "wheel"),
      pawl.kick(RIDE, [at + bars.pawl, DUR.tick], "linear", "pawl"),
    );
    sound(parts.pawl, "click", at + bars.pawl);
  }
  return [
    ...animations,
    ...flip(parts.hub, bars.hub),
    ...panels(parts, to > from ? 1 : -1, bars.out, bars.in),
  ];
}
