import { engaged } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";

import {
  restAngle,
  room,
  rotor,
  setAngle,
  sound,
  TOOTH,
} from "../motion/parts";
import { onTarget, type Env } from "./gate";

export const TEETH = 24;

const SLACK = 3;

export interface Hand {
  count: (teeth: number) => void;
  no: () => void;
  turn: () => void;
}

export function installWheelDrag(env: Env, hand: Hand): () => void {
  let lap = 0;
  let stops = 0;
  let held: { id: number; end: () => void } | null = null;
  const surface = env.parts()?.wheel as SVGElement | undefined;
  if (surface !== undefined) surface.style.touchAction = "none";

  function onDown(down: PointerEvent): void {
    if (down.button !== 0 || !onTarget(down, '[data-part="wheel"]')) return;
    if (held !== null && held.id !== down.pointerId) return;
    held?.end();
    if (!env.allowed()) return;
    const parts = env.parts();
    const hub = parts?.wheel.querySelector("[data-hub]");
    if (parts === null || hub === null || hub === undefined) return;
    const box = hub.getBoundingClientRect();
    const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const angleOf = (at: PointerEvent): number =>
      (Math.atan2(at.clientY - centre.y, at.clientX - centre.x) * 180) /
      Math.PI;
    const free = !engaged(restAngle(parts.pawl));
    const home = restAngle(parts.wheel);
    let last = angleOf(down);
    let delta = 0;
    let peak = 0;
    let turned = 0;
    down.preventDefault();

    const snap = (): void => {
      turned += 1;
      lap += 1;
      rotor(parts.wheel).by(
        TOOTH,
        BAR.hand.snap,
        "click",
        "egg-wheel",
        "click",
      );
      hand.count(lap);
      if (lap === TEETH) {
        lap = 0;
        hand.turn();
      }
    };

    const knock = (): void => {
      if (Date.now() < stops) return;
      stops = Date.now() + BAR.hand.knock[1];
      rotor(parts.wheel).kick(
        -Math.min(SLACK, room(parts)),
        BAR.hand.knock,
        "in",
        "egg-wheel",
      );
      sound(parts.pawl, "thunk");
      hand.no();
    };

    const move = (at: PointerEvent): void => {
      if (at.pointerId !== down.pointerId) return;
      if (free && engaged(restAngle(parts.pawl))) {
        end();
        return;
      }
      const here = angleOf(at);
      let step = here - last;
      step -= 360 * Math.round(step / 360);
      last = here;
      delta += step;
      if (free) {
        setAngle(parts.wheel, home + delta);
        return;
      }
      peak = Math.max(peak, delta);
      const wanted = Math.floor(delta / TOOTH + 0.5);
      while (turned < wanted) snap();
      if (peak - delta >= SLACK) {
        peak = delta;
        knock();
      }
    };

    const finish = (at: PointerEvent): void => {
      if (at.pointerId === down.pointerId) end();
    };
    const end = (): void => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", finish);
      document.removeEventListener("pointercancel", finish);
      held = null;
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", finish);
    document.addEventListener("pointercancel", finish);
    held = { id: down.pointerId, end };
  }

  document.addEventListener("pointerdown", onDown);
  return () => {
    document.removeEventListener("pointerdown", onDown);
    held?.end();
    surface?.style.removeProperty("touch-action");
  };
}
