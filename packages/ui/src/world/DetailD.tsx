import type { ReactNode } from "react";

import { DETAIL_D, engagementMarks, PAWL_SHAPE, WHEEL_PATH } from "./geometry";

export function DetailD(): ReactNode {
  const { cx, cy, r, scale, at, clip, head, notes, angle, force } = DETAIL_D;
  const marks = engagementMarks();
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
        <g
          transform={`translate(${cx} ${cy}) scale(${scale}) translate(${-at.x} ${-at.y})`}
        >
          <path
            d={WHEEL_PATH}
            className="fill-paper-raised stroke-ink-strong"
            strokeWidth={0.8}
            strokeLinejoin="round"
          />
          <path
            d={PAWL_SHAPE.body}
            className="fill-signal-base stroke-ink-strong"
            strokeWidth={0.7}
            strokeLinejoin="round"
          />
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
      <text x={head.x} y={head.y} className="type-heading-m fill-ink-strong">
        {head.text}
      </text>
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
