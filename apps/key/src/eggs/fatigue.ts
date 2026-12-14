import { engaged } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";

import { lower, raise } from "../motion/latch";
import { restAngle, rotor, sound, type MotionParts } from "../motion/parts";
import { armedBy, onTarget, type Env } from "./gate";

const FLICK = 8;

const LOOSE = 5;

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
    if (parts === null || env.open()) return;
    const pawl = rotor(parts.pawl);
    pawl.by(home - pawl.rest, BAR.fatigue.loose, "out", "egg-pawl");
    sound(parts.pawl, "boing");
  }

  const press = armedBy(env, '[data-part="pawl"]', () =>
    env.open() ? env.turnable() : env.allowed(),
  );

  function onClick(event: MouseEvent): void {
    if (!onTarget(event, '[data-part="pawl"]')) return;
    if (!press.ok() || tired) return;
    const parts = env.parts();
    if (parts === null) return;
    if (env.open()) {
      if (engaged(restAngle(parts.pawl))) raise(parts);
      else lower(parts);
      sound(parts.pawl, "click");
      return;
    }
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
