import { EDGE_VIEW } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";

import { bar, begin, calm, flip, type MotionParts } from "./parts";

const RETRACTED = `translateX(${-EDGE_VIEW.pin.rod.travel}px)`;

function pinOf(parts: MotionParts): Element {
  if (!parts.pin) throw new Error("the safety catch has no pin to move");
  return parts.pin;
}

function rodOf(parts: MotionParts): Element {
  if (!parts.rod) throw new Error("the safety catch has no rod to slide");
  return parts.rod;
}

export function catchIn(parts: MotionParts, wait = 0): Animation[] {
  begin(parts, ["hub"]);
  const bars = BAR.pin;
  const enter = [wait + bars.in[0], bars.in[1]] as const;
  return [
    bar(pinOf(parts), [{ opacity: 0 }, { opacity: 1 }], enter, "click", {
      id: "pin",
    }),
    bar(
      rodOf(parts),
      [
        { opacity: 0, transform: RETRACTED },
        { opacity: 1, transform: "translateX(0px)" },
      ],
      enter,
      "click",
      { id: "rod" },
    ),
    ...flip(parts.hub, bars.hub),
  ];
}

export function catchOut(parts: MotionParts): Animation[] {
  begin();
  calm(pinOf(parts));
  calm(rodOf(parts));
  return [
    bar(pinOf(parts), [{ opacity: 0 }], BAR.pin.out, "in", { id: "pin" }),
    bar(
      rodOf(parts),
      [{ opacity: 0, transform: RETRACTED }],
      BAR.pin.out,
      "in",
      { id: "rod" },
    ),
  ];
}
