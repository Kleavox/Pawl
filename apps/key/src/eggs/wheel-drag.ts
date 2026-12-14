import { engaged } from "@pawl/ui";
import { BAR, DUR } from "@pawl/ui/motion";

import {
  grip,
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

const DRAG_PX = 4;

const FREE_SLOPE = 7;

const RECENT_MS = 100;

const OVER = '[data-region="MAIN"]';

function onWheel(down: PointerEvent): boolean {
  if (onTarget(down, '[data-part="wheel"]')) return true;
  if (!onTarget(down, OVER)) return false;
  const under = document
    .elementsFromPoint(down.clientX, down.clientY)
    .find((each) => !each.matches(OVER));
  return under?.closest('[data-part="wheel"]') != null;
}

export interface Hand {
  count: (teeth: number) => void;
  no: () => void;
  turn: () => void;
}

export function installWheelDrag(env: Env, hand: Hand): () => void {
  let lap = 0;
  let stops = 0;
  let dragged = false;
  let held: { id: number; end: () => void } | null = null;
  const surface = env.parts()?.wheel as SVGElement | undefined;
  if (surface !== undefined) surface.style.touchAction = "none";

  function onDown(down: PointerEvent): void {
    if (held !== null && held.id !== down.pointerId) return;
    dragged = false;
    if (down.button !== 0 || !onWheel(down)) return;
    held?.end();
    if (!env.turnable()) return;
    const parts = env.parts();
    const hub = parts?.wheel.querySelector("[data-hub]");
    if (parts === null || hub === null || hub === undefined) return;
    const box = hub.getBoundingClientRect();
    const centre = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    const angleOf = (at: PointerEvent): number =>
      (Math.atan2(at.clientY - centre.y, at.clientX - centre.x) * 180) /
      Math.PI;
    const free = !engaged(restAngle(parts.pawl));
    const home = free ? rotor(parts.wheel).at : restAngle(parts.wheel);
    if (free) setAngle(parts.wheel, home);
    const letGo = grip(parts.wheel);
    const trail: [at: number, turned: number][] = [];
    const { framing } = document.documentElement.dataset;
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
      if (
        document.documentElement.dataset.framing !== framing ||
        (free && engaged(restAngle(parts.pawl)))
      ) {
        end();
        return;
      }
      if (
        !dragged &&
        onTarget(down, OVER) &&
        Math.hypot(at.clientX - down.clientX, at.clientY - down.clientY) <
          DRAG_PX
      ) {
        return;
      }
      dragged = true;
      const here = angleOf(at);
      let step = here - last;
      step -= 360 * Math.round(step / 360);
      last = here;
      delta += step;
      if (free) {
        setAngle(parts.wheel, home + delta);
        trail.push([performance.now(), delta]);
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

    const fling = (): void => {
      const now = performance.now();
      const since = trail.find(([at]) => now - at <= RECENT_MS);
      if (since === undefined || now - since[0] <= 0) return;
      const { least, most } = BAR.hand.coast;
      const speed = Math.max(
        -most,
        Math.min(most, (delta - since[1]) / (now - since[0])),
      );
      if (Math.abs(speed) < least) return;
      const span = DUR.coast * (1 + Math.abs(speed) / most);
      rotor(parts.wheel).by(
        (speed * span) / FREE_SLOPE,
        [0, span],
        "free",
        "egg-coast",
      );
      sound(parts.pawl, "whirr");
    };

    const finish = (at: PointerEvent): void => {
      if (at.pointerId !== down.pointerId) return;
      if (
        free &&
        at.type === "pointerup" &&
        env.turnable() &&
        !engaged(restAngle(parts.pawl))
      ) {
        fling();
      }
      end();
    };
    const end = (): void => {
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", finish);
      document.removeEventListener("pointercancel", finish);
      held = null;
      letGo();
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", finish);
    document.addEventListener("pointercancel", finish);
    held = { id: down.pointerId, end };
  }

  function onClick(click: MouseEvent): void {
    if (!dragged || click.detail === 0 || !onTarget(click, OVER)) return;
    dragged = false;
    click.preventDefault();
    click.stopPropagation();
  }

  document.addEventListener("pointerdown", onDown);
  document.addEventListener("click", onClick, true);
  return () => {
    document.removeEventListener("pointerdown", onDown);
    document.removeEventListener("click", onClick, true);
    held?.end();
    surface?.style.removeProperty("touch-action");
  };
}
