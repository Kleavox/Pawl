import type { ReactNode } from "react";

import { join } from "./classes";

export function SafetyPin(props: { className?: string }): ReactNode {
  return (
    <svg
      data-part="pin"
      aria-hidden="true"
      viewBox="0 0 40 90"
      className={join("block h-auto w-[40px] shrink-0", props.className)}
    >
      <rect
        data-rod=""
        x={12}
        y={12}
        width={16}
        height={70}
        className="fill-signal-base stroke-ink-strong"
        strokeWidth={1.5}
      />
      <rect x={2} y={0} width={36} height={12} className="fill-ink-strong" />
      <circle
        cx={20}
        cy={82}
        r={8}
        className="fill-paper-raised stroke-ink-strong"
        strokeWidth={1.5}
      />
    </svg>
  );
}
