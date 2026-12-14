import { engaged } from "@pawl/ui";
import { BAR, DUR } from "@pawl/ui/motion";

import {
  begin,
  flip,
  freely,
  panels,
  restAngle,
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
  const held = engaged(restAngle(parts.pawl));
  const pawl = held ? rotor(parts.pawl) : null;
  const back = turn < 0 ? pawl : null;
  const start = back ? BAR.tooth.wheel[0] : 0;
  const animations: Animation[] = back
    ? [back.by(CLEAR, BAR.tooth.lift, "out", "pawl-lift")]
    : [];
  const spin = (lead: number): void => {
    for (let step = 0; step < teeth; step += 1) {
      animations.push(
        wheel.by(
          turn,
          [lead + start + DUR.tooth * step, DUR.tooth],
          "click",
          "wheel",
          back ? undefined : "click",
        ),
      );
    }
  };
  if (held) spin(0);
  else freely(parts.wheel, spin);
  if (back) {
    const end = start + DUR.tooth * teeth;
    animations.push(back.by(-CLEAR, [end, DUR.tick], "linear", "pawl-drop"));
    sound(parts.pawl, "tick", end + DUR.tick);
  }
  return [
    ...animations,
    ...flip(parts.hub, bars.hub),
    ...panels(parts, to > from ? 1 : -1, bars.out, bars.in),
  ];
}
