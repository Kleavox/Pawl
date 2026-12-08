import type { ReactNode } from "react";

import { domainOf } from "../domain";
import {
  BASELINE,
  BORDER,
  CALLOUT,
  CUT,
  DETAIL,
  DETAIL_LABELS,
  EDGE_VIEW,
  HATCH,
  HEADER,
  hatchPath,
  MAIN_VIEW,
  toothPath,
  WORLD,
  ZONES,
} from "./geometry";
import { Chip } from "./Chip";
import { Notes } from "./Notes";
import { Pawl } from "./Pawl";
import { Revisions, type RevisionRow } from "./Revisions";
import { TitleBlock, type TitleBlockProps } from "./TitleBlock";
import { Wheel } from "./Wheel";

export interface WorldProps {
  issuer: string;
  wheelAngle?: number;
  pawlLift?: number;
  titleBlock: TitleBlockProps;
  notes?: readonly string[];
  revisions?: readonly RevisionRow[];
  details?: ReactNode;
  children?: ReactNode;
}

const COLUMNS = Array.from({ length: ZONES.columns }, (_, at) => at);
const ROWS = Array.from({ length: ZONES.rows }, (_, at) => at);
const LETTERS = "ABCDEF";
const INNER = BORDER.inner;
const BAND = ZONES.tick / 2;
const LINE = "fill-none stroke-ink-strong";

function ticks(): string {
  const { outer } = BORDER;
  const top = outer.y;
  const bottom = INNER.y + INNER.h;
  const left = outer.x;
  const right = INNER.x + INNER.w;
  const marks: string[] = [];
  for (let at = 1; at < ZONES.columns; at += 1) {
    const x = INNER.x + ZONES.columnW * at;
    marks.push(`M${x} ${top}v${ZONES.tick}M${x} ${bottom}v${ZONES.tick}`);
  }
  for (let at = 1; at < ZONES.rows; at += 1) {
    const y = INNER.y + ZONES.rowH * at;
    marks.push(`M${left} ${y}h${ZONES.tick}M${right} ${y}h${ZONES.tick}`);
  }
  return marks.join("");
}

function Zones(): ReactNode {
  const top = BORDER.outer.y + BAND;
  const bottom = INNER.y + INNER.h + BAND;
  const left = BORDER.outer.x + BAND;
  const right = INNER.x + INNER.w + BAND;
  const label = "type-label fill-ink-muted";
  return (
    <g data-part="zones" aria-hidden="true">
      <path d={ticks()} className={LINE} strokeWidth={1} />
      {[top, bottom].flatMap((y) =>
        COLUMNS.map((at) => (
          <text
            key={`${at}-${y}`}
            data-zone="column"
            x={INNER.x + ZONES.columnW * at + ZONES.columnW / 2}
            y={y}
            textAnchor="middle"
            dominantBaseline="central"
            className={label}
          >
            {ZONES.columns - at}
          </text>
        )),
      )}
      {[left, right].flatMap((x) =>
        ROWS.map((at) => (
          <text
            key={`${at}-${x}`}
            data-zone="row"
            x={x}
            y={INNER.y + ZONES.rowH * at + ZONES.rowH / 2}
            textAnchor="middle"
            dominantBaseline="central"
            className={label}
          >
            {LETTERS[at]}
          </text>
        )),
      )}
    </g>
  );
}

function Brand(): ReactNode {
  const { x, y, h } = HEADER.brand;
  const centre = { x: x + h / 2, y: y + h / 2 };
  return (
    <g data-part="brand">
      <path
        d={toothPath(centre, h / 2 - 4, h / 2, 8)}
        className="fill-ink-strong"
      />
      <circle cx={centre.x} cy={centre.y} r={4} className="fill-paper-base" />
      <text
        x={x + h + 8}
        y={y + 25}
        className="font-display text-[28px] font-bold fill-ink-strong"
      >
        PAWL
      </text>
    </g>
  );
}

function Header(props: { issuer: string }): ReactNode {
  return (
    <g data-part="header">
      <text
        x={HEADER.title.x}
        y={HEADER.title.y + BASELINE.label}
        className="type-label fill-ink-muted"
      >
        {`DWG PWL-001 · THE IDENTITY PROVIDER FOR *.${domainOf(props.issuer)}`}
      </text>
      <text
        x={HEADER.issuer.x}
        y={HEADER.issuer.y + BASELINE.data}
        className="type-data fill-ink-muted"
      >
        ISSUER
      </text>
      <text
        x={HEADER.issuer.x + HEADER.issuer.gap}
        y={HEADER.issuer.y + BASELINE.data}
        className="type-data fill-ink-strong"
      >
        {props.issuer}
      </text>
    </g>
  );
}

function EdgeView(): ReactNode {
  const { disc, boss, bore, axis, label } = EDGE_VIEW;
  return (
    <g data-part="edge-view" aria-hidden="true">
      <rect
        x={disc.x}
        y={disc.y}
        width={disc.w}
        height={disc.h}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={1.5}
      />
      <rect
        x={boss.x}
        y={boss.y}
        width={boss.w}
        height={boss.h}
        className="fill-paper-base stroke-ink-strong"
        strokeWidth={1.5}
      />
      <rect
        x={bore.x}
        y={bore.y}
        width={bore.w}
        height={bore.h}
        className="fill-paper-sunk stroke-ink-strong"
        strokeWidth={1.5}
      />
      <path
        d={`M${axis.x1} ${axis.y}H${axis.x2}`}
        className="fill-none stroke-ink-muted"
        strokeWidth={1}
        strokeDasharray={CUT.dash}
      />
      <text
        x={label.x}
        y={label.y + BASELINE.label}
        className="type-label fill-ink-muted"
      >
        VIEW X
      </text>
    </g>
  );
}

function Balloon(props: { cx: number; cy: number; letter: string }): ReactNode {
  return (
    <g data-part="balloon">
      <circle
        cx={props.cx}
        cy={props.cy}
        r={CALLOUT.balloonR}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={1.5}
      />
      <text
        x={props.cx}
        y={props.cy}
        textAnchor="middle"
        dominantBaseline="central"
        className="type-body-strong fill-ink-strong"
      >
        {props.letter}
      </text>
    </g>
  );
}

function Callout(props: { id: "A" | "B" }): ReactNode {
  const { cx, cy, r, leader, balloon } = CALLOUT[props.id];
  const [[fromX, fromY], [toX, toY]] = leader;
  return (
    <g data-part={`callout-${props.id.toLowerCase()}`} aria-hidden="true">
      <circle cx={cx} cy={cy} r={r} className={LINE} strokeWidth={1.5} />
      <path
        d={`M${fromX} ${fromY}L${toX} ${toY}`}
        className={LINE}
        strokeWidth={1}
      />
      <Balloon cx={balloon.cx} cy={balloon.cy} letter={props.id} />
    </g>
  );
}

function CutPlane(): ReactNode {
  const { y, x1, x2, dash, end, ends, arrow, arrows, letter } = CUT;
  return (
    <g data-part="cut-plane" aria-hidden="true">
      <line
        data-dash=""
        x1={x1}
        y1={y}
        x2={x2}
        y2={y}
        className="stroke-ink-strong"
        strokeWidth={1}
        strokeDasharray={dash}
      />
      {ends.map((x) => (
        <line
          key={x}
          x1={x}
          y1={y}
          x2={x + end}
          y2={y}
          className="stroke-ink-strong"
          strokeWidth={4}
        />
      ))}
      {arrows.map((x) => {
        const top = y + arrow.dy;
        const mid = x + arrow.w / 2;
        return (
          <path
            key={x}
            d={`M${mid} ${top}V${top + 30}M${x} ${top + 24}L${mid} ${top + arrow.h}L${x + arrow.w} ${top + 24}Z`}
            className="fill-ink-strong stroke-ink-strong"
            strokeWidth={1.5}
            strokeLinejoin="round"
          />
        );
      })}
      {arrows.map((x) => (
        <text
          key={x}
          x={x + letter.dx}
          y={y + letter.dy + BASELINE.heading}
          className="type-heading-m fill-ink-strong"
        >
          C
        </text>
      ))}
    </g>
  );
}

function DetailLabel(props: { id: keyof typeof DETAIL_LABELS }): ReactNode {
  const { head, note, x, y, noteX } = DETAIL_LABELS[props.id];
  return (
    <>
      <text
        x={x}
        y={y + BASELINE.heading}
        className="type-heading-m fill-ink-strong"
      >
        {head}
      </text>
      <text
        x={noteX}
        y={y + 10 + BASELINE.label}
        className="type-label fill-ink-muted"
      >
        {note}
      </text>
    </>
  );
}

function Box(props: {
  box: { x: number; y: number; w: number; h: number };
}): ReactNode {
  const { x, y, w, h } = props.box;
  return (
    <rect
      x={x}
      y={y}
      width={w}
      height={h}
      className={LINE}
      strokeWidth={1.5}
      aria-hidden="true"
    />
  );
}

function Section(): ReactNode {
  return (
    <g data-part="section">
      <DetailLabel id="C" />
      <Box box={DETAIL.C} />
      {[HATCH.top, HATCH.bottom].map((band) => (
        <g key={band.y} data-part="hatch" aria-hidden="true">
          <rect
            x={band.x}
            y={band.y}
            width={band.w}
            height={band.h}
            className={LINE}
            strokeWidth={1.5}
          />
          <path
            d={hatchPath(band, HATCH.step)}
            className="fill-none stroke-ink-muted"
            strokeWidth={1}
          />
        </g>
      ))}
    </g>
  );
}

export function World(props: WorldProps): ReactNode {
  const { outer, inner } = BORDER;
  return (
    <div
      data-world=""
      className="relative h-[2000px] w-[2800px] max-[700px]:h-dvh max-[700px]:w-full"
    >
      <div
        data-sheet=""
        className="contents max-[700px]:absolute max-[700px]:top-0 max-[700px]:left-0 max-[700px]:block max-[700px]:h-[2000px] max-[700px]:w-[2800px]"
      >
        <svg
          viewBox={`0 0 ${WORLD.w} ${WORLD.h}`}
          width={WORLD.w}
          height={WORLD.h}
          className="absolute top-0 left-0 block max-[700px]:touch-none"
        >
          <rect width={WORLD.w} height={WORLD.h} className="fill-paper-base" />
          <g data-part="border" aria-hidden="true">
            <rect
              x={outer.x}
              y={outer.y}
              width={outer.w}
              height={outer.h}
              className={LINE}
              strokeWidth={1}
            />
            <rect
              x={inner.x}
              y={inner.y}
              width={inner.w}
              height={inner.h}
              className={LINE}
              strokeWidth={2.5}
            />
          </g>
          <Zones />
          <Brand />
          <Header issuer={props.issuer} />
          <text
            data-part="main-view"
            x={MAIN_VIEW.x}
            y={MAIN_VIEW.y + BASELINE.label}
            className="type-label fill-ink-muted"
          >
            MAIN VIEW · SCALE 1 : 1
          </text>
          <EdgeView />
          <CutPlane />
          <g data-part="detail-a">
            <Box box={DETAIL.A} />
            <DetailLabel id="A" />
          </g>
          <g data-part="detail-b">
            <Box box={DETAIL.B} />
            <DetailLabel id="B" />
          </g>
          <Section />
          <Notes notes={props.notes} />
          <Revisions rows={props.revisions} />
          <TitleBlock {...props.titleBlock} />
          <Wheel angle={props.wheelAngle ?? 0} />
          <Chip />
          <Pawl lift={props.pawlLift ?? 0} />
          <Callout id="A" />
          <Callout id="B" />
        </svg>
        <div
          data-layer=""
          className="pointer-events-none absolute top-0 left-0"
          style={{ width: WORLD.w, height: WORLD.h }}
        >
          {props.children}
        </div>
      </div>
      <div
        data-curtain=""
        aria-hidden="true"
        className="hidden max-[700px]:block"
      />
      <div
        data-details=""
        className="pointer-events-none absolute top-0 left-0 max-[700px]:contents"
        style={{ width: WORLD.w, height: WORLD.h }}
      >
        {props.details}
      </div>
    </div>
  );
}
