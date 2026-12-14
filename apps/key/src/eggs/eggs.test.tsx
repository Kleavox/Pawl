import { BACKLASH_DEG, EDGE_VIEW, NOSE_CLEAR, transformFor } from "@pawl/ui";
import { DUR, EASE } from "@pawl/ui/motion";
import { cleanup, act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { raise } from "../motion";
import { degreesOf, restAngle, setAngle, stepping } from "../motion/parts";
import { sceneOf } from "../motion/scene";
import { overlap, worstPose } from "../motion/sweep-kit";
import { play } from "../sound";
import { isAprilFirst } from "./april";
import {
  aim,
  at,
  cutting,
  drag,
  fakeAnimate,
  key,
  made,
  type Made,
  mount,
  ofId,
  pawl,
  reset,
  state,
  typed,
  wheel,
} from "./test-kit";

vi.mock("../sound", async (actual) => ({
  ...(await actual<typeof import("../sound")>()),
  play: vi.fn(),
}));

const MINUTE = 60_000;

const VIEWPORT = { width: window.innerWidth, height: window.innerHeight };

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2026, 5, 15, 12, 0, 0) });
  fakeAnimate();
  cutting.atPeak = false;
  reset();
  localStorage.clear();
  sessionStorage.clear();
  delete document.documentElement.dataset.framing;
  vi.mocked(play).mockClear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, "animate");
  Reflect.deleteProperty(Element.prototype, "getBBox");
  Reflect.deleteProperty(document, "visibilityState");
});

const train = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('[data-part="train"]'),
];
const spring = (): Element => document.querySelector('[data-part="spring"]')!;
const ratioOf = (el: Element): number => Number(el.getAttribute("data-ratio"));
const turnsOf = (el: Element, from: readonly Made[] = made): number[] =>
  from
    .filter((each) => each.el === el)
    .flatMap((each) =>
      each.keys.map((frame) => degreesOf(String(frame.transform))!),
    );

const bar = (): Element | null =>
  document.querySelector('[data-egg="command"]');
const ring = (): Element | null => document.querySelector('[data-egg="ring"]');
const callout = (): Element | null =>
  document.querySelector('[data-egg="callout"]');
const notice = (): Element | null =>
  document.querySelector('[data-word="NOTICE"]');
const cell = (id: string): HTMLElement =>
  document.querySelector<HTMLElement>(`[data-cell="${id}"]`)!;
const value = (id: string): string =>
  cell(id).querySelector("[data-value]")!.textContent ?? "";
const hubText = (): string =>
  [...document.querySelectorAll('[data-part="hub"] [data-glyph]')]
    .map((glyph) => glyph.textContent)
    .join("");

function wait(ms: number): void {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function run(text: string): void {
  const input = screen.getByLabelText("Command");
  fireEvent.change(input, { target: { value: text } });
  fireEvent.submit(input.closest("form")!);
}

function history(): string[] {
  return [...document.querySelectorAll('[data-part="command"] li')].map(
    (line) => line.textContent ?? "",
  );
}

function aimStain(): void {
  vi.spyOn(ring()!, "getBoundingClientRect").mockReturnValue({
    left: 300,
    top: 300,
    right: 580,
    bottom: 580,
    width: 280,
    height: 280,
    x: 300,
    y: 300,
    toJSON: () => ({}),
  });
}

function clickStain(
  target: Element = document.querySelector('[data-detail="A"]')!,
): void {
  aimStain();
  fireEvent.click(target, { clientX: 400, clientY: 400 });
}

function tap(count: number, every: number): void {
  const body = pawl().querySelector("path")!;
  for (let at = 0; at < count; at += 1) {
    fireEvent.click(body);
    if (at < count - 1) wait(every);
  }
}

const KONAMI = [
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
];

function konami(): void {
  for (const name of KONAMI) key(name);
}

const triggers: readonly {
  name: string;
  go: () => void;
  started: () => boolean;
}[] = [
  {
    name: "Ctrl+9",
    go: () => key("9", { ctrlKey: true }),
    started: () => bar() !== null,
  },
  {
    name: "a typed command word",
    go: () => typed("help"),
    started: () => bar() !== null,
  },
  {
    name: "a drag on the wheel",
    go: () => {
      aim();
      drag(-90, -60, 7.5);
    },
    started: () => ofId("egg-wheel").length > 0,
  },
  {
    name: "seven taps on the pawl",
    go: () => tap(7, 200),
    started: () => notice() !== null,
  },
  {
    name: "three idle minutes",
    go: () => wait(3 * MINUTE),
    started: () => ring() !== null,
  },
  {
    name: "a click on PROJ",
    go: () => fireEvent.click(cell("proj")),
    started: () => ofId("egg-proj").length > 0,
  },
  {
    name: "the Konami code",
    go: konami,
    started: () => ofId("egg-spin").length > 0,
  },
];

describe("every trigger", () => {
  for (const { name, go, started } of triggers) {
    it(`starts ${name} when the page is free`, () => {
      mount();
      go();
      expect(started()).toBe(true);
    });

    it(`ignores ${name} while a sign-in step animates`, () => {
      mount();
      state.busy = true;
      go();
      expect(started()).toBe(false);
    });

    it(`ignores ${name} while a field has focus`, () => {
      mount();
      state.field = true;
      go();
      expect(started()).toBe(false);
    });
  }

  it("ignores them while the person types in a real field", () => {
    mount({ fieldFocused: undefined });
    screen.getByLabelText("Email").focus();
    key("9", { ctrlKey: true });
    typed("help");
    konami();
    expect(bar()).toBeNull();
    expect(ofId("egg-spin")).toHaveLength(0);
  });
});

describe("every egg's motion", () => {
  it("animates only transform and opacity, once, through the helpers", () => {
    mount();
    aim();
    key("9", { ctrlKey: true });
    run("regen");
    run("z e");
    key("Escape");
    drag(-90, -90 + 5 * 15, 7.5);
    drag(-90, -120, 5);
    tap(7, 100);
    wait(4000);
    fireEvent.click(cell("proj"));
    wait(3 * MINUTE);
    konami();
    expect(made.length).toBeGreaterThan(40);
    for (const each of made) {
      expect(each.opts.iterations ?? 1).toBe(1);
      const props = new Set(each.keys.flatMap((frame) => Object.keys(frame)));
      props.delete("offset");
      props.delete("easing");
      expect(
        [...props].every((name) => ["transform", "opacity"].includes(name)),
      ).toBe(true);
    }
    expect(new Set(made.map((each) => each.id())).size).toBeGreaterThan(8);
  });
});

describe("E1 · the command line", () => {
  it("opens on Ctrl+9, slides up, and takes focus", () => {
    mount();
    key("9", { ctrlKey: true });
    expect(bar()).not.toBeNull();
    expect(screen.getByLabelText("Command")).toHaveFocus();
    const slide = ofId("egg-bar")[0]!;
    expect(slide.keys).toEqual([
      { transform: "translateY(100%)" },
      { transform: "translateY(0)" },
    ]);
    expect(slide.opts).toMatchObject({
      duration: 200,
      easing: EASE.out,
      iterations: 1,
    });
  });

  it("blinks the caret inside one animation of six seconds, then leaves it solid", () => {
    mount();
    key("9", { ctrlKey: true });
    const blink = ofId("egg-caret")[0]!;
    expect(blink.opts).toMatchObject({ duration: 6000, iterations: 1 });
    expect(new Set(blink.keys.map((frame) => frame.opacity))).toEqual(
      new Set([0, 1]),
    );
    expect(blink.keys.at(0)!.offset).toBe(0);
    expect(blink.keys.at(-1)!.offset).toBe(1);
    expect(blink.keys.every((frame) => frame.transform === undefined)).toBe(
      true,
    );
  });

  it("closes on Esc, sliding down, and again on Ctrl+9", () => {
    mount();
    key("9", { ctrlKey: true });
    key("Escape");
    const down = ofId("egg-bar").at(-1)!;
    expect(down.keys[1]).toEqual({ transform: "translateY(100%)" });
    expect(down.opts.duration).toBe(160);
    down.finish();
    expect(bar()).toBeNull();
    key("9", { ctrlKey: true });
    expect(bar()).not.toBeNull();
    key("9", { ctrlKey: true });
    ofId("egg-bar").at(-1)!.finish();
    expect(bar()).toBeNull();
  });

  it("keeps Esc from also stepping back", () => {
    mount();
    key("9", { ctrlKey: true });
    const esc = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    screen.getByLabelText("Command").dispatchEvent(esc);
    expect(esc.defaultPrevented).toBe(true);
    const idle = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    ofId("egg-bar").at(-1)!.finish();
    document.body.dispatchEvent(idle);
    expect(idle.defaultPrevented).toBe(false);
  });

  it("keeps the last letter of a typed word out of the line", () => {
    mount();
    for (const letter of "hel") key(letter);
    const last = new KeyboardEvent("keydown", {
      key: "p",
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(last);
    expect(last.defaultPrevented).toBe(true);
    const other = new KeyboardEvent("keydown", {
      key: "x",
      bubbles: true,
      cancelable: true,
    });
    document.body.dispatchEvent(other);
    expect(other.defaultPrevented).toBe(false);
  });

  it("opens by a typed command word, already holding it", () => {
    mount();
    typed("regen");
    expect(bar()).not.toBeNull();
    expect(screen.getByLabelText("Command")).toHaveValue("regen");
  });

  it("does not open on a single Z, on letters in no word, or on a stale word", () => {
    mount();
    typed("z");
    typed("hel");
    wait(2000);
    typed("p");
    typed("xyz");
    expect(bar()).toBeNull();
  });

  it("REGEN re-inks every line of the sheet from left to right in 600 ms", () => {
    mount();
    let order = 0;
    Object.defineProperty(Element.prototype, "getBBox", {
      configurable: true,
      value: () => ({ x: (order += 100) }),
    });
    key("9", { ctrlKey: true });
    run("regen");
    const inks = ofId("egg-regen");
    const sheet = document.querySelector("[data-world] svg")!;
    expect(inks).toHaveLength(sheet.children.length - 1);
    expect(inks.map((ink) => ink.el)).not.toContain(sheet.children[0]);
    for (const ink of inks) {
      expect(ink.keys).toEqual([{ opacity: 0.2 }, { opacity: 1 }]);
      expect(ink.opts).toMatchObject({ duration: 200, fill: "both" });
    }
    const delays = inks.map((ink) => Number(ink.opts.delay));
    expect([...delays].sort((a, b) => a - b)).toEqual(delays);
    expect(Math.max(...delays) + 200).toBeLessThanOrEqual(600);
    expect(delays.at(-1)).toBeGreaterThan(delays[0]!);
    expect(history()).toEqual(["Command: regen", "Regenerating model."]);
  });

  it("re-inks the wheel and the pawl once each, and leaves the train and the spring to their parents' fade", () => {
    mount();
    key("9", { ctrlKey: true });
    run("regen");
    for (const part of [wheel(), pawl()]) {
      expect(made.filter((each) => each.el === part)).toHaveLength(1);
    }
    expect(ofId("train")).toHaveLength(0);
    expect(ofId("spring")).toHaveLength(0);
    for (const el of [...train(), spring()]) {
      expect(made.filter((each) => each.el === el)).toHaveLength(0);
    }
  });

  it("Z asks for an option, and E zooms to the whole sheet in 700 ms", () => {
    mount();
    key("9", { ctrlKey: true });
    run("z");
    expect(history()).toEqual([
      "Command: z",
      expect.stringMatching(
        /^ZOOM {2}Specify corner of window.*<real time>:$/u,
      ),
    ]);
    run("e");
    expect(history()[1]).toMatch(/<real time>: e$/u);
    expect(document.documentElement.dataset.framing).toBe("WHOLE");
    const move = made.at(-1)!;
    expect(move.opts).toMatchObject({ duration: 700, easing: EASE.draft });
  });

  it("answers ZOOM E and ZOOM P typed on one line", () => {
    mount();
    key("9", { ctrlKey: true });
    run("ZOOM E");
    expect(document.documentElement.dataset.framing).toBe("WHOLE");
    run("zoom p");
    expect(document.documentElement.dataset.framing).toBe("A");
    run("zoom p");
    expect(history().at(-1)).toBe("No previous view.");
  });

  it("brings the camera back when the line leaves", () => {
    mount();
    key("9", { ctrlKey: true });
    run("z e");
    expect(document.documentElement.dataset.framing).toBe("WHOLE");
    key("Escape");
    expect(document.documentElement.dataset.framing).toBe("A");
  });

  it("answers QUIT and does nothing", () => {
    mount();
    key("9", { ctrlKey: true });
    const before = made.length;
    run("quit");
    expect(history()).toEqual([
      "Command: quit",
      "Really want to discard all changes to drawing? <N>",
    ]);
    expect(made).toHaveLength(before);
    expect(document.documentElement.dataset.framing).toBeUndefined();
    expect(bar()).not.toBeNull();
  });

  it("UNDO takes the last step back, and says when there is none", () => {
    mount();
    key("9", { ctrlKey: true });
    run("undo");
    expect(state.undone).toBe(1);
    expect(history().at(-1)).toBe("UNDO  Back one step.");
    state.canUndo = false;
    run("undo");
    expect(history().at(-1)).toBe("Nothing to undo.");
  });

  it("keeps the line focused after a command moves the page's focus", () => {
    mount();
    key("9", { ctrlKey: true });
    run("undo");
    screen.getByRole("button", { name: "Email me a code" }).focus();
    wait(0);
    expect(screen.getByLabelText("Command")).toHaveFocus();
  });

  it("hands focus back to what had it when the line closes", () => {
    mount();
    const button = screen.getByRole("button", { name: "Email me a code" });
    button.focus();
    key("9", { ctrlKey: true });
    expect(button).not.toHaveFocus();
    key("Escape");
    expect(button).toHaveFocus();
  });

  it("HELP lists the commands, and an unknown word says so", () => {
    mount();
    key("9", { ctrlKey: true });
    run("help");
    expect(history().at(-1)).toBe(
      "Commands: Z or ZOOM (then E or P), REGEN, UNDO, LINE, QUIT, HELP.",
    );
    run("circle");
    expect(history().at(-1)).toBe('Unknown command "CIRCLE". Type HELP.');
  });

  it("cancels a command while a step runs", () => {
    mount();
    key("9", { ctrlKey: true });
    state.busy = true;
    run("regen");
    expect(history()).toEqual(["Command: regen", "** Command cancelled **"]);
    expect(ofId("egg-regen")).toHaveLength(0);
  });

  it("LINE draws a line from two clicks, in memory only, and swallows those clicks", () => {
    mount();
    const sheet = document.querySelector("[data-world]")!;
    vi.spyOn(sheet, "getBoundingClientRect").mockReturnValue({
      left: 100,
      top: 50,
      width: 1400,
      height: 1000,
      right: 1500,
      bottom: 1050,
      x: 100,
      y: 50,
      toJSON: () => ({}),
    });
    key("9", { ctrlKey: true });
    const before = [localStorage.length, sessionStorage.length];
    run("line");
    const button = screen.getByRole("button", { name: "Email me a code" });
    fireEvent.click(button, { clientX: 600, clientY: 300 });
    expect(history().at(-1)).toBe("LINE  Specify next point:");
    expect(document.querySelector('[data-egg="lines"] line')).toBeNull();
    fireEvent.click(button, { clientX: 700, clientY: 400 });
    const line = document.querySelector('[data-egg="lines"] line')!;
    expect(
      ["x1", "y1", "x2", "y2"].map((name) => line.getAttribute(name)),
    ).toEqual(["1000", "500", "1200", "700"]);
    expect(history().at(-1)).toBe("LINE  Line drawn.");
    expect(state.undone).toBe(0);
    fireEvent.click(button);
    expect(state.undone).toBe(100);
    expect([localStorage.length, sessionStorage.length]).toEqual(before);
  });

  it("LINE reads its clicks against the sheet that is moved, which on a phone is not the world", () => {
    mount();
    const world = document.querySelector("[data-world]")!;
    const sheet = document.querySelector("[data-sheet]")!;
    const box = (left: number, top: number, width: number, height: number) => ({
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      x: left,
      y: top,
      toJSON: () => ({}),
    });
    vi.spyOn(world, "getBoundingClientRect").mockReturnValue(
      box(0, 0, 390, 844),
    );
    vi.spyOn(sheet, "getBoundingClientRect").mockReturnValue(
      box(0, -100, 1176, 840),
    );
    key("9", { ctrlKey: true });
    run("line");
    const button = screen.getByRole("button", { name: "Email me a code" });
    fireEvent.click(button, { clientX: 210, clientY: 152 });
    fireEvent.click(button, { clientX: 252, clientY: 194 });
    const line = document.querySelector('[data-egg="lines"] line')!;
    const [x1, y1, x2, y2] = ["x1", "y1", "x2", "y2"].map((name) =>
      Number(line.getAttribute(name)),
    );
    expect([x1, y1, x2, y2].map((value) => Math.round(value!))).toEqual([
      500, 600, 600, 700,
    ]);
  });

  it("lets Esc cancel a LINE before it closes the line", () => {
    mount();
    key("9", { ctrlKey: true });
    run("line");
    key("Escape");
    expect(history().at(-1)).toBe("*Cancel*");
    expect(bar()).not.toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    expect(state.undone).toBe(100);
  });

  it("lets go of LINE when the line closes, so the sheet clicks again", () => {
    mount();
    key("9", { ctrlKey: true });
    run("line");
    key("9", { ctrlKey: true });
    ofId("egg-bar").at(-1)!.finish();
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    expect(state.undone).toBe(100);
    key("9", { ctrlKey: true });
    expect(history().at(-1)).toBe("*Cancel*");
    run("regen");
    expect(ofId("egg-regen").length).toBeGreaterThan(0);
  });

  it("answers a click after LINE and Esc twice, and wakes the other eggs", () => {
    mount();
    key("9", { ctrlKey: true });
    run("line");
    key("Escape");
    key("Escape");
    ofId("egg-bar").at(-1)!.finish();
    typed("help");
    expect(bar()).not.toBeNull();
  });

  it("brings the camera to the framing the view needs when the line closes", () => {
    const shown = mount();
    key("9", { ctrlKey: true });
    run("z e");
    expect(document.documentElement.dataset.framing).toBe("WHOLE");
    state.view = "profile";
    state.framing = "B";
    shown.again();
    key("Escape");
    expect(document.documentElement.dataset.framing).toBe("B");
    const world = document.querySelector("[data-world]");
    expect(made.filter((each) => each.el === world).at(-1)!.keys).toEqual([
      { transform: transformFor("WHOLE", VIEWPORT), offset: 0 },
    ]);
    expect(document.documentElement.dataset.framing).toBe("B");
  });

  it("forgets the views it remembered once the view changes", () => {
    const shown = mount();
    key("9", { ctrlKey: true });
    run("z e");
    state.view = "email";
    shown.again();
    run("zoom p");
    expect(history().at(-1)).toBe("No previous view.");
  });

  it("keeps only the last fifty lines, and scrolls them", () => {
    mount();
    key("9", { ctrlKey: true });
    for (let at = 0; at < 40; at += 1) run("quit");
    expect(history()).toHaveLength(50);
    expect(history().at(-1)).toBe(
      "Really want to discard all changes to drawing? <N>",
    );
    const form = document.querySelector('[data-part="command"]')!;
    expect(form.className).toContain("max-h-[40vh]");
    expect(form.querySelector("ol")!.className).toContain("overflow-y-auto");
  });

  it("keeps its history only while the page lives", () => {
    const first = mount();
    key("9", { ctrlKey: true });
    run("help");
    key("Escape");
    ofId("egg-bar").at(-1)!.finish();
    key("9", { ctrlKey: true });
    expect(history()).toHaveLength(2);
    expect(localStorage.length + sessionStorage.length).toBe(0);
    first.unmount();
    mount();
    key("9", { ctrlKey: true });
    expect(history()).toEqual([]);
  });
});

describe("E2 · turning the wheel by hand", () => {
  it("snaps one tooth at a time, with a click, only past half a tooth", () => {
    mount();
    aim();
    drag(-90, -90 + 7, 7);
    expect(ofId("egg-wheel")).toHaveLength(0);
    drag(-90, -90 + 7.5, 7.5);
    const snaps = ofId("egg-wheel");
    expect(snaps).toHaveLength(1);
    expect(snaps[0]!.keys.map((frame) => frame.transform)).toEqual([
      "rotate(0deg)",
      "rotate(15deg)",
    ]);
    expect(snaps[0]!.opts).toMatchObject({ duration: 80, easing: EASE.click });
    const fall = ofId("egg-wheel-fall")[0]!;
    const landing = Number(fall.opts.delay) + Number(fall.opts.duration);
    wait(landing - 1);
    expect(vi.mocked(play)).not.toHaveBeenCalledWith("click");
    wait(1);
    expect(vi.mocked(play)).toHaveBeenCalledWith("click");
    expect(hubText()).toBe("TEETH1/24");
    expect(wheel().getAttribute("data-angle")).toBe("15");
  });

  it("turns the train with the wheel: every follower by its ratio, on the wheel's span and easing", () => {
    mount();
    aim();
    drag(-90, -90 + 7.5, 7.5);
    const [snap] = ofId("egg-wheel");
    expect(train()).toHaveLength(4);
    const turning = made.filter((each) => each.opts.composite !== "add");
    expect(turning.filter((each) => each.id() === "train")).toHaveLength(4);
    for (const el of train()) {
      const [step, ...more] = turning.filter((each) => each.el === el);
      expect(more).toEqual([]);
      expect(step!.id()).toBe("train");
      expect(step!.opts).toEqual(snap!.opts);
      const [from, to] = turnsOf(el, turning);
      expect(from).toBeCloseTo(0, 9);
      expect(to).toBeCloseTo(ratioOf(el) * 15, 9);
    }
  });

  it("knocks the train back with the wheel when the finger turns the wrong way", () => {
    mount();
    aim();
    const target = wheel().querySelector("path")!;
    fireEvent.pointerDown(target, { button: 0, ...at(-90) });
    fireEvent.pointerMove(document, at(-90 + 15));
    fireEvent.pointerMove(document, at(-90 + 11));
    fireEvent.pointerUp(document);
    const [, knock] = ofId("egg-wheel");
    const [from, to] = knock!.keys.map((frame) =>
      degreesOf(String(frame.transform)),
    );
    expect(from).toBeCloseTo(15 - BACKLASH_DEG, 9);
    expect(to).toBe(15);
    for (const el of train()) {
      const [back, home] = turnsOf(el).slice(-2);
      expect(back).toBeCloseTo(ratioOf(el) * (15 - BACKLASH_DEG), 9);
      expect(home).toBeCloseTo(ratioOf(el) * 15, 9);
    }
  });

  it("follows one finger, and lets go of the page when it unmounts mid-drag", () => {
    const shown = mount();
    aim();
    const target = wheel().querySelector("path")!;
    fireEvent.pointerDown(target, { button: 0, pointerId: 1, ...at(-90) });
    fireEvent.pointerDown(target, { button: 0, pointerId: 2, ...at(0) });
    fireEvent.pointerMove(document, { pointerId: 2, ...at(40) });
    expect(ofId("egg-wheel")).toHaveLength(0);
    fireEvent.pointerMove(document, { pointerId: 1, ...at(-90 + 15) });
    expect(ofId("egg-wheel")).toHaveLength(1);
    fireEvent.pointerUp(document, { pointerId: 2 });
    fireEvent.pointerMove(document, { pointerId: 1, ...at(-90 + 30) });
    expect(ofId("egg-wheel")).toHaveLength(2);
    const spy = vi.spyOn(document, "removeEventListener");
    shown.unmount();
    expect(spy.mock.calls.map(([name]) => name)).toEqual(
      expect.arrayContaining(["pointermove", "pointerup", "pointercancel"]),
    );
  });

  it("keeps the wheel from panning under a finger", () => {
    mount();
    expect((wheel() as SVGElement).style.touchAction).toBe("none");
  });

  it("counts the teeth on the hub and hands it back", () => {
    mount();
    aim();
    drag(-90, -90 + 17 * 15, 7.5);
    expect(hubText()).toBe("TEETH17/24");
    expect(ofId("egg-wheel")).toHaveLength(17);
    wait(2500);
    expect(hubText()).toBe("TOOTH01/03");
  });

  it("bumps REV after 24 teeth, stamps it, and keeps it on the device", () => {
    mount();
    aim();
    expect(value("rev")).toBe("A · 3ff810f");
    drag(-90, 270, 7.5);
    expect(ofId("egg-wheel")).toHaveLength(24);
    expect(wheel().getAttribute("data-angle")).toBe("360");
    expect(localStorage.getItem("pawl.rev")).toBe("B");
    expect(value("rev")).toBe("B · 3ff810f");
    const stamp = ofId("egg-stamp");
    expect(stamp).toHaveLength(1);
    expect(stamp[0]!.opts).toMatchObject({ duration: 220, easing: EASE.click });
    expect(vi.mocked(play)).toHaveBeenCalledWith("thud");
    expect(hubText()).toBe("TEETH24/24");
    drag(-90, -90 + 7.5, 7.5);
    expect(hubText()).toBe("TEETH1/24");
    expect(localStorage.getItem("pawl.rev")).toBe("B");
  });

  it("starts from the stored letter and steps past Z", () => {
    localStorage.setItem("pawl.rev", "Z");
    mount();
    aim();
    expect(value("rev")).toBe("Z · 3ff810f");
    drag(-90, 270, 7.5);
    expect(localStorage.getItem("pawl.rev")).toBe("AA");
  });

  it("keeps the sound switch and the revision apart", () => {
    mount();
    const rev = cell("rev");
    expect(rev.tagName).toBe("BUTTON");
    expect(rev).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(rev);
    expect(rev).toHaveAttribute("aria-pressed", "true");
    expect(localStorage.getItem("pawl.sound")).toBe("on");
    expect(localStorage.getItem("pawl.rev")).toBeNull();
    fireEvent.click(rev);
    expect(localStorage.getItem("pawl.sound")).toBeNull();
  });

  it("reads the revision from storage, and ignores a bad value", () => {
    localStorage.setItem("pawl.rev", "not a letter");
    mount();
    expect(value("rev")).toBe("A · 3ff810f");
  });
});

describe("E2 · the pawl rides each tooth and drops back", () => {
  it("rides each tooth to the tip and no higher, falls into every gap and seats again, for three turns", () => {
    mount();
    aim();
    cutting.atPeak = true;
    drag(-90, -90 + 72 * 15, 7.5);
    expect(ofId("egg-wheel")).toHaveLength(72);
    const rides = ofId("egg-wheel-ride");
    const falls = ofId("egg-wheel-fall");
    expect(rides).toHaveLength(72);
    expect(falls).toHaveLength(72);
    const leaf = ratioOf(spring());
    const sags = made.filter((each) => each.el === spring());
    expect(sags).toHaveLength(144);
    for (const [one, top] of [
      [rides, NOSE_CLEAR],
      [falls, NOSE_CLEAR],
      [sags, NOSE_CLEAR * leaf],
    ] as const) {
      for (const each of one) {
        const turns = each.keys.map((frame) =>
          degreesOf(String(frame.transform))!,
        );
        expect(Math.max(...turns)).toBeCloseTo(top, 9);
        for (const turn of turns) {
          expect(turn).toBeGreaterThanOrEqual(-1e-9);
          expect(turn).toBeLessThanOrEqual(top + 1e-9);
        }
      }
    }
    for (const fall of falls) {
      expect(degreesOf(String(fall.keys.at(-1)!.transform))).toBeCloseTo(0, 9);
    }
    expect(restAngle(pawl())).toBe(0);
  });

  it("leaves the pawl and the spring alone while a lifted pawl lets the wheel run", () => {
    mount();
    aim();
    cutting.atPeak = true;
    setAngle(pawl(), 24);
    made.length = 0;
    drag(-90, -90 + 72 * 15, 7.5);
    expect(made.filter((each) => each.el === pawl())).toHaveLength(0);
    expect(made.filter((each) => each.el === spring())).toHaveLength(0);
    expect(degreesOf((pawl() as HTMLElement).style.transform)).toBe(24);
    expect(restAngle(wheel())).toBeCloseTo(72 * 15, 6);
  });
});

describe("E3 · turning it backwards", () => {
  it("gives only the backlash and knocks back to the same angle, the pawl riding nothing", () => {
    mount();
    aim();
    const home = restAngle(wheel());
    drag(-90, -120, 5);
    const knocks = ofId("egg-wheel");
    expect(knocks).toHaveLength(1);
    const [from, to] = knocks[0]!.keys.map((frame) =>
      degreesOf(String(frame.transform)),
    );
    expect(from).toBeCloseTo(-BACKLASH_DEG, 9);
    expect(to).toBe(0);
    expect(knocks[0]!.opts).toMatchObject({ duration: 120, easing: EASE.in });
    expect(restAngle(wheel())).toBe(home);
    expect(made.filter((each) => each.el === pawl())).toHaveLength(0);
    expect(hubText()).toBe("TEETHNO");
  });

  it("never drives a locking face into the pawl, however far the finger pulls back", () => {
    mount();
    aim();
    drag(-90, -180, 5);
    const knocks = ofId("egg-wheel");
    expect(knocks).toHaveLength(1);
    const worst = worstPose(
      made,
      { wheel: wheel(), pawl: pawl() },
      { wheel: 0, pawl: 0 },
    );
    expect(worst.overlap, JSON.stringify(worst)).toBeLessThanOrEqual(0.25);
  });

  it("stops at the face of the tooth behind when the wheel stands between seats", () => {
    mount();
    aim();
    setAngle(wheel(), 2.5);
    drag(-90, -120, 5);
    const [from, to] = ofId("egg-wheel")[0]!.keys.map((frame) =>
      degreesOf(String(frame.transform)),
    );
    expect(from).toBeCloseTo(2.5 - Math.min(2.5 + BACKLASH_DEG, 3), 9);
    expect(to).toBe(2.5);
  });

  it("says its line once per page, and takes it away after 2.5 s", () => {
    mount();
    aim();
    drag(-90, -120, 5);
    expect(callout()).toHaveTextContent("That is what a pawl is for.");
    expect(ofId("egg-callout")[0]!.opts).toMatchObject({ duration: 160 });
    wait(2500);
    const out = ofId("egg-callout").at(-1)!;
    expect(out.keys).toEqual([{ opacity: 1 }, { opacity: 0 }]);
    out.finish();
    expect(callout()).toBeNull();
    wait(1000);
    drag(-90, -120, 5);
    expect(ofId("egg-wheel")).toHaveLength(2);
    expect(callout()).toBeNull();
  });

  it("does not turn the wheel the other way after a clockwise tooth", () => {
    mount();
    aim();
    const target = wheel().querySelector("path")!;
    fireEvent.pointerDown(target, { button: 0, clientX: 500, clientY: 400 });
    fireEvent.pointerMove(document, { clientX: 520, clientY: 400 });
    fireEvent.pointerMove(document, { clientX: 500, clientY: 400 });
    fireEvent.pointerUp(document);
    expect(wheel().getAttribute("data-angle")).toBe("15");
  });
});

describe("E3 · a lifted pawl leaves the wheel free", () => {
  it("refuses a drag while the pawl is still rising, then lets the wheel run", () => {
    mount({ busy: stepping, open: () => true });
    aim();
    raise(
      sceneOf(document.querySelector("[data-camera]")!, "methods", "methods"),
    );
    expect(restAngle(pawl())).toBeGreaterThan(NOSE_CLEAR);
    expect(stepping()).toBe(true);
    const home = restAngle(wheel());
    made.length = 0;
    drag(-90, -50, 5);
    expect(restAngle(wheel())).toBe(home);
    expect(made.filter((each) => each.el === wheel())).toHaveLength(0);
    for (let guard = 0; stepping() && guard < 200; guard += 1) wait(500);
    expect(stepping()).toBe(false);
    drag(-90, -50, 5);
    expect(restAngle(wheel())).toBeCloseTo(home + 40, 9);
  });

  const fling = (by: number, every: number, rest = 0): void => {
    fireEvent.pointerDown(wheel().querySelector("path")!, {
      button: 0,
      ...at(-90),
    });
    for (let step = 1; step <= 5; step += 1) {
      wait(every);
      fireEvent.pointerMove(document, at(-90 + step * by));
    }
    wait(rest);
    fireEvent.pointerUp(document);
  };

  it.each([8, -8])(
    "coasts on from a quick flick of %i degrees every 16 ms, the same way, once, and then stands",
    (by) => {
      mount();
      aim();
      lifted();
      fling(by, 16);
      const coast = ofId("egg-coast");
      expect(coast).toHaveLength(1);
      expect(Math.sign(restAngle(wheel()) - 5 * by)).toBe(Math.sign(by));
      expect(coast[0]!.opts).toMatchObject({
        iterations: 1,
        easing: EASE.free,
      });
      expect(Number(coast[0]!.opts.duration)).toBeLessThanOrEqual(
        2 * DUR.coast,
      );
      expect(vi.mocked(play)).toHaveBeenCalledWith("whirr");
    },
  );

  it("stays where a slow hand, or one that stopped first, leaves it", () => {
    mount();
    aim();
    lifted();
    fling(1, 60);
    expect(restAngle(wheel())).toBeCloseTo(5, 9);
    fling(8, 16, 200);
    expect(restAngle(wheel())).toBeCloseTo(45, 9);
    expect(ofId("egg-coast")).toHaveLength(0);
  });

  it("drops and locks the pawl on a tap while signed in, and lifts it on the next", () => {
    mount({ open: () => true });
    aim();
    lifted();
    setAngle(wheel(), 20);
    const tap = (): void => void fireEvent.click(pawl().querySelector("path")!);
    tap();
    expect(restAngle(pawl())).toBe(0);
    expect(restAngle(wheel())).toBe(15);
    expect(notice()).toBeNull();
    wait(1000);
    drag(-90, -90 - 50, 5);
    expect(restAngle(wheel())).toBe(15);
    tap();
    expect(restAngle(pawl())).toBe(24);
  });

  it("takes the lock tap while exploring, signed in only", () => {
    mount({ open: () => true, exploring: () => true });
    lifted();
    const tap = (): void => void fireEvent.click(pawl().querySelector("path")!);
    tap();
    expect(restAngle(pawl())).toBe(0);
    cleanup();
    mount({ exploring: () => true });
    made.length = 0;
    tap();
    expect(made).toHaveLength(0);
  });

  it("never lets the lock tap past a busy step or the safety catch", () => {
    mount({ open: () => true });
    lifted();
    state.busy = true;
    fireEvent.click(pawl().querySelector("path")!);
    expect(restAngle(pawl())).toBe(24);
  });

  const lifted = (lift = 24): void => {
    setAngle(pawl(), lift);
    made.length = 0;
  };

  it("turns the wheel with the finger, forwards, with no nod, no click and no count", () => {
    mount();
    aim();
    lifted();
    drag(-90, -90 + 40, 5);
    expect(restAngle(wheel())).toBeCloseTo(40, 9);
    expect(ofId("egg-pawl")).toHaveLength(0);
    expect(made.filter((each) => each.el === pawl())).toHaveLength(0);
    expect(vi.mocked(play)).not.toHaveBeenCalled();
    expect(hubText()).toBe("TOOTH01/03");
  });

  it("turns it backwards just as freely, with no stop, no knock and no thunk", () => {
    mount();
    aim();
    lifted();
    drag(-90, -90 - 50, 5);
    expect(restAngle(wheel())).toBeCloseTo(-50, 9);
    expect(ofId("egg-wheel")).toHaveLength(0);
    expect(ofId("egg-pawl")).toHaveLength(0);
    expect(vi.mocked(play)).not.toHaveBeenCalled();
    expect(callout()).toBeNull();
    expect(hubText()).toBe("TOOTH01/03");
  });

  it("takes the train and leaves the spring where the pawl is, both ways", () => {
    mount();
    aim();
    lifted();
    const target = wheel().querySelector("path")!;
    fireEvent.pointerDown(target, { button: 0, ...at(-90) });
    fireEvent.pointerMove(document, at(-90 + 33));
    for (const el of train()) {
      expect(degreesOf(el.style.transform)).toBeCloseTo(ratioOf(el) * 33, 9);
    }
    fireEvent.pointerMove(document, at(-90 - 21));
    fireEvent.pointerUp(document);
    for (const el of train()) {
      expect(degreesOf(el.style.transform)).toBeCloseTo(ratioOf(el) * -21, 9);
    }
    expect(degreesOf((spring() as HTMLElement).style.transform)).toBeCloseTo(
      ratioOf(spring()) * 24,
      9,
    );
  });

  it("lets go of the wheel when the pawl comes down mid-drag, so a pull back never cuts a tooth", () => {
    mount();
    aim();
    lifted();
    const target = wheel().querySelector("path")!;
    fireEvent.pointerDown(target, { button: 0, ...at(-90) });
    fireEvent.pointerMove(document, at(-90 + 30));
    expect(restAngle(wheel())).toBeCloseTo(30, 9);
    setAngle(pawl(), 0);
    fireEvent.pointerMove(document, at(-90 - 50));
    fireEvent.pointerMove(document, at(-90 - 80));
    fireEvent.pointerUp(document);
    expect(restAngle(wheel())).toBeCloseTo(30, 9);
    expect(overlap(restAngle(wheel()), restAngle(pawl()))).toBeLessThanOrEqual(
      0.25,
    );
    expect(ofId("egg-wheel")).toHaveLength(0);
  });

  it("is free once the nose clears the tip circle, and held while it does not", () => {
    mount();
    aim();
    lifted(20);
    drag(-90, -120, 5);
    expect(ofId("egg-wheel")).toHaveLength(0);
    expect(restAngle(wheel())).toBeCloseTo(-30, 9);
    setAngle(wheel(), 0);
    lifted(6);
    drag(-90, -120, 5);
    expect(ofId("egg-wheel")).toHaveLength(1);
    expect(restAngle(wheel())).toBe(0);
  });
});

describe("E4 · spring fatigue", () => {
  it("flicks the pawl 8 degrees and back on every tap", () => {
    mount();
    tap(1, 0);
    const flick = ofId("egg-pawl")[0]!;
    expect(flick.keys.map((frame) => frame.transform)).toEqual([
      "rotate(0deg)",
      "rotate(8deg)",
      "rotate(0deg)",
    ]);
    expect(flick.opts.duration).toBe(120);
    expect(notice()).toBeNull();
  });

  it("sags the pawl and the spring with it, and hangs the NOTICE tag on the seventh tap within 3 s", () => {
    mount();
    tap(7, 400);
    const loose = ofId("egg-pawl").at(-1)!;
    expect(loose.keys.at(-1)).toEqual({ transform: "rotate(5deg)" });
    const sag = made.filter((each) => each.el === spring()).at(-1)!;
    expect(sag.id()).toBe("spring");
    expect(sag.opts).toEqual(loose.opts);
    expect(degreesOf(String(sag.keys.at(-1)!.transform))).toBeCloseTo(
      5 * ratioOf(spring()),
      9,
    );
    expect(ofId("egg-spring")).toHaveLength(0);
    expect(notice()).toHaveTextContent("NOTICE");
    expect(notice()).toHaveTextContent("REPLACE");
    expect(notice()).toHaveTextContent("SIGNED: QA");
    expect(ofId("tag").at(-1)!.opts.duration).toBe(900);
  });

  it("does nothing on a slower seventh", () => {
    mount();
    tap(7, 600);
    expect(ofId("egg-pawl")).toHaveLength(7);
    expect(notice()).toBeNull();
  });

  it("waits for a running step before it snaps back", () => {
    mount();
    tap(7, 100);
    wait(3900);
    state.busy = true;
    wait(100);
    expect(ofId("egg-pawl")).toHaveLength(8);
    wait(1000);
    expect(ofId("egg-pawl")).toHaveLength(8);
    expect(notice()).not.toBeNull();
    state.busy = false;
    wait(250);
    expect(ofId("egg-pawl")).toHaveLength(9);
  });

  it("snaps back with a boing after 4 s and drops the tag", () => {
    mount();
    tap(7, 200);
    wait(3999);
    expect(ofId("egg-pawl")).toHaveLength(8);
    wait(1);
    const snap = made.filter((each) => each.el === spring()).at(-1)!;
    expect(snap.id()).toBe("spring");
    expect(snap.keys.at(-1)!.transform).toBe("rotate(0deg)");
    expect(snap.opts).toMatchObject({ duration: 300 });
    expect(vi.mocked(play)).toHaveBeenCalledWith("boing");
    const drop = ofId("tag").at(-1)!;
    expect(drop.keys[0]!.opacity).toBe(0);
    drop.finish();
    expect(notice()).toBeNull();
    const back = ofId("egg-pawl").at(-1)!;
    expect(back.keys.at(-1)).toEqual({ transform: "rotate(0deg)" });
  });

  it("lets a sign-in step press meanwhile, and counts afresh after the reset", () => {
    mount();
    tap(7, 100);
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }));
    expect(state.undone).toBe(100);
    wait(4000);
    ofId("tag").at(-1)!.finish();
    tap(7, 100);
    expect(ofId("egg-pawl")).toHaveLength(17);
  });
});

describe("E5 · the coffee ring", () => {
  it("soaks in under the forms after 3 idle minutes, in 2 s", () => {
    mount();
    wait(3 * MINUTE - 1);
    expect(ring()).toBeNull();
    wait(1);
    expect(ring()).not.toBeNull();
    expect(ring()).toHaveStyle({ left: "1960px", top: "608px" });
    const soak = ofId("egg-ring")[0]!;
    expect(soak.keys).toEqual([{ opacity: 0 }, { opacity: 1 }]);
    expect(soak.opts).toMatchObject({ duration: 2000, easing: EASE.out });
    const forms = document.querySelector('[data-detail="A"]')!;
    expect(
      ring()!.compareDocumentPosition(forms) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("sits near detail B when the camera is there", () => {
    mount();
    document.documentElement.dataset.framing = "B";
    wait(3 * MINUTE);
    expect(ring()).toHaveStyle({ left: "1960px", top: "1388px" });
  });

  it("sits near detail B at the safety catch's framing too", () => {
    mount();
    document.documentElement.dataset.framing = "LOCK";
    wait(3 * MINUTE);
    expect(ring()).toHaveStyle({ left: "1960px", top: "1388px" });
  });

  it("waits for three minutes with no input", () => {
    mount();
    wait(2 * MINUTE + 50_000);
    fireEvent.pointerMove(document);
    wait(2 * MINUTE + 50_000);
    expect(ring()).toBeNull();
    fireEvent.keyDown(document.body, { key: "Shift" });
    wait(3 * MINUTE);
    expect(ring()).not.toBeNull();
  });

  it("stops counting while the tab is hidden", () => {
    mount();
    const visibility = (next: string): void => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => next,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    };
    wait(2 * MINUTE);
    visibility("hidden");
    wait(30 * MINUTE);
    expect(ring()).toBeNull();
    visibility("visible");
    wait(MINUTE - 1);
    expect(ring()).toBeNull();
    wait(1);
    expect(ring()).not.toBeNull();
  });

  it("waits another three minutes when a field has focus at the time", () => {
    mount();
    state.field = true;
    wait(3 * MINUTE);
    expect(ring()).toBeNull();
    state.field = false;
    wait(3 * MINUTE - 1);
    expect(ring()).toBeNull();
    wait(1);
    expect(ring()).not.toBeNull();
  });

  it("wipes on a click, and comes back at most once", () => {
    mount();
    wait(3 * MINUTE);
    clickStain();
    const wipe = ofId("egg-ring").at(-1)!;
    expect(wipe.keys).toEqual([
      { transform: "scale(1)", opacity: 1 },
      { transform: "scale(.9)", opacity: 0 },
    ]);
    expect(wipe.opts).toMatchObject({ duration: 260 });
    wipe.finish();
    expect(ring()).toBeNull();
    wait(3 * MINUTE);
    expect(ring()).not.toBeNull();
    clickStain();
    ofId("egg-ring").at(-1)!.finish();
    expect(ring()).toBeNull();
    wait(30 * MINUTE);
    expect(ring()).toBeNull();
  });

  it("wipes through the form it lies under, but never from a control or from beside it", () => {
    mount();
    wait(3 * MINUTE);
    aimStain();
    const detail = document.querySelector('[data-detail="A"]')!;
    fireEvent.click(detail, { clientX: 100, clientY: 100 });
    fireEvent.click(screen.getByRole("button", { name: "Email me a code" }), {
      clientX: 400,
      clientY: 400,
    });
    fireEvent.click(screen.getByLabelText("Email"), {
      clientX: 400,
      clientY: 400,
    });
    expect(ofId("egg-ring")).toHaveLength(1);
    fireEvent.click(detail, { clientX: 400, clientY: 400 });
    expect(ofId("egg-ring")).toHaveLength(2);
    expect(ofId("egg-ring").at(-1)!.opts).toMatchObject({ duration: 260 });
  });

  it("does not run a timer once nobody is watching", () => {
    const shown = mount();
    shown.unmount();
    wait(10 * MINUTE);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("E6 · flipping the projection", () => {
  it("moves VIEW X across behind the wheel and swaps the symbol, then back", () => {
    mount();
    expect(value("proj")).toBe("⊕◁");
    fireEvent.click(cell("proj"));
    expect(value("proj")).toBe("◁⊕");
    const slide = ofId("egg-proj")[0]!;
    expect(slide.el).toHaveAttribute("data-part", "edge-view");
    expect(slide.keys.at(-1)).toEqual({
      transform: "translateX(-900px)",
      opacity: 1,
    });
    expect(slide.keys.some((frame) => frame.opacity === 0.2)).toBe(true);
    expect(slide.opts).toMatchObject({ duration: 400, easing: EASE.draft });
    fireEvent.click(cell("proj"));
    expect(value("proj")).toBe("⊕◁");
    expect(ofId("egg-proj")[2]!.keys.at(-1)).toEqual({
      transform: "translateX(0px)",
      opacity: 1,
    });
  });

  it("hops the projection lines to View X's other side as it crosses, and back", () => {
    mount();
    fireEvent.click(cell("proj"));
    const [slide, lines] = ofId("egg-proj");
    const hop = `translateX(${EDGE_VIEW.projection.across}px)`;
    expect(lines!.el).toHaveAttribute("data-projection");
    expect(slide!.el.contains(lines!.el)).toBe(true);
    expect(lines!.keys.at(-1)).toEqual({ transform: hop });
    expect(lines!.opts).toMatchObject({ duration: 400, easing: EASE.draft });
    fireEvent.click(cell("proj"));
    const back = ofId("egg-proj")[3]!;
    expect(back.el).toBe(lines!.el);
    expect(back.keys.at(-1)).toEqual({ transform: "translateX(0px)" });
  });

  it("draws the edge view before the wheel, so it slides behind it", () => {
    mount();
    const sheet = document.querySelector("[data-world] svg")!;
    const kids = [...sheet.children];
    expect(
      kids.indexOf(sheet.querySelector('[data-part="edge-view"]')!),
    ).toBeLessThan(kids.indexOf(wheel()));
  });

  it("is a tab stop, named for the projection it shows, and flips from the keyboard", () => {
    mount();
    expect(cell("proj")).not.toHaveAttribute("tabindex");
    expect(cell("proj")).toHaveAccessibleName(
      "PROJ ⊕◁, third-angle projection",
    );
    cell("proj").focus();
    expect(cell("proj")).toHaveFocus();
    fireEvent.click(cell("proj"));
    expect(cell("proj")).toHaveAccessibleName(
      "PROJ ◁⊕, first-angle projection",
    );
    expect(ofId("egg-proj")).toHaveLength(2);
  });

  it("names REV by what it shows and what it switches, with no block inside", () => {
    mount();
    expect(cell("rev")).toHaveAccessibleName("REV A · 3ff810f, sound");
    expect(cell("rev").textContent).toContain("REV");
    expect(cell("rev").textContent).toContain("A · 3ff810f");
    expect(cell("rev").querySelector("div")).toBeNull();
    expect(cell("proj").querySelector("div")).toBeNull();
  });
});

describe("E7 · the Konami code", () => {
  it("lifts the pawl, spins the wheel back two turns, and drops the pawl", () => {
    mount();
    konami();
    const spin = ofId("egg-spin");
    expect(spin).toHaveLength(1);
    expect(spin[0]!.el).toBe(wheel());
    expect(spin[0]!.keys.map((frame) => frame.transform)).toEqual([
      "rotate(0deg)",
      "rotate(-720deg)",
    ]);
    expect(spin[0]!.opts).toMatchObject({
      delay: 200,
      duration: 1400,
      easing: EASE.spin,
      iterations: 1,
    });
    const [lift, drop] = ofId("egg-pawl");
    expect(lift!.keys.map((frame) => frame.transform)).toEqual([
      "rotate(0deg)",
      "rotate(28deg)",
    ]);
    expect(lift!.opts).toMatchObject({ delay: 0, duration: 200 });
    expect(drop!.keys.map((frame) => frame.transform)).toEqual([
      "rotate(28deg)",
      "rotate(0deg)",
    ]);
    expect(drop!.opts).toMatchObject({ delay: 1600, duration: 60 });
  });

  it("only spins the wheel when the pawl is up already", () => {
    mount();
    setAngle(pawl(), 24);
    made.length = 0;
    konami();
    expect(ofId("egg-pawl")).toHaveLength(0);
    expect(ofId("egg-spin")).toHaveLength(1);
    expect(restAngle(wheel())).toBe(-720);
    expect(restAngle(pawl())).toBe(24);
  });

  it("whirrs with the spin and clicks the loudest at the end", () => {
    mount();
    konami();
    expect(vi.mocked(play)).not.toHaveBeenCalled();
    wait(200);
    expect(vi.mocked(play)).toHaveBeenCalledWith("whirr");
    wait(1400);
    expect(vi.mocked(play)).toHaveBeenCalledWith("thud");
    expect(vi.mocked(play)).not.toHaveBeenCalledWith("click");
    wait(60);
    expect(vi.mocked(play)).toHaveBeenCalledWith("click");
  });

  it("leaves the wheel's tooth where it was", () => {
    mount();
    wheel().setAttribute("data-angle", "30");
    (wheel() as HTMLElement).style.transform = "rotate(30deg)";
    konami();
    const spin = ofId("egg-spin")[0]!;
    expect(spin.keys.map((frame) => frame.transform)).toEqual([
      "rotate(30deg)",
      "rotate(-690deg)",
    ]);
    spin.finish();
    expect(restAngle(wheel())).toBe(30);
    expect((wheel() as HTMLElement).style.transform).toBe("rotate(30deg)");
  });

  it("works once per page", () => {
    mount();
    konami();
    wait(3000);
    konami();
    expect(ofId("egg-spin")).toHaveLength(1);
  });

  it("keeps the arrows of the second half from turning tabs", () => {
    mount();
    const arrows = KONAMI.slice(0, 8).map((name) => {
      const event = new KeyboardEvent("keydown", {
        key: name,
        bubbles: true,
        cancelable: true,
      });
      document.body.dispatchEvent(event);
      return event.defaultPrevented;
    });
    expect(arrows).toEqual([
      false,
      false,
      false,
      false,
      true,
      true,
      true,
      true,
    ]);
  });

  it("needs the whole code in order", () => {
    mount();
    for (const name of [...KONAMI.slice(0, 9), "x"]) key(name);
    key("a");
    expect(ofId("egg-spin")).toHaveLength(0);
  });
});

describe("E8 · 1 April", () => {
  it("is 1 April by the clock on the person's own wall", () => {
    expect(isAprilFirst(new Date(2026, 3, 1, 0, 0, 0))).toBe(true);
    expect(isAprilFirst(new Date(2026, 3, 1, 23, 59, 59))).toBe(true);
    expect(isAprilFirst(new Date(2026, 2, 31, 23, 59, 59))).toBe(false);
    expect(isAprilFirst(new Date(2026, 3, 2, 0, 0, 0))).toBe(false);
    expect(isAprilFirst(new Date(2026, 4, 1, 12))).toBe(false);
  });

  it("reads NTS and tilts the sheet on that day", () => {
    vi.setSystemTime(new Date(2026, 3, 1, 9, 30));
    mount();
    expect(value("scale")).toBe("NTS");
    expect(document.querySelector("[data-camera]")).toHaveAttribute(
      "data-april",
    );
  });

  it("leaves the sheet alone on any other day", () => {
    vi.setSystemTime(new Date(2026, 3, 2, 9, 30));
    mount();
    expect(value("scale")).toBe("1 : 1");
    expect(document.querySelector("[data-camera]")).not.toHaveAttribute(
      "data-april",
    );
  });

  it("takes the tilt away when the page goes", () => {
    vi.setSystemTime(new Date(2026, 3, 1, 9, 30));
    const shown = mount();
    const camera = document.querySelector("[data-camera]")!;
    shown.unmount();
    expect(camera).not.toHaveAttribute("data-april");
  });
});
