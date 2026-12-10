import { HubPlate, WHEEL, World, type Framing } from "@pawl/ui";
import { Detail } from "@pawl/ui";
import { act, fireEvent, render } from "@testing-library/react";
import { vi } from "vitest";

import { sceneOf } from "../motion/scene";
import { EggBar, EggMarks, EggRing } from "./Layer";
import { useEggs, type EggOptions } from "./index";

export interface Made {
  el: Element;
  keys: Keyframe[];
  opts: KeyframeAnimationOptions;
  finish: () => void;
  id: () => string;
  cancelled: () => boolean;
}

export const made: Made[] = [];

export const cutting = { atPeak: false };

export function fakeAnimate(): void {
  made.length = 0;
  Element.prototype.animate = function animate(
    this: Element,
    keys: Keyframe[] | PropertyIndexedKeyframes | null,
    opts?: number | KeyframeAnimationOptions,
  ): Animation {
    const listeners: Record<string, (() => void)[]> = {};
    let id = "";
    let off = false;
    let done = false;
    const fake = {
      get id() {
        return id;
      },
      set id(next: string) {
        id = next;
      },
      commitStyles: () => {
        if (!cutting.atPeak) return;
        const frames = keys as Keyframe[];
        const peak = frames[Math.floor(frames.length / 2)]?.transform;
        if (typeof peak === "string")
          (this as HTMLElement).style.transform = peak;
      },
      cancel: () => {
        off = true;
        for (const listener of listeners.cancel ?? []) listener();
      },
      finish: () => {
        if (done || off) return;
        done = true;
        for (const listener of listeners.finish ?? []) listener();
      },
      addEventListener: (type: string, listener: () => void) => {
        (listeners[type] ??= []).push(listener);
      },
    };
    made.push({
      el: this,
      keys: keys as Keyframe[],
      opts: opts as KeyframeAnimationOptions,
      finish: () => act(() => fake.finish()),
      id: () => id,
      cancelled: () => off,
    });
    return fake as unknown as Animation;
  };
}

export function ofId(id: string): Made[] {
  return made.filter((each) => each.id() === id);
}

const ISSUER = "https://pawl.example.test";

export const state = {
  busy: false,
  field: false,
  undone: 0,
  canUndo: true,
  view: "methods",
  framing: "A" as Framing,
};

export function reset(): void {
  state.busy = false;
  state.field = false;
  state.undone = 0;
  state.canUndo = true;
  state.view = "methods";
  state.framing = "A";
}

function Sheet(props: { options?: Partial<EggOptions> }) {
  const eggs = useEggs(
    () => {
      const root = document.querySelector("[data-camera]");
      return root === null ? null : sceneOf(root, state.view, state.view);
    },
    {
      view: state.view,
      pose: () => state.framing,
      busy: () => state.busy,
      fieldFocused: () => state.field,
      undo: () => {
        state.undone += 1;
        return state.canUndo;
      },
      ...props.options,
    },
  );
  const hub = eggs.hub ?? { top: "TOOTH", bottom: "01/03" };
  return (
    <div data-camera="" className="fixed inset-0">
      <World
        issuer={ISSUER}
        titleBlock={{
          client: "—",
          holder: "GUEST",
          session: "NOT ENGAGED",
          ...eggs.titleBlock,
        }}
      >
        <div style={{ left: WHEEL.cx, top: WHEEL.cy }}>
          <HubPlate top={hub.top} bottom={hub.bottom} />
        </div>
        <EggRing {...eggs.ring} />
        <Detail at="A">
          <button type="button" onClick={() => (state.undone += 100)}>
            Email me a code
          </button>
          <input aria-label="Email" />
        </Detail>
        <EggMarks {...eggs.marks} />
      </World>
      <EggBar {...eggs.bar} />
    </div>
  );
}

export function mount(options?: Partial<EggOptions>): ReturnType<
  typeof render
> & {
  again: () => void;
} {
  const shown = render(<Sheet options={options} />);
  return {
    ...shown,
    again: () => shown.rerender(<Sheet options={options} />),
  };
}

export const wheel = (): Element =>
  document.querySelector('[data-part="wheel"]')!;

export const pawl = (): Element =>
  document.querySelector('[data-part="pawl"]')!;

export function aim(): void {
  const hub = document.querySelector('[data-part="wheel"] [data-hub]')!;
  vi.spyOn(hub, "getBoundingClientRect").mockReturnValue({
    left: 490,
    top: 490,
    right: 510,
    bottom: 510,
    width: 20,
    height: 20,
    x: 490,
    y: 490,
    toJSON: () => ({}),
  });
}

export function at(degrees: number): { clientX: number; clientY: number } {
  const turn = (degrees * Math.PI) / 180;
  return {
    clientX: 500 + 100 * Math.cos(turn),
    clientY: 500 + 100 * Math.sin(turn),
  };
}

export function drag(from: number, to: number, by: number): void {
  const target = wheel().querySelector("path")!;
  fireEvent.pointerDown(target, { button: 0, ...at(from) });
  const sign = Math.sign(to - from);
  for (
    let angle = from + sign * by;
    sign * (to - angle) >= -1e-9;
    angle += sign * by
  ) {
    fireEvent.pointerMove(document, at(angle));
  }
  fireEvent.pointerUp(document);
}

export const key = (name: string, extra: KeyboardEventInit = {}): void => {
  fireEvent.keyDown(document.body, { key: name, ...extra });
};

export const typed = (text: string): void => {
  for (const letter of text) key(letter);
};
