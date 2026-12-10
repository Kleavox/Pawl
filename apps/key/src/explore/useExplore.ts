import { moveTo, type Framing } from "@pawl/ui";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

import { framingOf, viewportOf } from "../motion/parts";

export type Stop =
  "WHOLE" | "A" | "B" | "MAIN" | "D" | "X" | "C" | "N" | "PARTS" | "TABLE";

export const STOPS: readonly { stop: Stop; name: string }[] = [
  { stop: "WHOLE", name: "WHOLE SHEET" },
  { stop: "A", name: "DETAIL A" },
  { stop: "B", name: "DETAIL B" },
  { stop: "MAIN", name: "MAIN VIEW" },
  { stop: "D", name: "DETAIL D" },
  { stop: "X", name: "VIEW X" },
  { stop: "C", name: "SECTION C–C" },
  { stop: "N", name: "NOTES" },
  { stop: "PARTS", name: "PARTS LIST" },
  { stop: "TABLE", name: "REVISIONS" },
];

const OFFERED: ReadonlySet<string> = new Set([
  "methods",
  "released",
  "gone",
  "locked",
  "profile",
  "devices",
  "apps",
  "security",
  "registry",
]);

const WIDE = 700;

export function offeredIn(view: string): boolean {
  return OFFERED.has(view);
}

export interface Explore {
  exploring: boolean;
  stop: Stop | null;
  enter: () => void;
  go: (stop: Stop) => void;
  leave: () => void;
}

function hideCards(root: HTMLElement | null, hidden: boolean): void {
  for (const card of root?.querySelectorAll<HTMLElement>("[data-detail]") ??
    []) {
    card.inert = hidden;
    if (hidden) card.setAttribute("aria-hidden", "true");
    else card.removeAttribute("aria-hidden");
  }
}

export function useExplore(
  root: RefObject<HTMLElement | null>,
  home: Framing,
  view: string,
): Explore {
  const [stop, setStop] = useState<Stop | null>(null);
  const now = useRef({ stop, home });
  now.current.home = home;

  function glide(to: Framing): void {
    const world = root.current?.querySelector<HTMLElement>("[data-world]");
    if (world === null || world === undefined) return;
    const from = framingOf(world, now.current.home);
    if (from !== to) moveTo(world, from, to, viewportOf(world));
  }

  function go(to: Stop): void {
    if (now.current.stop === null && window.innerWidth < WIDE) return;
    if (now.current.stop === null) hideCards(root.current, true);
    now.current.stop = to;
    setStop(to);
    glide(to === "WHOLE" ? "OVERVIEW" : to);
  }

  function leave(): void {
    if (now.current.stop === null) return;
    now.current.stop = null;
    setStop(null);
    hideCards(root.current, false);
    glide(now.current.home);
  }

  const seen = useRef(view);
  useLayoutEffect(() => {
    if (seen.current === view) return;
    seen.current = view;
    leave();
  }, [view]);

  const exploring = stop !== null;
  useEffect(() => {
    if (!exploring) return;
    const narrowed = (): void => {
      if (window.innerWidth < WIDE) leave();
    };
    window.addEventListener("resize", narrowed);
    return () => window.removeEventListener("resize", narrowed);
  }, [exploring]);

  return { exploring, stop, enter: () => go("WHOLE"), go, leave };
}
