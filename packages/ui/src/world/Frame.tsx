import type { ReactNode } from "react";

import {
  crossPath,
  CUT,
  followAbout,
  FRAME_LUG,
  HATCHING,
  type Point,
  SCREW,
  SPRING,
} from "./geometry";

export function Axes(props: { centre: Point; reach: number }): ReactNode {
  return (
    <path
      d={crossPath(props.centre, props.reach)}
      className="pointer-events-none fill-none stroke-rule-faint"
      strokeWidth={1}
      strokeDasharray={CUT.dash}
    />
  );
}

export function Screw(props: { x: number; y: number }): ReactNode {
  const { x, y } = props;
  return (
    <g data-screw="">
      <circle
        cx={x}
        cy={y}
        r={SCREW.r}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={SCREW.stroke}
      />
      <path
        d={`M${x - SCREW.slot} ${y}H${x + SCREW.slot}`}
        className="fill-none stroke-ink-strong"
        strokeWidth={SCREW.stroke}
      />
    </g>
  );
}

export function Lug(): ReactNode {
  return (
    <g data-part="lug" aria-hidden="true" className="pointer-events-none">
      <path
        d={FRAME_LUG.d}
        fill={`url(#${HATCHING.id})`}
        className="stroke-ink-strong"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      {FRAME_LUG.screws.map((at) => (
        <Screw key={`${at.x},${at.y}`} x={at.x} y={at.y} />
      ))}
    </g>
  );
}

export function Spring(props: { lift: number }): ReactNode {
  const { from, control, to, clamp, width, core, ratio } = SPRING;
  const d = `M${from.x} ${from.y}Q${control.x} ${control.y} ${to.x} ${to.y}`;
  return (
    <g aria-hidden="true" className="pointer-events-none">
      <g
        data-part="spring"
        data-follows="pawl"
        data-ratio={ratio}
        style={followAbout(clamp, ratio, props.lift)}
      >
        <path
          d={d}
          className="fill-none stroke-ink-strong"
          strokeWidth={width}
          strokeLinecap="round"
        />
        <path
          d={d}
          className="fill-none stroke-paper-raised"
          strokeWidth={core}
          strokeLinecap="round"
        />
      </g>
      <Screw x={clamp.x} y={clamp.y} />
    </g>
  );
}
