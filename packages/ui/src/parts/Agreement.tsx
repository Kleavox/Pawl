import type { ReactNode } from "react";

import { NEW_TAB, SHEET_LINK } from "./SheetLinks";

const LINK = `${SHEET_LINK} -my-[4px] inline-block py-[4px]`;

export function Agreement(): ReactNode {
  return (
    <p className="type-body-s m-0 min-w-0 text-ink-body [overflow-wrap:anywhere]">
      By making a key or signing in, you accept the{" "}
      <a href="/terms" {...NEW_TAB} className={LINK}>
        terms
      </a>{" "}
      and the{" "}
      <a href="/privacy" {...NEW_TAB} className={LINK}>
        privacy note
      </a>
      .
    </p>
  );
}
