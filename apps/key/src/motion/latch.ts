import { engaged, RELEASE_LIFT } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";

import {
  restAngle,
  rotor,
  sound,
  TOOTH,
  type MotionParts,
  type Span,
} from "./parts";

const EDGE = 1e-3;

export const LATCH_MS = BAR.latch.fall[0] + BAR.latch.fall[1];

export function raise(parts: MotionParts, wait = 0): Animation[] {
  const pawl = rotor(parts.pawl);
  const [start, dur] = BAR.latch.lift;
  return [
    pawl.by(RELEASE_LIFT - pawl.rest, [wait + start, dur], "out", "pawl"),
  ];
}

export function fall(
  parts: MotionParts,
  to: number,
  [start, dur]: Span,
): Animation[] {
  const free = !engaged(restAngle(parts.pawl));
  const wheel = free ? rotor(parts.wheel) : null;
  const pawl = rotor(parts.pawl);
  const [, turn] = BAR.latch.seat;
  return [
    ...(wheel === null
      ? []
      : [
          wheel.by(
            TOOTH * Math.floor(wheel.at / TOOTH + EDGE) - wheel.rest,
            [start - turn, turn],
            "out",
            "wheel",
          ),
        ]),
    pawl.by(
      to - pawl.rest,
      [free && engaged(pawl.at) ? 0 : start, dur],
      "in",
      "pawl",
    ),
  ];
}

export function lower(parts: MotionParts, wait = 0): Animation[] {
  const rest = restAngle(parts.pawl);
  if (rest >= 0 && engaged(rest)) return [];
  const [start, dur] = BAR.latch.fall;
  const animations = fall(parts, 0, [wait + start, dur]);
  if (!engaged(rest)) sound(parts.pawl, "thud", wait + start + dur);
  return animations;
}
