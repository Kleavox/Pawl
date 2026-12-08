import { BAR, EASE } from "@pawl/ui/motion";

import { bar, begin, calm } from "./parts";

const SWING = [14, -7, 3, 0] as const;

const isHold = (tag: Element): boolean =>
  tag.getAttribute("data-word") === "HOLD";

export function hangTag(tag: Element): Animation[] {
  begin();
  calm(tag);
  const bars = BAR.tag;
  const string = tag.querySelector('[data-part="string"]');
  return [
    ...(string
      ? [
          bar(
            string,
            [{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }],
            bars.string,
            "out",
            { id: "string" },
          ),
        ]
      : []),
    bar(
      tag,
      SWING.map((turn) => ({
        transform: `rotate(${turn}deg)`,
        easing: EASE.draft,
      })),
      isHold(tag) ? bars.hold : bars.swing,
      "linear",
      { id: "tag" },
    ),
  ];
}

export function dropTag(tag: Element): Animation[] {
  begin();
  calm(tag);
  const hold = isHold(tag);
  return [
    bar(
      tag,
      [{ transform: `translateY(${hold ? -30 : 40}px)`, opacity: 0 }],
      hold ? BAR.tag.lift : BAR.tag.drop,
      "in",
      { id: "tag" },
    ),
  ];
}
