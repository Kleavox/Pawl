import type { ReactNode } from "react";

import { join } from "./classes";

const CORNER = "absolute h-[12px] w-[12px] border-signal-base";

export function FocusMarks(props: {
  children: ReactNode;
  className?: string;
}): ReactNode {
  return (
    <div
      data-part="focus-frame"
      className={join("group/marks relative min-w-0", props.className)}
    >
      {props.children}
      <span
        data-part="focus"
        aria-hidden="true"
        className="pointer-events-none absolute inset-[-9px] opacity-0 group-has-[:focus-visible]/marks:opacity-100"
      >
        <span className={join(CORNER, "top-0 left-0 border-t-2 border-l-2")} />
        <span className={join(CORNER, "top-0 right-0 border-t-2 border-r-2")} />
        <span
          className={join(CORNER, "bottom-0 left-0 border-b-2 border-l-2")}
        />
        <span
          className={join(CORNER, "right-0 bottom-0 border-r-2 border-b-2")}
        />
      </span>
    </div>
  );
}
