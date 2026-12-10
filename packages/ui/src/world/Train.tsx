import type { ReactNode } from "react";

import { Axes } from "./Frame";
import {
  CRANK,
  crankOf,
  CUT,
  followAbout,
  GEAR_DETAILS,
  type Gear,
  HIDDEN_DASH,
  outlineOf,
  TRAIN,
  TRAIN_CLIP,
  WHEEL,
  WORLD,
} from "./geometry";

const OUTLINES = {
  "gear-4": outlineOf(TRAIN.gear),
  "pinion-5": outlineOf(TRAIN.pinion),
  "drive-6": outlineOf(TRAIN.drive),
} as const;

function Follower(props: {
  gear: Gear;
  angle: number;
  children: ReactNode;
}): ReactNode {
  const { name, centre, ratio } = props.gear;
  return (
    <g
      data-part="train"
      data-follows="wheel"
      data-name={name}
      data-ratio={ratio}
      style={followAbout(centre, ratio, props.angle)}
    >
      {props.children}
    </g>
  );
}

function Body(props: {
  gear: Gear;
  hub: number;
  bore: number;
  web?: number;
}): ReactNode {
  const { centre, name } = props.gear;
  const { d, pitch } = OUTLINES[name];
  return (
    <>
      <path
        d={d}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <circle
        cx={centre.x}
        cy={centre.y}
        r={pitch}
        className="fill-none stroke-rule-faint"
        strokeWidth={1}
        strokeDasharray={CUT.dash}
      />
      {props.web === undefined ? null : (
        <circle
          cx={centre.x}
          cy={centre.y}
          r={props.web}
          className="fill-none stroke-ink-strong"
          strokeWidth={1}
        />
      )}
      <circle
        cx={centre.x}
        cy={centre.y}
        r={props.hub}
        className="fill-paper-base stroke-ink-strong"
        strokeWidth={2}
      />
      <circle
        cx={centre.x}
        cy={centre.y}
        r={props.bore}
        className="fill-paper-sunk stroke-ink-strong"
        strokeWidth={1.5}
      />
    </>
  );
}

function Crank(): ReactNode {
  const { d, knob } = crankOf(TRAIN.drive.centre);
  return (
    <>
      <path
        d={d}
        className="fill-none stroke-ink-strong"
        strokeWidth={CRANK.strap}
        strokeLinecap="round"
      />
      <path
        d={d}
        className="fill-none stroke-paper-raised"
        strokeWidth={CRANK.core}
        strokeLinecap="round"
      />
      <circle
        cx={knob.x}
        cy={knob.y}
        r={CRANK.knob}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={2}
      />
      <circle
        cx={knob.x}
        cy={knob.y}
        r={CRANK.pin}
        className="fill-ink-strong"
      />
    </>
  );
}

export function TrainClips(): ReactNode {
  const { cx, cy, tip } = WHEEL;
  return (
    <>
      <clipPath id={TRAIN_CLIP.outside}>
        <path
          clipRule="evenodd"
          d={`M0 0H${WORLD.w}V${WORLD.h}H0Z M${cx - tip} ${cy}a${tip} ${tip} 0 1 0 ${2 * tip} 0a${tip} ${tip} 0 1 0 ${-2 * tip} 0Z`}
        />
      </clipPath>
      <clipPath id={TRAIN_CLIP.inside}>
        <circle cx={cx} cy={cy} r={tip} />
      </clipPath>
    </>
  );
}

export function Train(props: { angle: number }): ReactNode {
  const { pinion, drive } = TRAIN;
  return (
    <g aria-hidden="true">
      <g clipPath={`url(#${TRAIN_CLIP.outside})`}>
        <Follower gear={pinion} angle={props.angle}>
          <Body
            gear={pinion}
            hub={GEAR_DETAILS.pinion.hub}
            bore={GEAR_DETAILS.pinion.bore}
          />
        </Follower>
      </g>
      <Axes centre={pinion.centre} reach={GEAR_DETAILS.pinion.axis} />
      <Follower gear={drive} angle={props.angle}>
        <Body
          gear={drive}
          web={GEAR_DETAILS.drive.web}
          hub={GEAR_DETAILS.drive.hub}
          bore={GEAR_DETAILS.drive.bore}
        />
        <Crank />
      </Follower>
      <Axes centre={drive.centre} reach={GEAR_DETAILS.drive.axis} />
    </g>
  );
}

export function HiddenLines(props: { angle: number }): ReactNode {
  const { gear, pinion } = TRAIN;
  return (
    <g
      data-part="hidden-lines"
      aria-hidden="true"
      className="pointer-events-none fill-none stroke-ink-muted"
      strokeOpacity={0.8}
      strokeWidth={1}
      strokeDasharray={HIDDEN_DASH}
    >
      <Follower gear={gear} angle={props.angle}>
        <path d={OUTLINES[gear.name].d} />
      </Follower>
      <g clipPath={`url(#${TRAIN_CLIP.inside})`}>
        <Follower gear={pinion} angle={props.angle}>
          <path d={OUTLINES[pinion.name].d} />
        </Follower>
      </g>
    </g>
  );
}
