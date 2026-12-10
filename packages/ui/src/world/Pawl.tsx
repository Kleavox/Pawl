import type { ReactNode } from "react";

import { PAWL_PIVOT, PAWL_SHAPE, turnAbout } from "./geometry";

export function Pawl(props: { lift: number }): ReactNode {
  const { body, boss, disc, pin } = PAWL_SHAPE;
  return (
    <g
      data-part="pawl"
      style={turnAbout(PAWL_PIVOT, props.lift)}
      aria-hidden="true"
    >
      <path
        d={body}
        className="fill-signal-base stroke-ink-strong"
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      <circle
        data-pivot=""
        cx={PAWL_PIVOT.x}
        cy={PAWL_PIVOT.y}
        r={boss}
        className="fill-signal-base stroke-ink-strong"
        strokeWidth={1.5}
      />
      <circle
        cx={PAWL_PIVOT.x}
        cy={PAWL_PIVOT.y}
        r={disc}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={1.5}
      />
      <circle
        cx={PAWL_PIVOT.x}
        cy={PAWL_PIVOT.y}
        r={pin}
        className="fill-ink-strong"
      />
    </g>
  );
}
