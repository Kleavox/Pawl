import type { ReactNode } from "react";

import {
  CUT,
  holeCentres,
  toothPath,
  turnAbout,
  WHEEL,
  WHEEL_EXTRAS,
} from "./geometry";

const CENTRE = { x: WHEEL.cx, y: WHEEL.cy };

export function Wheel(props: { angle: number }): ReactNode {
  const reach = WHEEL.tip + 20;
  const keyway = WHEEL_EXTRAS.keyway;
  return (
    <g
      data-part="wheel"
      style={turnAbout(CENTRE, props.angle)}
      aria-hidden="true"
    >
      <path
        d={toothPath(CENTRE, WHEEL.root, WHEEL.tip, WHEEL.teeth)}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      {WHEEL.ring.map((radius) => (
        <circle
          key={radius}
          cx={WHEEL.cx}
          cy={WHEEL.cy}
          r={radius}
          className="fill-none stroke-ink-strong"
          strokeWidth={1}
        />
      ))}
      {holeCentres().map((hole) => (
        <circle
          key={`${hole.cx},${hole.cy}`}
          cx={hole.cx}
          cy={hole.cy}
          r={WHEEL.holes.r}
          className="fill-paper-base stroke-ink-strong"
          strokeWidth={1.5}
        />
      ))}
      <path
        d={`M${WHEEL.cx - reach} ${WHEEL.cy}H${WHEEL.cx + reach}M${WHEEL.cx} ${WHEEL.cy - reach}V${WHEEL.cy + reach}`}
        className="fill-none stroke-rule-faint"
        strokeWidth={1}
        strokeDasharray={CUT.dash}
      />
      <circle
        data-index=""
        cx={WHEEL.cx}
        cy={WHEEL.cy - WHEEL_EXTRAS.index.at}
        r={WHEEL_EXTRAS.index.r}
        className="fill-signal-base"
      />
      <circle
        data-hub=""
        cx={WHEEL.cx}
        cy={WHEEL.cy}
        r={WHEEL.hub}
        className="fill-paper-base stroke-ink-strong"
        strokeWidth={2}
      />
      <circle
        data-bore=""
        cx={WHEEL.cx}
        cy={WHEEL.cy}
        r={WHEEL.bore}
        className="fill-paper-sunk stroke-ink-strong"
        strokeWidth={1.5}
      />
      <rect
        data-keyway=""
        x={keyway.x}
        y={keyway.y}
        width={keyway.w}
        height={keyway.h}
        className="fill-paper-sunk"
      />
      <path
        d={`M${keyway.x} ${keyway.y + keyway.h}V${keyway.y}H${keyway.x + keyway.w}V${keyway.y + keyway.h}`}
        className="fill-none stroke-ink-strong"
        strokeWidth={1.5}
      />
    </g>
  );
}
