import { DETAIL, type Framing } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";

import type { Env } from "./gate";

export interface Spot {
  left: number;
  top: number;
}

const INSET = { x: 660, y: 488 } as const;

export function spotOf(framing: Framing): Spot {
  const detail = framing === "B" || framing === "LOCK" ? DETAIL.B : DETAIL.A;
  return { left: detail.x + INSET.x, top: detail.y + INSET.y };
}

const INPUTS = [
  "pointerdown",
  "pointermove",
  "keydown",
  "wheel",
  "touchstart",
] as const;

export interface Coffee {
  wiped: () => void;
  dispose: () => void;
}

export function installCoffee(env: Env, spill: () => void): Coffee {
  let waited = 0;
  let since: number | null =
    document.visibilityState === "visible" ? Date.now() : null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let spilled = 0;
  let wet = false;

  function arm(): void {
    clearTimeout(timer);
    if (since === null || wet || spilled >= BAR.coffee.times) return;
    timer = setTimeout(
      check,
      Math.max(0, BAR.coffee.idle - waited - (Date.now() - since)),
    );
  }

  function check(): void {
    if (since === null) return;
    const left = BAR.coffee.idle - waited - (Date.now() - since);
    if (left > 0) {
      timer = setTimeout(check, left);
      return;
    }
    if (!env.allowed()) {
      waited = 0;
      since = Date.now();
      arm();
      return;
    }
    spilled += 1;
    wet = true;
    spill();
  }

  function restart(): void {
    waited = 0;
    since = document.visibilityState === "visible" ? Date.now() : null;
  }

  function onInput(): void {
    if (since !== null) {
      waited = 0;
      since = Date.now();
    }
  }

  function onVisibility(): void {
    if (document.visibilityState === "visible") {
      since = Date.now();
      arm();
      return;
    }
    if (since !== null) waited += Date.now() - since;
    since = null;
    clearTimeout(timer);
  }

  for (const name of INPUTS) {
    document.addEventListener(name, onInput, { capture: true, passive: true });
  }
  document.addEventListener("visibilitychange", onVisibility);
  arm();

  return {
    wiped: () => {
      wet = false;
      restart();
      arm();
    },
    dispose: () => {
      clearTimeout(timer);
      for (const name of INPUTS) {
        document.removeEventListener(name, onInput, { capture: true });
      }
      document.removeEventListener("visibilitychange", onVisibility);
    },
  };
}
