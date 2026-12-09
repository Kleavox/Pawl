import { BAR } from "@pawl/ui/motion";

import { bar, begin, type MotionParts } from "./parts";

export function cutTooth(tooth: Element): Animation[] {
  begin();
  return [
    bar(
      tooth,
      [{ transform: "scale(.6)" }, { transform: "scale(1)" }],
      BAR.key.fill,
      "click",
      { id: "tooth" },
    ),
  ];
}

export function emptyTooth(tooth: Element): Animation[] {
  begin();
  return [
    bar(tooth, [{ opacity: 0 }, { opacity: 1 }], BAR.key.empty, "linear", {
      id: "tooth",
    }),
  ];
}

export function rackIn(parts: MotionParts): Animation[] {
  begin();
  if (!parts.rack) return [];
  return [
    bar(
      parts.rack,
      [{ opacity: 0 }, { opacity: 1 }],
      BAR.reseat.rack,
      "linear",
      { id: "rack" },
    ),
  ];
}
