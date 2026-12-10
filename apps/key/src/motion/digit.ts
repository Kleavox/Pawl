import { BAR, CELL_GAP, DUR } from "@pawl/ui/motion";

import {
  bar,
  begin,
  rotor,
  sound,
  within,
  DIGIT,
  TOOTH,
  type MotionParts,
  type Span,
} from "./parts";

const cellsOf = (parts: MotionParts): Element[] => [
  ...within(parts).querySelectorAll('[data-part="cell"]'),
];

const pop = (cell: Element, [start, dur]: Span): Animation =>
  bar(
    cell,
    [{ transform: "scale(1.25)" }, { transform: "scale(1)" }],
    [start, dur],
    "linear",
    { id: "digit" },
  );

export function digit(parts: MotionParts, index: number): Animation[] {
  begin();
  const bars = BAR.digit;
  const wheel = rotor(parts.wheel);
  const cell = cellsOf(parts)[index];
  const animations = [
    ...(cell ? [pop(cell, bars.pop)] : []),
    wheel.by(DIGIT, bars.wheel, "click", "wheel", "click"),
  ];
  sound(parts.wheel, "tick");
  return animations;
}

export function backspace(parts: MotionParts): Animation[] {
  begin();
  const bars = BAR.backspace;
  return [rotor(parts.wheel).by(-DIGIT, bars.wheel, "linear", "wheel")];
}

export function pasteWind(parts: MotionParts): Animation[] {
  begin();
  const bars = BAR.paste;
  const wheel = rotor(parts.wheel);
  const into = ((wheel.rest % TOOTH) + TOOTH) % TOOTH;
  const animations = [
    ...cellsOf(parts).map((cell, at) => pop(cell, [CELL_GAP * at, DUR.flick])),
    wheel.by(TOOTH - into, bars.wheel, "click", "wheel", "click"),
  ];
  return animations;
}
