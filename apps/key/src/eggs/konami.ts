import { BAR } from "@pawl/ui/motion";

import {
  bar,
  begin,
  restAngle,
  rotor,
  setAngle,
  sound,
  type MotionParts,
} from "../motion/parts";
import type { Env } from "./gate";

const CODE = [
  "ArrowUp",
  "ArrowUp",
  "ArrowDown",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "ArrowLeft",
  "ArrowRight",
  "b",
  "a",
] as const;

const SWING = 28;

const TURNS = 2;

const spin = (degrees: number): string => `rotate(${degrees}deg)`;

function spinBack(parts: MotionParts): void {
  begin();
  const home = restAngle(parts.wheel);
  const pawl = rotor(parts.pawl);
  pawl.by(SWING, BAR.spin.lift, "out", "egg-pawl");
  const wheel = bar(
    parts.wheel,
    [{ transform: spin(home) }, { transform: spin(home - 360 * TURNS) }],
    BAR.spin.wheel,
    "spin",
    { id: "egg-spin" },
  );
  wheel.addEventListener("finish", () => setAngle(parts.wheel, home));
  pawl.by(-SWING, BAR.spin.drop, "linear", "egg-pawl");
  sound(parts.pawl, "whirr", BAR.spin.wheel[0]);
  sound(parts.pawl, "thud", BAR.spin.drop[0]);
  sound(parts.pawl, "click", BAR.spin.drop[0]);
}

export function installKonami(env: Env): () => void {
  let progress = 0;
  let done = false;

  function onKey(event: KeyboardEvent): void {
    if (typeof event.key !== "string") return;
    if (done || event.ctrlKey || event.altKey || event.metaKey) return;
    if (!env.allowed()) {
      progress = 0;
      return;
    }
    const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (key !== CODE[progress]) {
      progress = key === CODE[0] ? 1 : 0;
      return;
    }
    if (progress >= 4) {
      event.preventDefault();
      event.stopPropagation();
    }
    progress += 1;
    if (progress < CODE.length) return;
    progress = 0;
    const parts = env.parts();
    if (parts === null) return;
    done = true;
    spinBack(parts);
  }

  document.addEventListener("keydown", onKey, true);
  return () => document.removeEventListener("keydown", onKey, true);
}
