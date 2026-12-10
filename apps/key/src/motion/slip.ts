import { BAR, DUR, EASE } from "@pawl/ui/motion";

import {
  bar,
  begin,
  mark,
  room,
  rotor,
  sound,
  within,
  type MotionParts,
} from "./parts";

const WOBBLE = [0, -4, 2, -1, 0] as const;
const SHAKE = [0, 6, -5, 3, -2, 0] as const;

export function slip(
  parts: MotionParts,
  cells: readonly Element[],
  { fade = true }: { fade?: boolean } = {},
): Animation[] {
  begin(parts, []);
  const bars = BAR.slip;
  const wheel = rotor(parts.wheel);
  const scope = within(parts);
  const cloud = scope.querySelector('[data-part="cloud"]');
  const delta = scope.querySelector('[data-part="delta"]');
  const banner = scope.querySelector('[data-part="banner"]');
  const rest = wheel.rest;
  const stop = -room(parts);
  const animations = [
    bar(
      parts.wheel,
      bars.wobble.map((at, step) => ({
        transform: `rotate(${step === 0 ? wheel.at : rest + Math.max(WOBBLE[step] ?? 0, stop)}deg)`,
        offset: at / DUR.slip,
        easing: EASE.out,
      })),
      [0, DUR.slip],
      "linear",
      { id: "wheel" },
    ),
    ...cells.map((cell) =>
      bar(
        cell,
        SHAKE.map((x) => ({ transform: `translateX(${x}px)` })),
        bars.shake,
        "linear",
        { id: "shake" },
      ),
    ),
    ...(cloud
      ? [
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
        ]
      : []),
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
    ...(banner
      ? [
          bar(
            banner,
            [
              { opacity: 0, transform: "translateY(-8px)" },
              { opacity: 1, transform: "translateY(0)" },
            ],
            bars.banner,
            "out",
            { id: "banner" },
          ),
        ]
      : []),
    ...(fade
      ? cells.map((cell) =>
          bar(cell, [{ opacity: 1 }, { opacity: 0 }], bars.digits, "linear", {
            id: "digits",
            keep: false,
          }),
        )
      : []),
    ...mark(parts, bars.focus),
  ];
  sound(parts.wheel, "thunk");
  return animations;
}
