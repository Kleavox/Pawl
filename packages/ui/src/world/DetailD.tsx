import type { ReactNode } from "react";

import {
  DETAIL_D,
  engaged,
  engagementMarks,
  followAbout,
  PAWL_PIVOT,
  PAWL_SHAPE,
  type Point,
  WHEEL,
  WHEEL_PATH,
} from "./geometry";

const { cx, cy, scale, at } = DETAIL_D;

const SCALED = `translate(${cx} ${cy}) scale(${scale}) translate(${-at.x} ${-at.y})`;

const magnified = (p: Point): Point => ({
  x: cx + (p.x - at.x) * scale,
  y: cy + (p.y - at.y) * scale,
});

function Follower(props: {
  driver: "wheel" | "pawl";
  centre: Point;
  angle: number;
  children: ReactNode;
}): ReactNode {
  return (
    <g
      data-part={`detail-${props.driver}`}
      data-follows={props.driver}
      data-ratio={1}
      style={followAbout(magnified(props.centre), 1, props.angle)}
    >
      <g transform={SCALED}>{props.children}</g>
    </g>
  );
}

export function DetailD(props: { wheel: number; lift: number }): ReactNode {
  const { r, clip, head, state, notes, angle, force } = DETAIL_D;
  const marks = engagementMarks();
  const seated = engaged(props.lift);
  return (
    <g data-part="detail-d" aria-hidden="true" className="pointer-events-none">
      <clipPath id={clip}>
        <circle cx={cx} cy={cy} r={r} />
      </clipPath>
      <circle
        cx={cx}
        cy={cy}
        r={r}
        className="fill-paper-base stroke-ink-strong"
        strokeWidth={1.5}
      />
      <g clipPath={`url(#${clip})`}>
        <Follower
          driver="wheel"
          centre={{ x: WHEEL.cx, y: WHEEL.cy }}
          angle={props.wheel}
        >
          <path
            d={WHEEL_PATH}
            className="fill-paper-raised stroke-ink-strong"
            strokeWidth={0.8}
            strokeLinejoin="round"
          />
        </Follower>
        <Follower driver="pawl" centre={PAWL_PIVOT} angle={props.lift}>
          <path
            d={PAWL_SHAPE.body}
            className="fill-signal-base stroke-ink-strong"
            strokeWidth={0.7}
            strokeLinejoin="round"
          />
        </Follower>
        <g transform={SCALED}>
          <path
            d={marks.axis}
            className="fill-none stroke-rule-faint"
            strokeWidth={0.5}
            strokeDasharray="12 3 2 3"
          />
          <path
            d={marks.arc}
            className="fill-none stroke-ink-strong"
            strokeWidth={0.5}
          />
          <path
            d={marks.load}
            className="fill-none stroke-ink-strong"
            strokeWidth={0.6}
          />
          <path d={marks.head} className="fill-ink-strong" />
        </g>
      </g>
      <text x={angle.x} y={angle.y} className="type-data fill-ink-strong">
        {angle.text}
      </text>
      <text x={force.x} y={force.y} className="type-data fill-ink-strong">
        {force.text}
      </text>
      <text
        data-stop="D"
        x={head.x}
        y={head.y}
        className="type-heading-m fill-ink-strong"
      >
        {head.text}
      </text>
      {(["engaged", "clear"] as const).map((shows) => (
        <text
          key={shows}
          data-shows={shows}
          x={state.x}
          y={state.y}
          className="type-label fill-ink-muted"
          style={{ opacity: seated === (shows === "engaged") ? 1 : 0 }}
        >
          {state[shows]}
        </text>
      ))}
      {notes.map((note) => (
        <text
          key={note.y}
          x={note.x}
          y={note.y}
          className="type-label fill-ink-muted"
        >
          {note.text}
        </text>
      ))}
    </g>
  );
}
