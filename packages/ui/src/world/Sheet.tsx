import type { CSSProperties, ReactNode } from "react";

import { SHEET_ZONES } from "./geometry";
import { Cell } from "./TitleBlock";

const LETTERS = "ABCDEF";

const along = (part: number, of: number): string =>
  `calc(40px + (100% - 80px) * ${part / of})`;

const COLUMNS = Array.from({ length: SHEET_ZONES.columns }, (_, at) => at);
const ROWS = Array.from({ length: SHEET_ZONES.rows }, (_, at) => at);

const ZONE =
  "type-label absolute -translate-x-1/2 -translate-y-1/2 leading-none text-ink-muted";

function Tick(props: { style: CSSProperties }): ReactNode {
  return <span className="absolute bg-rule-strong" style={props.style} />;
}

export function SheetFrame(): ReactNode {
  return (
    <div
      data-part="frame"
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 max-[700px]:hidden"
    >
      <div data-part="border" className="absolute inset-0">
        <div className="absolute inset-[16px] border border-rule-strong" />
        <div className="absolute inset-[40px] border-[2.5px] border-rule-strong" />
      </div>
      <div data-part="ticks" className="absolute inset-0">
        {COLUMNS.slice(1).flatMap((at) =>
          (["top", "bottom"] as const).map((edge) => (
            <Tick
              key={`${at}-${edge}`}
              style={{
                left: along(at, SHEET_ZONES.columns),
                width: 1,
                height: 24,
                [edge]: 16,
              }}
            />
          )),
        )}
        {ROWS.slice(1).flatMap((at) =>
          (["left", "right"] as const).map((edge) => (
            <Tick
              key={`${at}-${edge}`}
              style={{
                top: along(at, SHEET_ZONES.rows),
                height: 1,
                width: 24,
                [edge]: 16,
              }}
            />
          )),
        )}
      </div>
      {COLUMNS.flatMap((at) =>
        (["top", "bottom"] as const).map((edge) => (
          <span
            key={`${at}-${edge}`}
            data-zone="column"
            className={ZONE}
            style={{
              left: along(at + 0.5, SHEET_ZONES.columns),
              top: edge === "top" ? 28 : "calc(100% - 28px)",
            }}
          >
            {SHEET_ZONES.columns - at}
          </span>
        )),
      )}
      {ROWS.flatMap((at) =>
        (["left", "right"] as const).map((edge) => (
          <span
            key={`${at}-${edge}`}
            data-zone="row"
            className={ZONE}
            style={{
              top: along(at + 0.5, SHEET_ZONES.rows),
              left: edge === "left" ? 28 : "calc(100% - 28px)",
            }}
          >
            {LETTERS[at]}
          </span>
        )),
      )}
    </div>
  );
}

const ROW = "grid min-w-0 border-t-[1.5px] border-rule-strong first:border-t-0";

export function SheetTitleBlock(props: {
  title: string;
  sheet: number;
  rev: string;
  effective: string;
  contact: string;
  linked?: boolean;
}): ReactNode {
  return (
    <div
      data-part="title-block"
      className="relative box-border grid w-[600px] grid-rows-[repeat(3,64px)] border-2 border-rule-strong bg-paper-raised [&_[data-label]]:text-[12px] [&_[data-value]]:text-[19px] max-[700px]:w-full max-[700px]:grid-rows-[repeat(3,52px)] max-[700px]:[&_[data-value]]:text-[14px]"
    >
      <div className={`${ROW} grid-cols-1`}>
        <Cell id="title" label="TITLE" value={props.title} />
      </div>
      <div className={`${ROW} grid-cols-[1fr_1fr_1.5fr]`}>
        <Cell id="dwg-no" label="DWG NO" value="PWL-001" />
        <Cell id="sheet" label="SHEET" value={`${props.sheet} OF 3`} />
        <Cell id="rev" label="REV" value={props.rev} />
      </div>
      <div className={`${ROW} grid-cols-[1fr_2fr]`}>
        <Cell id="effective" label="EFFECTIVE" value={props.effective} />
        <Cell
          id="contact"
          label="CONTACT"
          value={props.contact}
          href={props.linked === false ? undefined : `mailto:${props.contact}`}
        />
      </div>
    </div>
  );
}
