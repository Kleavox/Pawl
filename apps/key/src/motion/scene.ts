import type { MotionParts } from "./parts";

export function sceneOf(
  root: ParentNode,
  from: string,
  to: string,
): MotionParts {
  const panel = (name: string): Element | null =>
    root.querySelector(`[data-view-panel="${name}"]`);
  const panelIn = panel(to);
  return {
    world: root.querySelector<HTMLElement>("[data-world]")!,
    wheel: root.querySelector('[data-part="wheel"]')!,
    pawl: root.querySelector('[data-part="pawl"]')!,
    hub: root.querySelector('[data-part="hub"]')!,
    panelOut: panel(from),
    panelIn,
    rack: root.querySelector('[data-detail="A"] [data-part="rack"]'),
    focus: panelIn?.querySelector("input") ?? null,
    pin: root.querySelector('[data-part="pin"]'),
    rod: root.querySelector('[data-part="edge-pin"]'),
  };
}

export function sceneNow(view: string): MotionParts | null {
  const root = document.querySelector("[data-camera]");
  return root ? sceneOf(root, view, view) : null;
}
