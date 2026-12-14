import type { ReactNode } from "react";

export const SHEET_LINK =
  "text-ink-strong underline decoration-ink-muted underline-offset-[3px] hover:decoration-signal-base focus-visible:decoration-signal-base";

const LINE = `${SHEET_LINK} inline-flex min-h-[24px] items-center`;

export function SheetLinks(): ReactNode {
  return (
    <div
      data-part="sheet-links"
      className="type-label m-0 hidden shrink-0 flex-wrap items-center gap-x-[24px] max-[700px]:flex"
    >
      <a href="/privacy" className={LINE}>
        SHEET 2 · PRIVACY
      </a>
      <a href="/terms" className={LINE}>
        SHEET 3 · TERMS
      </a>
    </div>
  );
}
