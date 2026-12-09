import type { ReactNode } from "react";

import { BASELINE, NOTES } from "./geometry";

const NOTE_TEXT = [
  "1. YOUR PASSWORD IS HASHED ON YOUR DEVICE. PAWL NEVER RECEIVES IT.",
  "2. EACH OUTSIDE APP GETS ITS OWN ID FOR YOU. TWO APPS CANNOT MATCH NOTES.",
  "3. A SESSION SLIDES: 7 DAYS IDLE, NEVER PAST 30.",
  "4. PRIVACY — WHAT IS KEPT, WHY, FOR HOW LONG. FULL TEXT FOLLOWS THIS NOTE.",
  "5. TERMS OF USE. FULL TEXT FOLLOWS THIS NOTE.",
  "6. ALL DIMENSIONS IN MILLISECONDS UNLESS NOTED.",
  "7. DO NOT SCALE DRAWING.",
] as const;

const NOTE_H = 30;

export function Notes(props: { notes?: readonly string[] }): ReactNode {
  const texts = props.notes ?? NOTE_TEXT;
  return (
    <g data-part="notes">
      <text
        x={NOTES.x}
        y={NOTES.headingY + BASELINE.label}
        className="type-label fill-ink-strong"
      >
        NOTES
      </text>
      {NOTES.items.map(({ n, y }) => (
        <foreignObject
          key={n}
          x={NOTES.x}
          y={y}
          width={NOTES.w}
          height={NOTE_H}
          className="overflow-visible"
        >
          <p data-note={n} className="type-label m-0 text-ink-body">
            {texts[n - 1] ?? ""}
          </p>
        </foreignObject>
      ))}
    </g>
  );
}
