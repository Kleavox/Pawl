import { setKeyboard } from "@pawl/ui";
import { useEffect, type RefObject } from "react";

import { viewportOf } from "./motion/parts";

const OPENS = 150;

const ZOOMED = 1.01;

export function useKeyboard(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let open = false;
    const check = (): void => {
      if (viewport.scale > ZOOMED) return;
      const world = root.current?.querySelector<HTMLElement>("[data-world]");
      if (!world) return;
      const shown = viewport.height;
      const opened = window.innerHeight - shown > OPENS;
      const pan = Math.round(viewport.offsetTop);
      const covered = Math.max(0, Math.round(window.innerHeight - shown - pan));
      setKeyboard(world, opened ? { covered, pan } : null, viewportOf(world));
      const field = document.activeElement;
      if (opened && !open && world.contains(field)) {
        field?.scrollIntoView({ block: "nearest" });
      }
      open = opened;
    };
    viewport.addEventListener("resize", check);
    viewport.addEventListener("scroll", check);
    return () => {
      viewport.removeEventListener("resize", check);
      viewport.removeEventListener("scroll", check);
      const page = document.documentElement;
      page.removeAttribute("data-keyboard");
      page.style.removeProperty("--kb");
      page.style.removeProperty("--pan");
    };
  }, [root]);
}
