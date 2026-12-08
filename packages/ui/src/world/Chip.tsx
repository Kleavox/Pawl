import type { ReactNode } from "react";

import { toothPoints, WHEEL } from "./geometry";

export function Chip(): ReactNode {
  const points = toothPoints(
    { x: WHEEL.cx, y: WHEEL.cy },
    WHEEL.root,
    WHEEL.tip,
    WHEEL.teeth,
  );
  return (
    <g data-part="cut" aria-hidden="true">
      <polygon
        data-part="gap"
        points={points}
        className="fill-paper-base stroke-paper-base opacity-0"
        strokeWidth={4}
        strokeLinejoin="round"
      />
      <polygon
        data-part="chip"
        points={points}
        className="fill-paper-raised stroke-ink-strong opacity-0"
        strokeWidth={2}
        strokeLinejoin="round"
      />
    </g>
  );
}
