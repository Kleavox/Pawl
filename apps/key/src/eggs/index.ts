import type { Framing, TitleBlockProps } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { bar, flip, framingOf, sound, type MotionParts } from "../motion/parts";
import { soundOn, toggleSound } from "../sound";
import { isAprilFirst, NOT_TO_SCALE } from "./april";
import { spotOf, installCoffee, type Coffee, type Spot } from "./coffee";
import {
  createDrawing,
  createPrompt,
  installCommandKeys,
  type Drawing,
  type Line,
  type Prompt,
} from "./command-line";
import { installFatigue } from "./fatigue";
import { armedBy, fieldFocused, type Env } from "./gate";
import { installKonami } from "./konami";
import { flipView } from "./projection";
import { keepLetter, readLetter, revisionOf, successor } from "./rev";
import { installWheelDrag, TEETH, type Hand } from "./wheel-drag";

export interface EggOptions {
  view: string;
  pose: () => Framing;
  busy: () => boolean;
  exploring?: () => boolean;
  open?: () => boolean;
  fieldFocused?: () => boolean;
  undo: () => boolean;
}

interface EggHub {
  view: string;
  top: string;
  bottom: string;
}

export interface Eggs {
  titleBlock: Pick<
    TitleBlockProps,
    "rev" | "scale" | "proj" | "sound" | "onProj" | "onRev"
  >;
  hub: EggHub | null;
  bar: {
    open: boolean;
    history: readonly string[];
    value: string;
    onChange: (value: string) => void;
    onSubmit: (value: string) => void;
  };
  ring: { spot: Spot | null; onWipe: () => void };
  marks: { notice: boolean; callout: boolean; lines: readonly Line[] };
}

interface Memory {
  letter: string;
  first: boolean;
  open: boolean;
  said: boolean;
  stamp: boolean;
  flip: boolean;
  shown: boolean;
  opener: Element | null;
  prompt: Prompt | null;
  drawing: Drawing | null;
  coffee: Coffee | null;
  timers: ReturnType<typeof setTimeout>[];
  hubTimer: ReturnType<typeof setTimeout> | undefined;
}

const FIRST_ANGLE = "◁⊕";

export function useEggs(
  parts: () => MotionParts | null,
  options: EggOptions,
): Eggs {
  const latest = useRef({ parts, options });
  latest.current = { parts, options };
  const memory = useRef<Memory>({
    letter: "A",
    first: false,
    open: false,
    said: false,
    stamp: false,
    flip: false,
    shown: false,
    opener: null,
    prompt: null,
    drawing: null,
    coffee: null,
    timers: [],
    hubTimer: undefined,
  });
  const [letter, setLetter] = useState("A");
  const [sounding, setSounding] = useState(false);
  const [first, setFirst] = useState(false);
  const [april, setApril] = useState(false);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");
  const [history, setHistory] = useState<readonly string[]>([]);
  const [spot, setSpot] = useState<Spot | null>(null);
  const [notice, setNotice] = useState(false);
  const [callout, setCallout] = useState(false);
  const [hub, setHub] = useState<EggHub | null>(null);
  const [lines, setLines] = useState<readonly Line[]>([]);

  const env = useMemo<Env>(() => {
    const exploring = (): boolean =>
      latest.current.options.exploring?.() === true;
    const turnable = (): boolean => {
      const { busy, fieldFocused: focused = fieldFocused } =
        latest.current.options;
      return !busy() && !focused() && memory.current.drawing?.active() !== true;
    };
    return {
      parts: () => latest.current.parts(),
      allowed: () => !exploring() && turnable(),
      turnable,
      busy: () => exploring() || latest.current.options.busy(),
      open: () => latest.current.options.open?.() === true,
    };
  }, []);

  const press = useRef<ReturnType<typeof armedBy> | null>(null);

  useEffect(() => {
    const now = memory.current;
    now.letter = readLetter();
    setLetter(now.letter);
    setSounding(soundOn());
    const camera = document.querySelector("[data-camera]");
    if (isAprilFirst()) {
      setApril(true);
      camera?.setAttribute("data-april", "");
    }

    const later = (run: () => void, ms: number): void => {
      now.timers.push(setTimeout(run, ms));
    };

    const showHub = (bottom: string): void => {
      if (!now.shown) now.flip = true;
      now.shown = true;
      setHub({ view: latest.current.options.view, top: "TEETH", bottom });
      clearTimeout(now.hubTimer);
      now.hubTimer = setTimeout(() => {
        now.shown = false;
        now.flip = true;
        setHub(null);
      }, BAR.hand.hold);
    };

    const hand: Hand = {
      count: (teeth) => showHub(`${teeth}/${TEETH}`),
      no: () => {
        showHub("NO");
        if (now.said) return;
        now.said = true;
        setCallout(true);
        later(() => setCallout(false), BAR.hand.hold);
      },
      turn: () => {
        now.letter = successor(now.letter);
        keepLetter(now.letter);
        now.stamp = true;
        setLetter(now.letter);
      },
    };

    const prompt = createPrompt(
      {
        parts: env.parts,
        pose: () => latest.current.options.pose(),
        busy: env.busy,
        undo: () => latest.current.options.undo(),
        draw: () => {
          const world = env.parts()?.world;
          if (world !== undefined) now.drawing?.start(world);
        },
      },
      setHistory,
    );
    const drawing = createDrawing({
      say: (text) => prompt.say(text),
      drew: (line) => {
        setLines((was) => [...was, line]);
        prompt.say("LINE  Line drawn.");
      },
    });
    now.prompt = prompt;
    now.drawing = drawing;

    const closeBar = (): void => {
      if (!now.open) return;
      now.open = false;
      setOpen(false);
      drawing.cancel();
      prompt.leave();
      const back = now.opener;
      now.opener = null;
      if (back instanceof HTMLElement && back.isConnected) {
        back.focus({ preventScroll: true });
      }
    };

    const coffee = installCoffee(env, () => {
      const parts = env.parts();
      setSpot(spotOf(parts === null ? "A" : framingOf(parts.world)));
    });
    now.coffee = coffee;

    press.current = armedBy(env, '[data-cell="proj"]');

    const stops = [
      installCommandKeys(
        env,
        {
          isOpen: () => now.open,
          open: (typed) => {
            if (now.open) return;
            now.open = true;
            now.opener = document.activeElement;
            setValue(typed ?? "");
            setOpen(true);
          },
          close: closeBar,
        },
        drawing,
      ),
      installWheelDrag(env, hand),
      installFatigue(env, setNotice),
      installKonami(env),
      coffee.dispose,
      () => press.current?.dispose(),
    ];

    return () => {
      for (const stop of stops) stop();
      for (const timer of now.timers) clearTimeout(timer);
      now.timers = [];
      clearTimeout(now.hubTimer);
      drawing.cancel();
      camera?.removeAttribute("data-april");
      now.prompt = null;
      now.drawing = null;
      now.coffee = null;
      now.open = false;
    };
  }, [env]);

  useEffect(() => {
    memory.current.prompt?.forget();
  }, [options.view]);

  useEffect(() => {
    const now = memory.current;
    if (!now.stamp) return;
    now.stamp = false;
    const cell = document.querySelector<HTMLElement>(
      '[data-cell="rev"] [data-value]',
    );
    if (cell === null) return;
    cell.style.transformOrigin = "left center";
    bar(
      cell,
      [
        { transform: "scale(1.5)", opacity: 0 },
        { transform: "scale(1)", opacity: 1 },
      ],
      BAR.hand.stamp,
      "click",
      { id: "egg-stamp", fill: "both" },
    );
    sound(cell, "thud");
  }, [letter]);

  useLayoutEffect(() => {
    const now = memory.current;
    if (!now.flip) return;
    now.flip = false;
    flip(latest.current.parts()?.hub, BAR.hand.say);
  }, [hub]);

  function projection(): void {
    if (!press.current?.ok()) return;
    const world = latest.current.parts()?.world;
    if (world === undefined) return;
    const next = !memory.current.first;
    memory.current.first = next;
    setFirst(next);
    flipView(world, next);
  }

  function wipe(): void {
    setSpot(null);
    memory.current.coffee?.wiped();
  }

  function submit(text: string): void {
    memory.current.prompt?.submit(text);
    setValue("");
    const timer = setTimeout(() => {
      memory.current.timers = memory.current.timers.filter(
        (each) => each !== timer,
      );
      if (!memory.current.open) return;
      document
        .querySelector<HTMLInputElement>('[data-part="command"] input')
        ?.focus({ preventScroll: true });
    }, 0);
    memory.current.timers.push(timer);
  }

  return {
    titleBlock: {
      rev: revisionOf(letter),
      sound: sounding,
      onProj: projection,
      onRev: () => setSounding(toggleSound()),
      ...(april ? { scale: NOT_TO_SCALE } : {}),
      ...(first ? { proj: FIRST_ANGLE } : {}),
    },
    hub,
    bar: { open, history, value, onChange: setValue, onSubmit: submit },
    ring: { spot, onWipe: wipe },
    marks: { notice, callout, lines },
  };
}
