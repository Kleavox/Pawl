import type { ReactNode } from "react";

import { join } from "./classes";

export function StickyNote(props: {
  title: string;
  body: string;
  signature: string;
  className?: string;
}): ReactNode {
  return (
    <div
      data-part="note"
      className={join(
        "inline-flex min-h-[210px] w-[240px] max-w-full min-w-0 flex-col gap-[10px] bg-signal-soft px-[20px] pt-[24px] pb-[20px] shadow-[2px_6px_10px_0_color-mix(in_srgb,var(--color-ink-strong)_18%,transparent)]",
        props.className,
      )}
    >
      <p className="m-0 min-w-0 font-display text-[26px] leading-[1.1] font-bold text-ink-strong [overflow-wrap:anywhere]">
        {props.title}
      </p>
      <p className="type-data m-0 min-w-0 text-ink-body [overflow-wrap:anywhere]">
        {props.body}
      </p>
      <p className="type-data m-0 min-w-0 text-ink-muted [overflow-wrap:anywhere]">
        {props.signature}
      </p>
    </div>
  );
}
