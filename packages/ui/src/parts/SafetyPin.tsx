import type { ReactNode } from "react";

import { CUT, EDGE_VIEW, SAFETY_PIN } from "../world/geometry";

export function SafetyHole(): ReactNode {
  const { cx, cy, r } = SAFETY_PIN;
  return (
    <circle
      data-part="pin-hole"
      aria-hidden="true"
      cx={cx}
      cy={cy}
      r={r}
      className="fill-paper-sunk stroke-ink-strong"
      strokeWidth={1.5}
    />
  );
}

export function SafetyPin(): ReactNode {
  const { cx, cy, r } = SAFETY_PIN;
  const arm = r - 2;
  return (
    <g
      data-part="pin"
      aria-hidden="true"
      className="pointer-events-none opacity-0"
    >
      <circle
        cx={cx}
        cy={cy}
        r={r}
        className="fill-signal-base stroke-ink-strong"
        strokeWidth={1.5}
      />
      <path
        d={`M${cx - arm} ${cy}H${cx + arm}M${cx} ${cy - arm}V${cy + arm}`}
        className="fill-none stroke-ink-strong"
        strokeWidth={1}
      />
    </g>
  );
}

export function SafetyRod(): ReactNode {
  const { x1, x2, y, r, head, travel } = EDGE_VIEW.pin.rod;
  const top = y - r;
  const shoulder = x1 + head;
  return (
    <g
      data-part="edge-pin"
      aria-hidden="true"
      className="pointer-events-none opacity-0"
      style={{ transform: `translateX(${-travel}px)` }}
    >
      <rect
        data-shaft=""
        x={shoulder}
        y={top}
        width={x2 - shoulder}
        height={2 * r}
        className="fill-signal-base stroke-ink-strong"
        strokeWidth={1.5}
      />
      <rect
        data-head=""
        x={x1}
        y={top}
        width={head}
        height={2 * r}
        className="fill-signal-base stroke-ink-strong"
        strokeWidth={1.5}
      />
      <path
        d={`M${x1 - 6} ${y}H${x2 + 6}`}
        className="fill-none stroke-ink-muted"
        strokeWidth={1}
        strokeDasharray={CUT.dash}
      />
    </g>
  );
}
