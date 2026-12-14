import type { ReactNode } from "react";

import { PARTS_LIST } from "./geometry";

const ROWS = [
  ["ITEM", "PART", "MATL", "QTY"],
  ["1", "RATCHET WHEEL z24", "C45", "1"],
  ["2", "PAWL", "C45 HRD", "1"],
  ["3", "LEAF SPRING", "SPRING STL", "1"],
  ["4", "GEAR z28 m20", "C45", "1"],
  ["5", "PINION z10 m20", "C45", "1"],
  ["6", "DRIVE GEAR z14 + CRANK", "C45", "1"],
  ["7", "FRAME LUG", "S235", "1"],
  ["8", "SAFETY PIN", "C45 HRD", "1"],
] as const;

export function PartsList(): ReactNode {
  const { x, y, w, row, pad, columns, title } = PARTS_LIST;
  const lefts = [0, ...columns];
  return (
    <g
      data-part="parts-list"
      aria-hidden="true"
      className="pointer-events-none"
    >
      <text
        data-stop="PARTS"
        x={x}
        y={y - title}
        className="type-label fill-ink-strong"
      >
        PARTS LIST
      </text>
      {ROWS.map((cells, at) => (
        <g key={cells[0]} data-row="">
          <rect
            x={x}
            y={y + row * at}
            width={w}
            height={row}
            className={`${at === 0 ? "fill-paper-sunk" : "fill-paper-raised"} stroke-ink-strong`}
            strokeWidth={1}
          />
          {cells.map((cell, column) => (
            <text
              key={lefts[column]}
              x={x + lefts[column]! + pad}
              y={y + row * at + row / 2}
              dominantBaseline="central"
              className="type-label fill-ink-strong"
            >
              {cell}
            </text>
          ))}
        </g>
      ))}
      <path
        d={columns
          .map((at) => `M${x + at} ${y}V${y + row * ROWS.length}`)
          .join("")}
        className="fill-none stroke-ink-strong"
        strokeWidth={1}
      />
    </g>
  );
}
