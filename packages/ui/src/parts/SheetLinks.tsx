import type { ReactNode } from "react";

export const NEW_TAB = {
  target: "_blank",
  rel: "noopener noreferrer",
} as const;

export const SHEET_LINK =
  "text-ink-strong underline decoration-ink-muted underline-offset-[3px] hover:decoration-signal-base focus-visible:decoration-signal-base";

const LINE = `${SHEET_LINK} inline-flex min-h-[24px] items-center`;

export function SheetLinks(props: { newTab?: boolean }): ReactNode {
  const tab = props.newTab === true ? NEW_TAB : undefined;
  return (
    <div
      data-part="sheet-links"
      className="type-label m-0 hidden shrink-0 flex-wrap items-center gap-x-[24px] max-[700px]:flex"
    >
      <a href="/privacy" {...tab} className={LINE}>
        SHEET 2 · PRIVACY
      </a>
      <a href="/terms" {...tab} className={LINE}>
        SHEET 3 · TERMS
      </a>
    </div>
  );
}
