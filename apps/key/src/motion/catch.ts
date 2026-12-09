import { BAR } from "@pawl/ui/motion";

import { bar, begin, flip, type MotionParts } from "./parts";

function pinOf(parts: MotionParts): Element {
  if (!parts.pin) throw new Error("the safety catch has no pin to move");
  return parts.pin;
}

export function catchIn(parts: MotionParts): Animation[] {
  begin(parts, ["hub"]);
  const bars = BAR.pin;
  return [
    bar(
      pinOf(parts),
      [
        { opacity: 1, transform: "translateY(-16px) rotate(20deg)" },
        { opacity: 1, transform: "translateY(0) rotate(0deg)" },
      ],
      bars.in,
      "click",
      { id: "pin" },
    ),
    ...flip(parts.hub, bars.hub),
  ];
}

export function catchOut(parts: MotionParts): Animation[] {
  begin();
  return [
    bar(
      pinOf(parts),
      [{ transform: "translateY(-16px)", opacity: 0 }],
      BAR.pin.out,
      "in",
      { id: "pin" },
    ),
  ];
}
