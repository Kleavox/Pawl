import { Detail } from "../world/Detail";
import { DETAIL_N, NOTES, SHEETS } from "../world/geometry";
import { FIRST_LETTER, revisionOf } from "../world/revision";
import { SheetFrame, SheetTitleBlock } from "../world/Sheet";
import { EFFECTIVE, Privacy, Terms } from "./notes";
import { renderWorldPage } from "./WorldPage";

type Which = "privacy" | "terms";

interface SheetPageOptions {
  issuer: string;
  build?: string;
  root: string;
  contact: string;
  which: Which;
}

const SET = {
  privacy: { no: 2, title: "Privacy", name: "PRIVACY", note: 3 },
  terms: { no: 3, title: "Terms of use", name: "TERMS OF USE", note: 4 },
} as const;

const OTHER = { privacy: "terms", terms: "privacy" } as const;

const STACK =
  "grid grid-cols-[minmax(0,1fr)] pb-[120px] max-[700px]:flex max-[700px]:pb-[20px]";

const LAID =
  "relative box-border min-w-0 border border-rule-faint bg-paper-base [grid-area:1/1]";

const PAGE =
  "flex min-h-[2000px] flex-col gap-[56px] pt-[96px] pr-[96px] pb-[42.5px] pl-[96px] max-[700px]:min-h-0 max-[700px]:gap-[28px] max-[700px]:border-0 max-[700px]:bg-transparent max-[700px]:p-0";

export function renderSheetPage(options: SheetPageOptions): string {
  const which = options.which;
  const set = SET[which];
  const other = OTHER[which];
  const below = SET[other];
  const facts = {
    root: options.root,
    host: new URL(options.issuer).host,
    contact: options.contact,
  };
  const rev = revisionOf(FIRST_LETTER, options.build);
  const block = (sheet: Which, linked: boolean) => (
    <SheetTitleBlock
      title={`PAWL — ${SET[sheet].name}`}
      sheet={SET[sheet].no}
      rev={rev}
      effective={EFFECTIVE.short}
      contact={options.contact}
      linked={linked}
    />
  );
  return renderWorldPage({
    title: `${set.title} · Pawl`,
    page: "sheet",
    framing: "SHEET",
    issuer: options.issuer,
    build: options.build,
    reading: true,
    children: (
      <div
        data-enter="marker"
        aria-hidden="true"
        className="absolute bg-signal-base"
        style={{
          left: DETAIL_N.x - 1.5,
          top: NOTES.items[set.note]!.y - 1,
          width: 3,
          height: 17,
        }}
      />
    ),
    details: (
      <Detail
        at="SHEET"
        as="main"
        grow
        label={["PWL-001", `SHEET ${set.no} OF 3 · ${set.name}`]}
        className={STACK}
      >
        <a
          data-under=""
          data-sheet-no={below.no}
          data-enter="under"
          href={`/${other}`}
          tabIndex={-1}
          aria-hidden="true"
          className={`${LAID} block max-[700px]:hidden`}
          style={{ top: SHEETS.under, left: SHEETS.under }}
        >
          <SheetFrame />
          <div className="absolute right-[42.5px] bottom-[42.5px]">
            {block(other, false)}
          </div>
        </a>
        <article
          data-sheet-no={set.no}
          data-enter="sheet"
          aria-labelledby="sheet-title"
          className={`${LAID} ${PAGE}`}
        >
          <SheetFrame />
          <div className="relative flex min-w-0 items-start justify-between gap-[32px] max-[700px]:flex-col max-[700px]:gap-[14px]">
            <div className="flex min-w-0 flex-col gap-[14px]">
              <p className="m-0 font-mono text-[15px] font-medium tracking-[0.08em] text-ink-muted max-[700px]:hidden">
                {`DWG PWL-001 · SHEET ${set.no} OF 3 · ${set.name}`}
              </p>
              <h1
                id="sheet-title"
                className="type-display-xl m-0 min-w-0 text-ink-strong max-[700px]:text-[44px]"
              >
                {set.title}
              </h1>
            </div>
            <nav
              aria-label="The drawing set"
              className="flex shrink-0 flex-col items-end gap-[10px] pt-[2px] font-mono text-[16px] font-medium tracking-[0.06em] text-ink-strong uppercase max-[700px]:flex-row max-[700px]:flex-wrap max-[700px]:gap-x-[18px] max-[700px]:gap-y-[6px] max-[700px]:pt-0 max-[700px]:text-[13px]"
            >
              <a href="/" className="underline">
                ‹ Sheet 1 · the drawing
              </a>
              <a href={`/${other}`} className="underline">
                {`See sheet ${below.no} · ${below.title} ›`}
              </a>
            </nav>
          </div>
          {which === "privacy" ? <Privacy {...facts} /> : <Terms {...facts} />}
          <div className="relative mt-auto -mr-[53.5px] flex justify-end pt-[24px] max-[700px]:mr-0 max-[700px]:pt-0">
            {block(which, true)}
          </div>
        </article>
      </Detail>
    ),
  });
}
