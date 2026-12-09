import { BAR, EASE } from "@pawl/ui/motion";

import {
  bar,
  begin,
  flip,
  grow,
  mark,
  panels,
  rotor,
  setAngle,
  sound,
  LIFT,
  RIDE,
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
  const pawl = rotor(parts.pawl);
  const animations = [
    pawl.by(LIFT, bars.lift, "out", "pawl-lift"),
    wheel.by(delta, bars.wheel, "click", "wheel"),
    pawl.by(-LIFT, bars.drop, "linear", "pawl-drop"),
    ...flip(parts.hub, bars.hub),
    ...panels(parts, delta < 0 ? -1 : 1, bars.out, bars.in),
    ...(delta > 0 ? grow(parts, to - 1, bars.rack) : []),
    ...mark(parts, bars.focus),
  ];
  sound(parts.pawl, "tick", bars.tick);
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
  const pawl = rotor(parts.pawl);
  const base = wheel.rest;
  const still = pawl.rest;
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
  const clicks: Keyframe[] = [{ transform: spin(still), offset: 0 }];
  for (let at = 0; at < bars.teeth; at += 1) {
    const start = at * bars.every + bars.pawl[0];
    const end = start + bars.pawl[1];
    clicks.push(
      { transform: spin(still), offset: start / total },
      { transform: spin(still + RIDE), offset: start / total },
      { transform: spin(still), offset: end / total },
    );
  }
  clicks.push({ transform: spin(still), offset: 1 });
  const turning = bar(parts.wheel, turns, [0, total], "linear", {
    id: "wheel",
  });
  const kicking = bar(parts.pawl, clicks, [0, total], "linear", {
    id: "pawl",
  });
  parts.wheel.setAttribute("data-angle", String(base + bars.teeth * TOOTH));
  const began = Date.now();
  const teeth = (): number =>
    Math.min(bars.teeth, Math.floor((Date.now() - began) / bars.every) + 1);
  onStep?.(1);
  const timer = setInterval(() => onStep?.(teeth()), bars.every);
  const ready = new Promise<void>((resolve) => {
    const giveUp = setTimeout(resolve, bars.ready);
    const started = [turning, kicking].map(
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
      const rest = rotor(parts.pawl);
      const gone = (cut.at - base) / TOOTH;
      turned = Math.min(bars.teeth, Math.max(0, Math.ceil(gone - EDGE)));
      const edge = base + turned * TOOTH;
      if (edge - cut.at > EDGE) {
        cut.by(
          edge - cut.rest,
          [
            0,
            Math.max(1, Math.round(((edge - cut.at) / TOOTH) * bars.wheel[1])),
          ],
          "click",
          "wheel",
        );
      } else {
        setAngle(parts.wheel, edge);
      }
      if (Math.abs(rest.at - rest.rest) > EDGE) {
        rest.by(0, [0, bars.pawl[1]], "linear", "pawl");
      }
      return turned;
    },
  };
}
