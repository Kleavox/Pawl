import { BAR, DUR } from "@pawl/ui/motion";

import {
  begin,
  flip,
  panels,
  rotor,
  sound,
  CLEAR,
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
  const back = turn < 0;
  const lead = back ? BAR.tooth.wheel[0] : 0;
  const animations: Animation[] = back
    ? [pawl.by(CLEAR, BAR.tooth.lift, "out", "pawl-lift")]
    : [];
  for (let step = 0; step < teeth; step += 1) {
    const at = lead + DUR.tooth * step;
    animations.push(
      wheel.by(
        turn,
        [at, DUR.tooth],
        "click",
        "wheel",
        back ? undefined : "click",
      ),
    );
  }
  if (back) {
    const end = lead + DUR.tooth * teeth;
    animations.push(pawl.by(-CLEAR, [end, DUR.tick], "linear", "pawl-drop"));
    sound(parts.pawl, "tick", end + DUR.tick);
  }
  return [
    ...animations,
    ...flip(parts.hub, bars.hub),
    ...panels(parts, to > from ? 1 : -1, bars.out, bars.in),
  ];
}
