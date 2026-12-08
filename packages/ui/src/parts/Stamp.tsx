import type { ReactNode } from "react";

import { join } from "./classes";

export type StampKind =
  "for" | "signed" | "denied" | "copied" | "approved" | "key-cut";

const COLOUR: Record<StampKind, string> = {
  for: "text-ink-strong",
  signed: "text-state-ok",
  denied: "text-state-danger",
  copied: "text-ink-strong",
  approved: "text-state-ok",
  "key-cut": "text-ink-strong",
};

export function Stamp(props: {
  kind: StampKind;
  lines: readonly [string, string];
  className?: string;
  decorative?: boolean;
}): ReactNode {
  const [head, foot] = props.lines;
  return (
    <div
      data-part="stamp"
      data-kind={props.kind}
      aria-hidden={props.decorative ? true : undefined}
      className={join(
        "pointer-events-none inline-flex max-w-full min-w-0 flex-col border-[2.5px] border-current p-[3px] opacity-[0.92]",
        COLOUR[props.kind],
        props.className,
      )}
    >
      <div className="flex min-w-0 flex-col items-center gap-[1px] border border-current px-[14px] pt-[6px] pb-[7px] text-center">
        <span className="min-w-0 font-display text-[24px] leading-[1.1] font-bold tracking-[0.1em] uppercase [overflow-wrap:anywhere]">
          {head}
        </span>
        <span className="type-label min-w-0 [overflow-wrap:anywhere]">
          {foot}
        </span>
      </div>
    </div>
  );
}
