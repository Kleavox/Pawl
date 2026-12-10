import type { ReactNode } from "react";

import { Axes, Screw } from "./Frame";
import {
  HATCHING,
  holeCentres,
  screwCentres,
  turnAbout,
  WHEEL,
  WHEEL_EXTRAS,
  WHEEL_PATH,
} from "./geometry";

const CENTRE = { x: WHEEL.cx, y: WHEEL.cy };

export function WheelAxes(): ReactNode {
  return <Axes centre={CENTRE} reach={WHEEL.tip + 20} />;
}

export function Wheel(props: { angle: number }): ReactNode {
  const keyway = WHEEL_EXTRAS.keyway;
  return (
    <g
      data-part="wheel"
      style={turnAbout(CENTRE, props.angle)}
      aria-hidden="true"
    >
      <path
        d={WHEEL_PATH}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <circle
        cx={WHEEL.cx}
        cy={WHEEL.cy}
        r={WHEEL.ring}
        className="fill-none stroke-ink-strong"
        strokeWidth={1}
      />
      <circle
        cx={WHEEL.cx}
        cy={WHEEL.cy}
        r={WHEEL.dashed}
        className="fill-none stroke-rule-faint"
        strokeWidth={1}
        strokeDasharray="6 6"
      />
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
        fill={`url(#${HATCHING.id})`}
        className="stroke-ink-strong"
        strokeWidth={1.5}
      />
      <rect
        data-keyway=""
        x={keyway.x}
        y={keyway.y}
        width={keyway.w}
        height={keyway.h}
        className="fill-paper-sunk stroke-ink-strong"
        strokeWidth={1.5}
      />
      {screwCentres().map((at) => (
        <Screw key={`${at.x},${at.y}`} x={at.x} y={at.y} />
      ))}
    </g>
  );
}
