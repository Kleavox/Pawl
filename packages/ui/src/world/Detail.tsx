import type { CSSProperties, ReactNode } from "react";

import {
  DETAIL,
  DETAIL_N,
  DETAIL_OFF,
  DETAIL_SHEET,
  DETAIL_TABLE,
} from "./geometry";

const AT = {
  ...DETAIL,
  N: DETAIL_N,
  OFF: DETAIL_OFF,
  TABLE: DETAIL_TABLE,
  SHEET: DETAIL_SHEET,
} as const;

const CARD: Readonly<Record<keyof typeof AT, readonly [string, string]>> = {
  A: ["DETAIL A", "SIGN-IN"],
  B: ["DETAIL B", "YOUR KEY"],
  C: ["SECTION C–C", "WHAT CROSSES OVER"],
  N: ["NOTES", "FROM THE DRAWING"],
  OFF: ["SHEET 4 OF 3", "NOT ON THIS DRAWING"],
  TABLE: ["DETAIL B", "REVISIONS"],
  SHEET: ["PWL-001", "THE DRAWING SET"],
};

const BOX =
  "pointer-events-auto absolute box-border top-(--dy) left-(--dx) w-(--dw)";

const CARD_BOX =
  "phone:fixed phone:top-(--card-y) phone:right-0 phone:bottom-0 phone:left-(--card-x) phone:h-auto phone:w-auto phone:flex-col phone:gap-[16px] phone:overflow-x-clip phone:overflow-y-auto phone:overscroll-contain phone:border-t-(length:--card-line) phone:border-rule-strong phone:bg-paper-raised phone:px-(--card-pad) phone:pt-[20px] phone:pb-[calc(20px+var(--kb))] phone:scroll-pt-[48px] phone:scroll-pb-[calc(20px+var(--kb))]";

export function Detail(props: {
  at: keyof typeof AT;
  label?: readonly [string, string];
  as?: "div" | "main";
  grow?: boolean;
  className?: string;
  children?: ReactNode;
}): ReactNode {
  const { x, y, w, h } = AT[props.at];
  const [head, note] = props.label ?? CARD[props.at];
  const Tag = props.as ?? "div";
  return (
    <Tag
      data-detail={props.at}
      className={[
        BOX,
        props.grow === true ? "h-auto" : "h-(--dh)",
        CARD_BOX,
        props.className,
      ]
        .filter((each) => each !== undefined)
        .join(" ")}
      style={
        {
          "--dx": `${x}px`,
          "--dy": `${y}px`,
          "--dw": `${w}px`,
          "--dh": `${h}px`,
        } as CSSProperties
      }
    >
      <p
        data-part="card-label"
        aria-hidden="true"
        className="m-0 hidden shrink-0 items-baseline gap-[8px] phone:flex"
      >
        <span className="font-display text-[16px] leading-none font-bold text-ink-strong">
          {head}
        </span>{" "}
        <span className="type-label text-ink-muted">{`· ${note}`}</span>
      </p>
      {props.children}
    </Tag>
  );
}
