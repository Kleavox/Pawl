import type { ReactNode } from "react";

import { NEW_TAB, SHEET_LINK } from "../parts/SheetLinks";
import { BASELINE, NOTES } from "./geometry";

const NOTE_TEXT = [
  "1. YOUR PASSWORD IS HASHED ON YOUR DEVICE. PAWL NEVER RECEIVES IT.",
  "2. EACH OUTSIDE APP GETS ITS OWN ID FOR YOU. TWO APPS CANNOT MATCH NOTES.",
  "3. A SESSION SLIDES: 7 DAYS IDLE, NEVER PAST 30.",
  "4. PRIVACY — SEE SHEET 2.",
  "5. TERMS OF USE — SEE SHEET 3.",
  "6. ALL DIMENSIONS IN MILLISECONDS UNLESS NOTED.",
  "7. DO NOT SCALE DRAWING.",
] as const;

const NOTE_H = 30;

const LINKS: Readonly<
  Record<number, { text: string; href: string; name: string }>
> = {
  4: { text: "SEE SHEET 2", href: "/privacy", name: "See sheet 2: privacy" },
  5: { text: "SEE SHEET 3", href: "/terms", name: "See sheet 3: terms of use" },
};

function Line(props: { n: number; text: string; newTab?: boolean }): ReactNode {
  const link = LINKS[props.n];
  const at = link === undefined ? -1 : props.text.indexOf(link.text);
  if (link === undefined || at < 0) return props.text;
  return (
    <>
      {props.text.slice(0, at)}
      <a
        href={link.href}
        aria-label={link.name}
        {...(props.newTab === true ? NEW_TAB : undefined)}
        className={SHEET_LINK}
      >
        {link.text}
      </a>
      {props.text.slice(at + link.text.length)}
    </>
  );
}

export function Notes(props: {
  notes?: readonly string[];
  newTab?: boolean;
}): ReactNode {
  const texts = props.notes ?? NOTE_TEXT;
  return (
    <g data-part="notes">
      <text
        data-stop="N"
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
            <Line n={n} text={texts[n - 1] ?? ""} newTab={props.newTab} />
          </p>
        </foreignObject>
      ))}
    </g>
  );
}
