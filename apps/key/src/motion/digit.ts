import { BAR, CELL_GAP, DUR } from "@pawl/ui/motion";

import {
  bar,
  begin,
  rotor,
  sound,
  within,
  DIGIT,
  RIDE,
  TOOTH,
  type MotionParts,
  type Span,
} from "./parts";

const LAST = 5;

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
    wheel.by(DIGIT, bars.wheel, "click", "wheel"),
  ];
  sound(parts.wheel, "tick");
  if (index === LAST) {
    const pawl = rotor(parts.pawl);
    animations.push(pawl.kick(RIDE, bars.pawl, "linear", "pawl"));
    sound(parts.pawl, "click", bars.click);
  }
  return animations;
}

export function backspace(parts: MotionParts): Animation[] {
  begin();
  const bars = BAR.backspace;
  const wheel = rotor(parts.wheel);
  const pawl = rotor(parts.pawl);
  return [
    pawl.by(RIDE, bars.lift, "out", "pawl-lift"),
    wheel.by(-DIGIT, bars.wheel, "linear", "wheel"),
    pawl.by(-RIDE, bars.drop, "linear", "pawl-drop"),
  ];
}

export function pasteWind(parts: MotionParts): Animation[] {
  begin();
  const bars = BAR.paste;
  const wheel = rotor(parts.wheel);
  const pawl = rotor(parts.pawl);
  const into = ((wheel.rest % TOOTH) + TOOTH) % TOOTH;
  const animations = [
    ...cellsOf(parts).map((cell, at) => pop(cell, [CELL_GAP * at, DUR.flick])),
    wheel.by(TOOTH - into, bars.wheel, "click", "wheel"),
    pawl.kick(RIDE, bars.pawl, "linear", "pawl"),
  ];
  sound(parts.pawl, "click", bars.click);
  return animations;
}
