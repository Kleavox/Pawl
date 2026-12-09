import { BAR } from "@pawl/ui/motion";

import {
  bar,
  calm,
  restAngle,
  rotor,
  sound,
  type MotionParts,
} from "../motion/parts";
import { armedBy, onTarget, type Env } from "./gate";

const FLICK = 8;

const LOOSE = 5;

const SAGGED = 0.7;

const OVERSHOOT = 1.1;

const OVERSHOOT_AT = 0.6;

const scaleY = (by: number): string => `scaleY(${by})`;

function springOf(parts: MotionParts): Element | null {
  return parts.pawl.querySelector('[data-part="spring"]');
}

export function installFatigue(
  env: Env,
  notice: (shown: boolean) => void,
): () => void {
  let taps: number[] = [];
  let tired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let home = 0;

  function sag(parts: MotionParts): void {
    tired = true;
    home = restAngle(parts.pawl);
    const spring = springOf(parts);
    if (spring !== null) {
      calm(spring);
      bar(
        spring,
        [{ transform: scaleY(1) }, { transform: scaleY(SAGGED) }],
        BAR.fatigue.sag,
        "out",
        { id: "egg-spring" },
      );
    }
    rotor(parts.pawl).by(LOOSE, BAR.fatigue.loose, "out", "egg-pawl");
    notice(true);
    timer = setTimeout(mend, BAR.fatigue.rest);
  }

  function mend(): void {
    if (env.busy()) {
      timer = setTimeout(mend, BAR.fatigue.retry);
      return;
    }
    tired = false;
    notice(false);
    const parts = env.parts();
    if (parts === null) return;
    const spring = springOf(parts);
    if (spring !== null) {
      calm(spring);
      bar(
        spring,
        [
          { transform: scaleY(SAGGED) },
          { transform: scaleY(OVERSHOOT), offset: OVERSHOOT_AT },
          { transform: scaleY(1) },
        ],
        BAR.fatigue.snap,
        "out",
        { id: "egg-spring" },
      );
    }
    const pawl = rotor(parts.pawl);
    pawl.by(home - pawl.rest, BAR.fatigue.loose, "out", "egg-pawl");
    sound(parts.pawl, "boing");
  }

  const press = armedBy(env, '[data-part="pawl"]');

  function onClick(event: MouseEvent): void {
    if (!onTarget(event, '[data-part="pawl"]')) return;
    if (!press.ok() || tired) return;
    const parts = env.parts();
    if (parts === null) return;
    rotor(parts.pawl).nod(-FLICK, BAR.fatigue.flick, "egg-pawl");
    sound(parts.pawl, "click");
    const now = Date.now();
    taps = [...taps.filter((at) => now - at <= BAR.fatigue.within), now];
    if (taps.length >= BAR.fatigue.taps) {
      taps = [];
      sag(parts);
    }
  }

  document.addEventListener("click", onClick);
  return () => {
    document.removeEventListener("click", onClick);
    press.dispose();
    clearTimeout(timer);
  };
}
