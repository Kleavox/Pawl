import { EDGE_VIEW, WHEEL } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";

import { bar, calm } from "../motion/parts";

const SHIFT = 2 * (WHEEL.cx - (EDGE_VIEW.disc.x + EDGE_VIEW.disc.w / 2));

const DIM = 0.2;

const LIFT_AT = 0.2;

export function flipView(world: ParentNode, third: boolean): Animation | null {
  const view = world.querySelector('[data-part="edge-view"]');
  if (view === null) return null;
  calm(view);
  return bar(
    view,
    [
      { opacity: 1 },
      { opacity: DIM, offset: LIFT_AT },
      { opacity: DIM, offset: 1 - LIFT_AT },
      { transform: `translateX(${third ? SHIFT : 0}px)`, opacity: 1 },
    ],
    BAR.proj.slide,
    "draft",
    { id: "egg-proj" },
  );
}
