import { CoffeeRing, CommandLine, LockoutTag } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { bar, calm } from "../motion/parts";
import { dropTag, hangTag } from "../motion";
import type { Line } from "./command-line";
import type { Spot } from "./coffee";

const NOTICE_AT = { left: 1027, top: 445 } as const;

const CALLOUT_AT = { left: 940, top: 235, width: 340 } as const;

const PHRASE = "That is what a pawl is for.";

const CONTROLS =
  "a, button, input, select, textarea, label, summary, [role], [tabindex]";

function usePresence<T extends HTMLElement>(
  wanted: boolean,
  enter: (el: T) => void,
  leave: (el: T) => Animation | null,
): { ref: RefObject<T | null>; mounted: boolean } {
  const ref = useRef<T>(null);
  const [mounted, setMounted] = useState(wanted);
  const shown = useRef(false);

  useEffect(() => {
    if (wanted) setMounted(true);
  }, [wanted]);

  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    if (wanted && !shown.current) {
      shown.current = true;
      enter(el);
    } else if (!wanted && shown.current) {
      shown.current = false;
      const out = leave(el);
      if (out === null) setMounted(false);
      else {
        out.addEventListener("finish", () => {
          if (!shown.current) setMounted(false);
        });
      }
    }
  }, [wanted, mounted]);

  return { ref, mounted };
}

function blink(caret: Element): void {
  const beats = Math.round(BAR.command.caret[1] / BAR.command.beat);
  const keys: Keyframe[] = [];
  for (let at = 0; at < beats; at += 1) {
    const opacity = at % 2 === 0 ? 1 : 0;
    keys.push(
      { opacity, offset: at / beats },
      { opacity, offset: (at + 1) / beats },
    );
  }
  bar(caret, keys, BAR.command.caret, "linear", {
    id: "egg-caret",
    keep: false,
    fill: "both",
  });
}

export function EggBar(props: {
  open: boolean;
  history: readonly string[];
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
}): ReactNode {
  const { ref, mounted } = usePresence<HTMLDivElement>(
    props.open,
    (el) => {
      calm(el);
      bar(
        el,
        [{ transform: "translateY(100%)" }, { transform: "translateY(0)" }],
        BAR.command.rise,
        "out",
        { id: "egg-bar", fill: "both" },
      );
      const caret = el.querySelector('[data-part="caret"]');
      if (caret !== null) blink(caret);
    },
    (el) => {
      calm(el);
      return bar(
        el,
        [{ transform: "translateY(0)" }, { transform: "translateY(100%)" }],
        BAR.command.drop,
        "in",
        { id: "egg-bar", fill: "forwards" },
      );
    },
  );
  if (!mounted) return null;
  return (
    <div ref={ref} data-egg="command" className="absolute inset-x-0 bottom-0">
      <CommandLine
        history={props.history}
        value={props.value}
        onChange={props.onChange}
        onSubmit={props.onSubmit}
      />
    </div>
  );
}

export function EggRing(props: {
  spot: Spot | null;
  onWipe: () => void;
}): ReactNode {
  const last = useRef<Spot | null>(null);
  if (props.spot !== null) last.current = props.spot;
  const { ref, mounted } = usePresence<HTMLDivElement>(
    props.spot !== null,
    (el) => {
      calm(el);
      bar(el, [{ opacity: 0 }, { opacity: 1 }], BAR.coffee.soak, "out", {
        id: "egg-ring",
        fill: "both",
      });
    },
    (el) => {
      calm(el);
      return bar(
        el,
        [
          { transform: "scale(1)", opacity: 1 },
          { transform: "scale(.9)", opacity: 0 },
        ],
        BAR.coffee.wipe,
        "out",
        { id: "egg-ring", fill: "forwards" },
      );
    },
  );
  const spot = last.current;
  const wanted = props.spot !== null;
  const { onWipe } = props;

  useEffect(() => {
    if (!wanted) return;
    const onClick = (event: MouseEvent): void => {
      const box = ref.current?.getBoundingClientRect();
      if (box === undefined) return;
      if (event.target instanceof Element && event.target.closest(CONTROLS)) {
        return;
      }
      const inside =
        event.clientX >= box.left &&
        event.clientX <= box.right &&
        event.clientY >= box.top &&
        event.clientY <= box.bottom;
      if (inside) onWipe();
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [wanted, onWipe, ref]);

  if (!mounted || spot === null) return null;
  return (
    <div
      ref={ref}
      data-egg="ring"
      className="pointer-events-auto absolute"
      style={{ left: spot.left, top: spot.top }}
    >
      <CoffeeRing className="h-[280px] w-[280px]" />
    </div>
  );
}

function Notice(props: { shown: boolean }): ReactNode {
  const { ref, mounted } = usePresence<HTMLDivElement>(
    props.shown,
    (el) => {
      const tag = el.querySelector('[data-part="lockout"]');
      if (tag !== null) hangTag(tag);
    },
    (el) => {
      const tag = el.querySelector('[data-part="lockout"]');
      return tag === null ? null : (dropTag(tag)[0] ?? null);
    },
  );
  if (!mounted) return null;
  return (
    <div
      ref={ref}
      aria-hidden="true"
      className="pointer-events-none absolute"
      style={NOTICE_AT}
    >
      <LockoutTag
        word="NOTICE"
        lines={["REPLACE", "SPRING"]}
        countdown="P/N 7"
        signed="SIGNED: QA"
      />
    </div>
  );
}

function Callout(props: { shown: boolean }): ReactNode {
  const { ref, mounted } = usePresence<HTMLDivElement>(
    props.shown,
    (el) => {
      calm(el);
      bar(el, [{ opacity: 0 }, { opacity: 1 }], BAR.hand.say, "out", {
        id: "egg-callout",
        fill: "both",
      });
    },
    (el) => {
      calm(el);
      return bar(el, [{ opacity: 1 }, { opacity: 0 }], BAR.hand.unsay, "in", {
        id: "egg-callout",
        fill: "forwards",
      });
    },
  );
  if (!mounted) return null;
  return (
    <div
      ref={ref}
      data-egg="callout"
      role="status"
      className="type-body-strong pointer-events-none absolute box-border bg-ink-strong px-[16px] py-[10px] text-paper-raised"
      style={CALLOUT_AT}
    >
      {PHRASE}
    </div>
  );
}

export function EggMarks(props: {
  notice: boolean;
  callout: boolean;
  lines: readonly Line[];
}): ReactNode {
  return (
    <>
      <Notice shown={props.notice} />
      <Callout shown={props.callout} />
      {props.lines.length === 0 ? null : (
        <svg
          data-egg="lines"
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 h-full w-full"
        >
          {props.lines.map((line, at) => (
            <line
              key={at}
              x1={line.x1}
              y1={line.y1}
              x2={line.x2}
              y2={line.y2}
              className="stroke-signal-base"
              strokeWidth={2}
              strokeLinecap="round"
            />
          ))}
        </svg>
      )}
    </>
  );
}
