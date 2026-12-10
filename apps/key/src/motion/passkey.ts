import { BAR } from "@pawl/ui/motion";

import { bar, begin, rotor, type MotionParts } from "./parts";

const NOD = 2;
const CREEP = 5;

export function passkeyWait(parts: MotionParts): Animation[] {
  begin(parts, []);
  const bars = BAR.wait;
  const wheel = rotor(parts.wheel);
  return [
    wheel.by(CREEP, bars.creep, "out", "wheel"),
    ...Array.from({ length: bars.taps }, (_, at) =>
      bar(
        parts.pawl,
        [
          { transform: "rotate(0deg)" },
          { transform: `rotate(${NOD}deg)` },
          { transform: "rotate(0deg)" },
        ],
        [bars.lift[1] + bars.gap * at, bars.tap],
        "linear",
        { id: "tap", composite: "add", keep: false },
      ),
    ),
  ];
}

export function passkeyCancel(parts: MotionParts): Animation[] {
  begin(parts, []);
  const bars = BAR.cancel;
  return [rotor(parts.wheel).by(-CREEP, bars.wheel, "out", "wheel")];
}
