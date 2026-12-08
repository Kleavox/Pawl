import { moveTo, WORLD, type Framing } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";

import { bar, framingOf, viewportOf, type MotionParts } from "../motion/parts";
import { onTarget, type Env } from "./gate";

export interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

const ZOOM =
  "ZOOM  Specify corner of window, enter a scale factor (nX or nXP), or [All/Center/Dynamic/Extents/Previous/Scale/Window/Object] <real time>:";

const HELP =
  "Commands: Z or ZOOM (then E or P), REGEN, UNDO, LINE, QUIT, HELP.";

const QUIT = "Really want to discard all changes to drawing? <N>";

const TYPED = ["zoom", "regen", "undo", "line", "quit", "help"] as const;

const LONGEST = Math.max(...TYPED.map((word) => word.length));

const DIM = 0.2;

const KEPT = 50;

function leftOf(ink: Element): number {
  try {
    const x = (ink as Partial<SVGGraphicsElement>).getBBox?.().x ?? 0;
    return Math.min(Math.max(x, 0), WORLD.w);
  } catch {
    return 0;
  }
}

function regen(parts: MotionParts): void {
  const sheet = parts.world.querySelector("svg");
  if (sheet === null) return;
  const reach = BAR.regen.sweep - BAR.regen.each;
  for (const ink of [...sheet.children].slice(1)) {
    bar(
      ink,
      [{ opacity: DIM }, { opacity: 1 }],
      [Math.round((leftOf(ink) / WORLD.w) * reach), BAR.regen.each],
      "out",
      { id: "egg-regen", keep: false, fill: "both" },
    );
  }
}

export interface LineEnv {
  parts: () => MotionParts | null;
  pose: () => Framing;
  busy: () => boolean;
  undo: () => boolean;
  draw: () => void;
}

export interface Prompt {
  submit: (text: string) => void;
  say: (...lines: string[]) => void;
  forget: () => void;
  leave: () => void;
}

export function createPrompt(
  env: LineEnv,
  changed: (history: readonly string[]) => void,
): Prompt {
  let history: readonly string[] = [];
  let asking = false;
  let zoomed = false;
  const views: Framing[] = [];

  const set = (next: readonly string[]): void => {
    history = next.slice(-KEPT);
    changed(history);
  };
  const say = (...lines: string[]): void => set([...history, ...lines]);

  function zoom(option: string): void {
    const parts = env.parts();
    if (parts === null) return;
    const here = framingOf(parts.world);
    const view = viewportOf(parts.world);
    if (option === "e" || option === "extents") {
      if (here === "WHOLE") return say("Already showing the whole sheet.");
      views.push(here);
      zoomed = true;
      moveTo(parts.world, here, "WHOLE", view);
      return;
    }
    if (option === "p" || option === "previous") {
      const back = views.pop();
      if (back === undefined) return say("No previous view.");
      moveTo(parts.world, here, back, view);
      return;
    }
    say("Only Extents and Previous are drawn on this sheet.");
  }

  function run(word: string, rest: readonly string[]): void {
    const parts = env.parts();
    if (word === "z" || word === "zoom") {
      if (rest[0] !== undefined) return zoom(rest[0]);
      asking = true;
      return say(ZOOM);
    }
    if (word === "regen") {
      if (parts !== null) regen(parts);
      return say("Regenerating model.");
    }
    if (word === "undo") {
      return say(env.undo() ? "UNDO  Back one step." : "Nothing to undo.");
    }
    if (word === "line") {
      env.draw();
      return say("LINE  Specify first point:");
    }
    if (word === "quit") return say(QUIT);
    if (word === "help") return say(HELP);
    say(`Unknown command "${word.toUpperCase()}". Type HELP.`);
  }

  return {
    say,
    submit: (text) => {
      const typed = text.trim();
      if (typed === "") return;
      const [word = "", ...rest] = typed.toLowerCase().split(/\s+/u);
      if (asking) {
        asking = false;
        set([...history.slice(0, -1), `${history.at(-1) ?? ZOOM} ${typed}`]);
        if (env.busy()) return say("** Command cancelled **");
        return zoom(word);
      }
      say(`Command: ${typed}`);
      if (env.busy()) return say("** Command cancelled **");
      run(word, rest);
    },
    forget: () => {
      views.length = 0;
    },
    leave: () => {
      asking = false;
      views.length = 0;
      if (!zoomed) return;
      zoomed = false;
      const parts = env.parts();
      if (parts === null) return;
      const here = framingOf(parts.world);
      const home = env.pose();
      if (here !== home) {
        moveTo(parts.world, here, home, viewportOf(parts.world));
      }
    },
  };
}

function movedBy(world: HTMLElement): HTMLElement {
  const sheet = world.querySelector<HTMLElement>("[data-sheet]");
  return sheet !== null && sheet.getBoundingClientRect().width > 0
    ? sheet
    : world;
}

export interface Drawing {
  active: () => boolean;
  cancel: () => void;
  start: (world: HTMLElement) => void;
}

export function createDrawing(out: {
  say: (text: string) => void;
  drew: (line: Line) => void;
}): Drawing {
  let stop: (() => void) | null = null;

  function start(world: HTMLElement): void {
    stop?.();
    const points: { x: number; y: number }[] = [];
    const onClick = (event: MouseEvent): void => {
      if (onTarget(event, '[data-part="command"]')) return;
      event.preventDefault();
      event.stopPropagation();
      const box = movedBy(world).getBoundingClientRect();
      const scale = box.width === 0 ? 1 : box.width / WORLD.w;
      points.push({
        x: (event.clientX - box.left) / scale,
        y: (event.clientY - box.top) / scale,
      });
      const [from, to] = points;
      if (from === undefined || to === undefined) {
        out.say("LINE  Specify next point:");
        return;
      }
      end();
      out.drew({ x1: from.x, y1: from.y, x2: to.x, y2: to.y });
    };
    const end = (): void => {
      document.removeEventListener("click", onClick, true);
      stop = null;
    };
    document.addEventListener("click", onClick, true);
    stop = end;
  }

  return {
    active: () => stop !== null,
    cancel: () => {
      if (stop === null) return;
      stop();
      out.say("*Cancel*");
    },
    start,
  };
}

export interface Opener {
  isOpen: () => boolean;
  open: (typed?: string) => void;
  close: () => void;
}

export function installCommandKeys(
  env: Env,
  opener: Opener,
  drawing: Drawing,
): () => void {
  let typed = "";
  let last = 0;

  function onKey(event: KeyboardEvent): void {
    if (typeof event.key !== "string") return;
    if (event.key === "Escape") {
      if (drawing.active()) {
        drawing.cancel();
        event.preventDefault();
      } else if (opener.isOpen()) {
        opener.close();
        event.preventDefault();
      }
      return;
    }
    const chord = event.ctrlKey || event.metaKey;
    if (chord && event.key === "9") {
      if (opener.isOpen()) {
        event.preventDefault();
        opener.close();
      } else if (env.allowed()) {
        event.preventDefault();
        opener.open();
      }
      return;
    }
    if (
      chord ||
      event.altKey ||
      event.key.length !== 1 ||
      opener.isOpen() ||
      !env.allowed()
    ) {
      typed = "";
      return;
    }
    const now = Date.now();
    const kept = now - last > BAR.command.typing ? "" : typed;
    last = now;
    typed = `${kept}${event.key.toLowerCase()}`.slice(-LONGEST);
    const word = TYPED.find((each) => typed.endsWith(each));
    if (word === undefined) return;
    event.preventDefault();
    typed = "";
    opener.open(word);
  }

  document.addEventListener("keydown", onKey, true);
  return () => document.removeEventListener("keydown", onKey, true);
}
