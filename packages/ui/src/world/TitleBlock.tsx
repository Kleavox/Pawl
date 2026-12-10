import type { ReactNode } from "react";

import { NEW_TAB } from "../parts/SheetLinks";
import { TITLE_BLOCK } from "./geometry";

export interface TitleBlockProps {
  client: string;
  holder: string;
  session: string;
  scale?: string;
  proj?: string;
  rev: string;
  sound?: boolean;
  onProj?: () => void;
  onRev?: () => void;
}

const ROW =
  "grid min-w-0 box-border border-t border-rule-strong first:border-t-0";

const CELL =
  "flex min-w-0 flex-col justify-center px-[8px] box-border border-l border-rule-strong first:border-l-0 no-underline";

const FIRST_ANGLE = "⊕◁";

const PRESS =
  "h-full w-full cursor-pointer border-t-0 border-r-0 border-b-0 bg-transparent p-0 text-left hover:bg-paper-sunk";

export function Cell(props: {
  id: string;
  label: string;
  value: string;
  href?: string;
  newTab?: boolean;
  strike?: boolean;
  press?: {
    run: () => void;
    note: string;
    pressed?: boolean;
  };
}): ReactNode {
  const Line = props.press === undefined ? "div" : "span";
  const value = (
    <Line
      data-value=""
      title={props.value}
      className="type-data block truncate text-ink-strong"
    >
      {props.value}
    </Line>
  );
  const inside = (
    <>
      <Line data-label="" className="type-label block truncate text-ink-muted">
        {props.label}
      </Line>
      {props.strike === true ? (
        <div className="relative min-w-0">
          {value}
          <span
            data-part="strike"
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-0 h-[2px] w-full origin-left bg-ink-strong [transform:scaleX(0)]"
          />
        </div>
      ) : (
        value
      )}
    </>
  );
  if (props.press !== undefined) {
    return (
      <button
        type="button"
        data-cell={props.id}
        aria-label={`${props.label} ${props.value}, ${props.press.note}`}
        aria-pressed={props.press.pressed}
        onClick={props.press.run}
        className={`${CELL} ${PRESS}`}
      >
        {inside}
      </button>
    );
  }
  return props.href === undefined ? (
    <div data-cell={props.id} className={CELL}>
      {inside}
    </div>
  ) : (
    <a
      data-cell={props.id}
      href={props.href}
      {...(props.newTab === true ? NEW_TAB : undefined)}
      className={CELL}
    >
      {inside}
    </a>
  );
}

export function TitleBlock(
  props: TitleBlockProps & { newTab?: boolean },
): ReactNode {
  const { x, y, w, h } = TITLE_BLOCK;
  return (
    <>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={2}
      />
      <foreignObject data-part="title-block" x={x} y={y} width={w} height={h}>
        <div className="grid h-full w-full grid-rows-4 box-border">
          <div className={`${ROW} grid-cols-[240px_100px_100px]`}>
            <Cell id="title" label="TITLE" value="PAWL — IDENTITY" />
            <Cell id="dwg-no" label="DWG NO" value="PWL-001" />
            <Cell id="sheet" label="SHEET" value="1 OF 3" />
          </div>
          <div className={`${ROW} grid-cols-[220px_220px]`}>
            <Cell id="client" label="CLIENT" value={props.client} />
            <Cell id="holder" label="HOLDER" value={props.holder} strike />
          </div>
          <div className={`${ROW} grid-cols-[220px_110px_110px]`}>
            <Cell id="session" label="SESSION" value={props.session} />
            <Cell id="scale" label="SCALE" value={props.scale ?? "1 : 1"} />
            <Cell
              id="proj"
              label="PROJ"
              value={props.proj ?? FIRST_ANGLE}
              press={
                props.onProj === undefined
                  ? undefined
                  : {
                      run: props.onProj,
                      note:
                        props.proj === undefined || props.proj === FIRST_ANGLE
                          ? "first-angle projection"
                          : "third-angle projection",
                    }
              }
            />
          </div>
          <div className={`${ROW} grid-cols-[110px_110px_220px]`}>
            <Cell
              id="privacy"
              label="PRIVACY"
              value="SHEET 2"
              href="/privacy"
              newTab={props.newTab}
            />
            <Cell
              id="terms"
              label="TERMS"
              value="SHEET 3"
              href="/terms"
              newTab={props.newTab}
            />
            <Cell
              id="rev"
              label="REV"
              value={props.rev}
              press={
                props.onRev === undefined
                  ? undefined
                  : {
                      run: props.onRev,
                      note: "sound",
                      pressed: props.sound === true,
                    }
              }
            />
          </div>
        </div>
      </foreignObject>
    </>
  );
}
