import { moveTo, onPhone, type Framing, type Region } from "@pawl/ui";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";

import { framingOf, viewportOf } from "../motion/parts";

export type Stop = "WHOLE" | Region;

export const REGIONS: readonly { stop: Region; name: string }[] = [
  { stop: "A", name: "Detail A" },
  { stop: "B", name: "Detail B" },
  { stop: "MAIN", name: "Main view" },
  { stop: "D", name: "Detail D" },
  { stop: "X", name: "View X" },
  { stop: "C", name: "Section C–C" },
  { stop: "N", name: "Notes" },
  { stop: "PARTS", name: "Parts list" },
  { stop: "TABLE", name: "Revisions" },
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

const small = (): boolean =>
  onPhone({ width: window.innerWidth, height: window.innerHeight });

export function offeredIn(view: string): boolean {
  return OFFERED.has(view);
}

export interface Explore {
  exploring: boolean;
  stop: Stop | null;
  came: Region | null;
  enter: () => void;
  go: (stop: Stop) => void;
  leave: () => void;
}

function holdCards(root: HTMLElement | null, held: boolean): void {
  for (const card of root?.querySelectorAll<HTMLElement>("[data-detail]") ??
    []) {
    card.inert = held;
    if (held) card.setAttribute("aria-hidden", "true");
    else card.removeAttribute("aria-hidden");
  }
}

export function useExplore(
  root: RefObject<HTMLElement | null>,
  home: Framing,
  view: string,
): Explore {
  const [stop, setStop] = useState<Stop | null>(null);
  const [came, setCame] = useState<Region | null>(null);
  const now = useRef({ stop, home });
  now.current.home = home;

  function glide(to: Framing): void {
    const world = root.current?.querySelector<HTMLElement>("[data-world]");
    if (world === null || world === undefined) return;
    const from = framingOf(world, now.current.home);
    if (from !== to) moveTo(world, from, to, viewportOf(world));
  }

  function go(to: Stop): void {
    if (now.current.stop === null && small()) return;
    if (now.current.stop === null) holdCards(root.current, true);
    if (to !== "WHOLE") setCame(to);
    else if (now.current.stop === null) setCame(null);
    now.current.stop = to;
    setStop(to);
    glide(to === "WHOLE" ? "OVERVIEW" : to);
  }

  function leave(): void {
    if (now.current.stop === null) return;
    now.current.stop = null;
    setStop(null);
    setCame(null);
    holdCards(root.current, false);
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
      if (small()) leave();
    };
    window.addEventListener("resize", narrowed);
    return () => window.removeEventListener("resize", narrowed);
  }, [exploring]);

  return { exploring, stop, came, enter: () => go("WHOLE"), go, leave };
}
