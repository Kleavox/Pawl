import { setKeyboard } from "@pawl/ui";
import { useEffect, type RefObject } from "react";

import { viewportOf } from "./motion/parts";

const OPENS = 150;

const ZOOMED = 1.01;

export function useKeyboard(root: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    let across = viewport.width;
    let full = Math.max(window.innerHeight, viewport.height);
    const check = (): void => {
      if (viewport.scale > ZOOMED) return;
      if (viewport.width !== across) {
        across = viewport.width;
        full = Math.max(window.innerHeight, viewport.height);
      }
      full = Math.max(full, viewport.height);
      const world = root.current?.querySelector<HTMLElement>("[data-world]");
      if (world) {
        setKeyboard(world, full - viewport.height > OPENS, viewportOf(world));
      }
    };
    viewport.addEventListener("resize", check);
    return () => {
      viewport.removeEventListener("resize", check);
      document.documentElement.removeAttribute("data-keyboard");
    };
  }, [root]);
}
