import { BAR } from "@pawl/ui/motion";

import { begin, rotor, RIDE, type MotionParts } from "./parts";

const NOD = 2;
const CREEP = 5;

export function passkeyWait(parts: MotionParts): Animation[] {
  begin(parts, []);
  const bars = BAR.wait;
  const pawl = rotor(parts.pawl);
  const wheel = rotor(parts.wheel);
  return [
    pawl.by(RIDE, bars.lift, "out", "pawl-lift"),
    wheel.by(CREEP, bars.creep, "out", "wheel"),
    ...Array.from({ length: bars.taps }, (_, at) =>
      pawl.nod(NOD, [bars.lift[1] + bars.gap * at, bars.tap], "tap"),
    ),
  ];
}

export function passkeyCancel(parts: MotionParts): Animation[] {
  begin(parts, []);
  const bars = BAR.cancel;
  const pawl = rotor(parts.pawl);
  const wheel = rotor(parts.wheel);
  return [
    pawl.by(-pawl.rest, bars.pawl, "in", "pawl"),
    wheel.by(-CREEP, bars.wheel, "out", "wheel"),
  ];
}
