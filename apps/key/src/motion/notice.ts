import { BAR } from "@pawl/ui/motion";

import { bar, begin } from "./parts";

export function freeIn(hint: Element): Animation[] {
  begin();
  return [
    bar(hint, [{ opacity: 0 }, { opacity: 1 }], BAR.check.free, "linear", {
      id: "free",
    }),
  ];
}

export function takenIn(cloud: Element, delta: Element | null): Animation[] {
  begin();
  const bars = BAR.slip;
  return [
    bar(
      cloud,
      [
        { opacity: 0, transform: "scale(.96)" },
        { opacity: 1, transform: "scale(1)" },
      ],
      bars.cloud,
      "out",
      { id: "cloud" },
    ),
    ...(delta
      ? [
          bar(
            delta,
            [
              { opacity: 0, transform: "scale(0)" },
              { opacity: 1, transform: "scale(1)" },
            ],
            bars.delta,
            "click",
            { id: "delta" },
          ),
        ]
      : []),
  ];
}
