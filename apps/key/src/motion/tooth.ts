import { engaged } from "@pawl/ui";
import { BAR, EASE } from "@pawl/ui/motion";

import {
  bar,
  begin,
  flip,
  freely,
  grow,
  mark,
  panels,
  restAngle,
  rotor,
  sound,
  CLEAR,
  TOOTH,
  type MotionParts,
} from "./parts";

export function tooth(
  parts: MotionParts,
  { from, to }: { from: number; to: number },
): Animation[] {
  begin(parts, ["hub", "panelOut", "panelIn"]);
  const bars = BAR.tooth;
  const delta = (to - from) * TOOTH;
  const wheel = rotor(parts.wheel);
  const held = engaged(restAngle(parts.pawl));
  const pawl = held ? rotor(parts.pawl) : null;
  const back = delta < 0 ? pawl : null;
  const more = Math.round(
    bars.wheel[1] * (Math.sqrt(Math.max(1, Math.abs(to - from))) - 1),
  );
  const turn = (lead: number): Animation =>
    wheel.by(
      delta,
      [lead + bars.wheel[0], bars.wheel[1] + more],
      "click",
      "wheel",
      back ? undefined : "tick",
    );
  const animations = [
    ...(back ? [back.by(CLEAR, bars.lift, "out", "pawl-lift")] : []),
    held ? turn(0) : freely(parts.wheel, turn),
    ...(back
      ? [
          back.by(
            -CLEAR,
            [bars.drop[0] + more, bars.drop[1]],
            "linear",
            "pawl-drop",
          ),
        ]
      : []),
    ...flip(parts.hub, bars.hub),
    ...panels(parts, delta < 0 ? -1 : 1, bars.out, bars.in),
    ...(delta > 0 ? grow(parts, to - 1, bars.rack) : []),
    ...mark(parts, bars.focus),
  ];
  if (back) sound(parts.pawl, "tick", bars.tick + more);
  return animations;
}

export interface Wind {
  readonly ready: Promise<void>;
  stop: () => number;
}

const spin = (degrees: number): string => `rotate(${degrees}deg)`;

const EDGE = 0.01;

export function wind(
  parts: MotionParts,
  { onStep }: { onStep?: (count: number) => void } = {},
): Wind {
  const bars = BAR.wind;
  const total = bars.teeth * bars.every;
  begin();
  const wheel = rotor(parts.wheel);
  const base = wheel.rest;
  const turns: Keyframe[] = [];
  for (let at = 0; at < bars.teeth; at += 1) {
    turns.push(
      {
        transform: spin(base + at * TOOTH),
        offset: (at * bars.every) / total,
        easing: EASE.click,
      },
      {
        transform: spin(base + (at + 1) * TOOTH),
        offset: (at * bars.every + bars.wheel[1]) / total,
      },
    );
  }
  turns.push({ transform: spin(base + bars.teeth * TOOTH), offset: 1 });
  const turning = bar(parts.wheel, turns, [0, total], "linear", {
    id: "wheel",
  });
  parts.wheel.setAttribute("data-angle", String(base + bars.teeth * TOOTH));
  const began = Date.now();
  const teeth = (): number =>
    Math.min(bars.teeth, Math.floor((Date.now() - began) / bars.every) + 1);
  onStep?.(1);
  const timer = setInterval(() => onStep?.(teeth()), bars.every);
  const ready = new Promise<void>((resolve) => {
    const giveUp = setTimeout(resolve, bars.ready);
    const started = [turning].map(
      (each) =>
        (each as { ready?: Promise<unknown> }).ready ?? Promise.resolve(),
    );
    void Promise.all(started).then(
      () => {
        clearTimeout(giveUp);
        resolve();
      },
      () => resolve(),
    );
  });
  let turned: number | null = null;
  return {
    ready,
    stop: () => {
      if (turned !== null) return turned;
      clearInterval(timer);
      const cut = rotor(parts.wheel);
      const gone = (cut.at - base) / TOOTH;
      turned = Math.min(bars.teeth, Math.max(0, Math.ceil(gone - EDGE)));
      const edge = base + turned * TOOTH;
      cut.by(
        edge - cut.rest,
        [0, Math.max(1, Math.round(((edge - cut.at) / TOOTH) * bars.wheel[1]))],
        "click",
        "wheel",
      );
      return turned;
    },
  };
}
