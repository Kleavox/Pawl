import type { CSSProperties, ReactNode } from "react";

import { domainOf } from "../domain";
import { SafetyHole, SafetyPin, SafetyRod } from "../parts/SafetyPin";
import {
  arrowhead,
  BASELINE,
  BORDER,
  CALLOUT,
  CUT,
  DETAIL,
  DETAIL_LABELS,
  EDGE_VIEW,
  edgeHoles,
  HATCH,
  HATCHING,
  HEADER,
  HIDDEN_DASH,
  hatchPath,
  ITEM_BALLOONS,
  MAIN_VIEW,
  MARK,
  pitchDimension,
  type Plate,
  POINTER_D,
  WHEEL,
  WORLD,
  ZONES,
} from "./geometry";
import { Chip } from "./Chip";
import { DetailD } from "./DetailD";
import { Lug, Spring } from "./Frame";
import { Notes } from "./Notes";
import { PartsList } from "./PartsList";
import { Pawl } from "./Pawl";
import { type Slide, slideTransform } from "./ride";
import { Revisions, type RevisionRow } from "./Revisions";
import { TitleBlock, type TitleBlockProps } from "./TitleBlock";
import { HiddenLines, Train, TrainClips } from "./Train";
import { Wheel, WheelAxes } from "./Wheel";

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
  return (
    <g data-part="brand">
      <g transform={`translate(${x} ${y}) scale(${h / MARK.size})`}>
        <path
          d={MARK.wheel}
          className="fill-paper-raised stroke-ink-strong"
          strokeWidth={MARK.wheelStroke}
          strokeLinejoin="round"
        />
        <circle
          {...MARK.hub}
          className="fill-none stroke-ink-strong"
          strokeWidth={MARK.wheelStroke}
        />
        <path
          d={MARK.pawl}
          className="fill-signal-base stroke-ink-strong"
          strokeWidth={MARK.pawlStroke}
          strokeLinejoin="round"
        />
        <circle
          {...MARK.pin}
          className="fill-signal-base stroke-ink-strong"
          strokeWidth={MARK.pawlStroke}
        />
        <circle {...MARK.dot} className="fill-ink-strong" />
      </g>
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

const HIDDEN = "fill-none stroke-ink-muted";

function rulesAt(x1: number, x2: number, ys: readonly number[]): string {
  return ys.map((y) => `M${x1} ${y}H${x2}`).join("");
}

function slidStyle(slide: Slide, degrees: number): CSSProperties {
  return { transform: slideTransform(slide, degrees) };
}

function EdgePlate(props: {
  plate: Plate;
  lift: number;
  className: string;
}): ReactNode {
  const { x, w, top, bottom } = EDGE_VIEW[props.plate];
  const name = `edge-${props.plate}`;
  const stretch: Slide = { ratio: 1, phase: 0, plate: props.plate, edge: null };
  return (
    <>
      <g
        data-part={name}
        data-follows="pawl"
        data-slide=""
        data-plate={props.plate}
        style={{
          transformBox: "view-box",
          transformOrigin: `0px ${top}px`,
          ...slidStyle(stretch, props.lift),
        }}
      >
        <rect
          x={x}
          y={top}
          width={w}
          height={bottom - top}
          className={props.className}
        />
        <path
          d={`M${x} ${top}V${bottom}M${x + w} ${top}V${bottom}`}
          className="fill-none stroke-ink-strong"
          strokeWidth={1.5}
        />
      </g>
      {(["top", "bottom"] as const).map((edge) => (
        <path
          key={edge}
          data-part={`${name}-edge`}
          data-follows="pawl"
          data-slide=""
          data-plate={props.plate}
          data-edge={edge}
          d={rulesAt(x, x + w, [edge === "top" ? top : bottom])}
          style={slidStyle({ ...stretch, edge }, props.lift)}
          className="fill-none stroke-ink-strong"
          strokeWidth={1.5}
          strokeLinecap="square"
        />
      ))}
    </>
  );
}

function EdgeView(props: { wheel: number; lift: number }): ReactNode {
  const { disc, root, boss, bore, axis, lug, pivot, projection, label } =
    EDGE_VIEW;
  const faces = [disc.x, disc.x + disc.w] as const;
  return (
    <g data-part="edge-view" aria-hidden="true">
      <path
        data-projection=""
        d={rulesAt(projection.x1, projection.x2, projection.ys)}
        className="fill-none stroke-rule-faint"
        strokeWidth={1}
      />
      <rect
        data-lug=""
        x={lug.x}
        y={lug.y}
        width={lug.w}
        height={lug.h}
        fill={`url(#${HATCHING.id})`}
        className="stroke-ink-strong"
        strokeWidth={1.5}
      />
      <rect
        data-disc=""
        x={disc.x}
        y={disc.y}
        width={disc.w}
        height={disc.h}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={1.5}
      />
      <path
        data-root=""
        d={rulesAt(...faces, root)}
        className={HIDDEN}
        strokeWidth={1}
        strokeDasharray={HIDDEN_DASH}
      />
      <rect
        data-boss=""
        x={boss.x}
        y={boss.y}
        width={boss.w}
        height={boss.h}
        className="fill-paper-base stroke-ink-strong"
        strokeWidth={1.5}
      />
      <path
        data-bore=""
        d={rulesAt(boss.x, boss.x + boss.w, bore)}
        className={HIDDEN}
        strokeWidth={1}
        strokeDasharray={HIDDEN_DASH}
      />
      {edgeHoles().map((hole) => (
        <path
          key={`${hole.phase} ${hole.at}`}
          data-part="edge-hole"
          data-follows="wheel"
          data-slide=""
          data-ratio={hole.at}
          data-phase={hole.phase}
          data-index={hole.index ? "" : undefined}
          d={rulesAt(...faces, [WHEEL.cy - hole.r, WHEEL.cy + hole.r])}
          style={
            {
              ...slidStyle(
                { ratio: hole.at, phase: hole.phase, plate: null, edge: null },
                props.wheel,
              ),
              "--reach": hole.at,
              "--phase": hole.phase,
            } as CSSProperties
          }
          className={HIDDEN}
          strokeWidth={1}
          strokeDasharray={HIDDEN_DASH}
        />
      ))}
      <path
        d={`M${axis.x1} ${axis.y}H${axis.x2}`}
        className="fill-none stroke-ink-muted"
        strokeWidth={1}
        strokeDasharray={CUT.dash}
      />
      <EdgePlate
        plate="spring"
        lift={props.lift}
        className="fill-paper-raised"
      />
      <EdgePlate plate="pawl" lift={props.lift} className="fill-signal-base" />
      <rect
        data-pivot=""
        x={pivot.x1}
        y={pivot.y - pivot.r}
        width={pivot.x2 - pivot.x1}
        height={2 * pivot.r}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={1.5}
      />
      <path
        d={`M${pivot.x1} ${pivot.y}H${pivot.x2}`}
        className="fill-none stroke-ink-muted"
        strokeWidth={1}
        strokeDasharray={CUT.dash}
      />
      <SafetyRod />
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

function Balloon(props: {
  cx: number;
  cy: number;
  letter: string;
  part?: string;
}): ReactNode {
  return (
    <g data-part={props.part ?? "balloon"}>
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
    <g
      data-part={`callout-${props.id.toLowerCase()}`}
      aria-hidden="true"
      className="pointer-events-none"
    >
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

function Items(): ReactNode {
  return (
    <g data-part="items" aria-hidden="true" className="pointer-events-none">
      {ITEM_BALLOONS.map(({ item, at, to }) => (
        <g key={item}>
          <path
            d={`M${to.x} ${to.y}L${at.x} ${at.y}`}
            className={LINE}
            strokeWidth={1}
          />
          <circle cx={to.x} cy={to.y} r={3} className="fill-ink-strong" />
          <Balloon
            cx={at.x}
            cy={at.y}
            letter={String(item)}
            part="item-balloon"
          />
        </g>
      ))}
    </g>
  );
}

function Pointer(): ReactNode {
  const { from, to, head, label } = POINTER_D;
  return (
    <g data-part="pointer-d" aria-hidden="true" className="pointer-events-none">
      <path
        d={`M${from.x} ${from.y}L${to.x} ${to.y}`}
        className={LINE}
        strokeWidth={1}
      />
      <path
        d={arrowhead(from, to, head.length, head.half)}
        className="fill-ink-strong"
      />
      <text x={label.x} y={label.y} className="type-heading-m fill-ink-strong">
        D
      </text>
    </g>
  );
}

function PitchDimension(): ReactNode {
  const { arc, extensions, angle, note } = pitchDimension();
  return (
    <g
      data-part="pitch-dimension"
      aria-hidden="true"
      className="pointer-events-none"
    >
      <path d={arc} className={LINE} strokeWidth={1} />
      <path
        d={extensions}
        className="fill-none stroke-rule-faint"
        strokeWidth={1}
      />
      <text x={angle.x} y={angle.y} className="type-data fill-ink-body">
        {angle.text}
      </text>
      <text x={note.x} y={note.y} className="type-data fill-ink-muted">
        {note.text}
      </text>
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
        data-stop={props.id}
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
      className="relative h-[2000px] w-[2800px] phone:h-dvh phone:w-full"
    >
      <div
        data-sheet=""
        className="contents phone:absolute phone:top-0 phone:left-0 phone:block phone:h-[2000px] phone:w-[2800px]"
      >
        <svg
          viewBox={`0 0 ${WORLD.w} ${WORLD.h}`}
          width={WORLD.w}
          height={WORLD.h}
          className="absolute top-0 left-0 block phone:touch-none"
        >
          <defs>
            <pattern
              id={HATCHING.id}
              width={HATCHING.pitch}
              height={HATCHING.pitch}
              patternUnits="userSpaceOnUse"
              patternTransform={`rotate(${HATCHING.angle})`}
            >
              <line
                x1={0}
                y1={0}
                x2={0}
                y2={HATCHING.pitch}
                className="stroke-ink-strong"
                strokeWidth={1}
              />
            </pattern>
            <TrainClips />
          </defs>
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
            data-stop="MAIN"
            x={MAIN_VIEW.x}
            y={MAIN_VIEW.y + BASELINE.label}
            className="type-label fill-ink-muted"
          >
            MAIN VIEW · SCALE 1 : 1
          </text>
          <EdgeView wheel={props.wheelAngle ?? 0} lift={props.pawlLift ?? 0} />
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
          <DetailD wheel={props.wheelAngle ?? 0} lift={props.pawlLift ?? 0} />
          <Notes notes={props.notes} />
          <Revisions rows={props.revisions} />
          <PartsList />
          <TitleBlock {...props.titleBlock} />
          <Train angle={props.wheelAngle ?? 0} />
          <Lug />
          <Wheel angle={props.wheelAngle ?? 0} />
          <HiddenLines angle={props.wheelAngle ?? 0} />
          <WheelAxes />
          <Chip />
          <SafetyHole />
          <Pawl lift={props.pawlLift ?? 0} />
          <Spring lift={props.pawlLift ?? 0} />
          <SafetyPin />
          <Callout id="A" />
          <Callout id="B" />
          <PitchDimension />
          <Pointer />
          <Items />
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
        data-details=""
        className="pointer-events-none absolute top-0 left-0 phone:contents"
        style={{ width: WORLD.w, height: WORLD.h }}
      >
        {props.details}
      </div>
    </div>
  );
}
