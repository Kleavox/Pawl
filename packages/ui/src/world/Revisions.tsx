import type { ReactNode } from "react";

import { BASELINE, REVISION_GRID, REVISIONS } from "./geometry";

export interface RevisionRow {
  rev: string;
  description: string;
  date: string;
}

const HEAD = "type-label truncate px-[12px] py-0 text-left text-ink-muted";

const CELL = "type-data truncate px-[12px] py-0 text-ink-strong";

const COLUMNS = ["w-[50px]", "w-[210px]", "w-[80px]"] as const;

export function Revisions(props: { rows?: readonly RevisionRow[] }): ReactNode {
  const { x, y, w, h } = REVISIONS;
  const { head, row, rows, columns, titleY } = REVISION_GRID;
  const filled = Array.from({ length: rows }, (_, at) => props.rows?.[at]);
  const rowLines = Array.from(
    { length: rows - 1 },
    (_, at) => y + head + row * (at + 1),
  );
  const columnLines = [x + columns[0], x + columns[0] + columns[1]];
  return (
    <g data-part="revisions">
      <text
        data-stop="TABLE"
        x={x}
        y={titleY + BASELINE.label}
        className="type-label fill-ink-strong"
      >
        REVISIONS · RECENT SIGN-INS
      </text>
      <rect
        x={x}
        y={y}
        width={w}
        height={h}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={1.5}
        aria-hidden="true"
      />
      <path
        d={`M${x} ${y + head}H${x + w}`}
        className="fill-none stroke-ink-strong"
        strokeWidth={1.5}
        aria-hidden="true"
      />
      <path
        d={`${rowLines.map((line) => `M${x} ${line}H${x + w}`).join("")}${columnLines.map((line) => `M${line} ${y}V${y + h}`).join("")}`}
        className="fill-none stroke-rule-faint"
        strokeWidth={1}
        aria-hidden="true"
      />
      <foreignObject x={x} y={y} width={w} height={h}>
        <table className="w-full table-fixed border-collapse">
          <colgroup>
            {COLUMNS.map((width) => (
              <col key={width} className={width} />
            ))}
          </colgroup>
          <thead>
            <tr className="h-[30px]">
              <th className={HEAD}>REV</th>
              <th className={HEAD}>DESCRIPTION</th>
              <th className={HEAD}>DATE</th>
            </tr>
          </thead>
          <tbody>
            {filled.map((line, at) => (
              <tr key={at} className="h-[45px]">
                <td className={CELL}>{line?.rev}</td>
                <td className={CELL} title={line?.description}>
                  {line?.description}
                </td>
                <td className={CELL}>{line?.date}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </foreignObject>
    </g>
  );
}
