import type { ReactNode } from "react";

import { join } from "./classes";

const RADIUS = 12;
const DELTA = 16;

const round = (value: number): number => Math.round(value * 100) / 100;

function edge(x1: number, y1: number, x2: number, y2: number): string {
  const length = Math.hypot(x2 - x1, y2 - y1);
  const count = Math.max(1, Math.round(length / (RADIUS * 2)));
  const radius = round(length / count / 2);
  let path = "";
  for (let step = 1; step <= count; step += 1) {
    const x = round(x1 + ((x2 - x1) * step) / count);
    const y = round(y1 + ((y2 - y1) * step) / count);
    path += `A${radius} ${radius} 0 0 1 ${x} ${y}`;
  }
  return path;
}

function outline(width: number, height: number): string {
  const right = width - RADIUS;
  const bottom = height - RADIUS;
  return `M${RADIUS} ${RADIUS}${edge(RADIUS, RADIUS, right, RADIUS)}${edge(right, RADIUS, right, bottom)}${edge(right, bottom, RADIUS, bottom)}${edge(RADIUS, bottom, RADIUS, RADIUS)}Z`;
}

export function RevisionCloud(props: {
  delta: number;
  width: number;
  height: number;
  className?: string;
}): ReactNode {
  const { delta, width, height } = props;
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      className={join(
        "pointer-events-none block shrink-0 overflow-visible",
        props.className,
      )}
    >
      <path
        data-part="cloud"
        d={outline(width, height)}
        className="origin-center fill-none stroke-state-danger [transform-box:fill-box]"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <g transform={`translate(${width - DELTA} ${-DELTA})`}>
        <g data-part="delta" className="origin-center [transform-box:fill-box]">
          <path
            d="M15 1.5L28.5 25.5L1.5 25.5Z"
            className="fill-paper-raised stroke-state-danger"
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <text
            x={15}
            y={21}
            textAnchor="middle"
            className="type-label fill-state-danger"
          >
            {delta}
          </text>
        </g>
      </g>
    </svg>
  );
}
