import type { ReactNode } from "react";

import { PAWL_PIVOT, PAWL_SHAPE, turnAbout } from "./geometry";

const points = (list: readonly (readonly [number, number])[]): string =>
  list.map(([x, y]) => `${x},${y}`).join(" ");

export function Pawl(props: { lift: number }): ReactNode {
  const { anchor, body, spring, disc, pin } = PAWL_SHAPE;
  return (
    <g
      data-part="pawl"
      style={turnAbout(PAWL_PIVOT, props.lift)}
      aria-hidden="true"
    >
      <rect
        data-anchor=""
        x={anchor.x}
        y={anchor.y}
        width={anchor.w}
        height={anchor.h}
        className="fill-paper-sunk stroke-ink-strong"
        strokeWidth={1}
      />
      <polyline
        data-part="spring"
        points={points(spring)}
        style={{ transformBox: "fill-box", transformOrigin: "50% 0" }}
        className="fill-none stroke-ink-strong"
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      <polygon
        points={points(body)}
        className="fill-signal-base stroke-ink-strong"
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      <circle
        data-pivot=""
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
