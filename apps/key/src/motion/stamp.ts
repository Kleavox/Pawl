import { BAR, DUR } from "@pawl/ui/motion";

import { bar, begin, calm, sound } from "./parts";

export function stampIn(
  stamp: Element,
  start = 0,
  duration: number = DUR.stamp,
): Animation[] {
  begin();
  calm(stamp);
  const landed = bar(
    stamp,
    [
      { opacity: 0, transform: "scale(1.35) rotate(-4deg)" },
      { transform: "scale(1) rotate(0deg)" },
    ],
    [start, duration],
    "click",
    { id: "stamp" },
  );
  sound(stamp, "thud", start + BAR.stamp.thud);
  return [landed];
}
