import type { MotionParts } from "../motion";

export interface Env {
  parts: () => MotionParts | null;
  allowed: () => boolean;
  turnable: () => boolean;
  busy: () => boolean;
  open: () => boolean;
}

const FIELDS = "input, textarea, select, [contenteditable]";

export function fieldFocused(): boolean {
  return (document.activeElement?.closest(FIELDS) ?? null) !== null;
}

export function onTarget(event: Event, selector: string): boolean {
  return (
    event.target instanceof Element && event.target.closest(selector) !== null
  );
}

export function armedBy(
  env: Env,
  selector: string,
  allowed: () => boolean = env.allowed,
): { ok: () => boolean; dispose: () => void } {
  let armed: boolean | null = null;
  const onDown = (event: Event): void => {
    armed = onTarget(event, selector) ? allowed() : null;
  };
  document.addEventListener("pointerdown", onDown, true);
  return {
    ok: () => {
      const now = armed ?? allowed();
      armed = null;
      return now;
    },
    dispose: () => document.removeEventListener("pointerdown", onDown, true),
  };
}
