import { Rack } from "../parts/Rack";
import { Detail } from "../world/Detail";
import { DETAIL_N, NOTES } from "../world/geometry";
import { Privacy, Terms } from "./notes";
import { renderWorldPage } from "./WorldPage";

type NoteKind = "privacy" | "terms";

interface NotesPageOptions {
  issuer: string;
  build?: string;
  root: string;
  contact: string;
  which: NoteKind;
}

const WORDS = {
  privacy: { tag: "NOTE 4 · PRIVACY", title: "Privacy", at: 3, other: "terms" },
  terms: {
    tag: "NOTE 5 · TERMS",
    title: "Terms of use",
    at: 4,
    other: "privacy",
  },
} as const;

const OTHER_TITLE = { privacy: "Privacy", terms: "Terms of use" } as const;

export function renderNotesPage(options: NotesPageOptions): string {
  const words = WORDS[options.which];
  const facts = {
    root: options.root,
    host: new URL(options.issuer).host,
    contact: options.contact,
  };
  const marker = NOTES.items[words.at]!.y;
  return renderWorldPage({
    title: `${words.title} · Pawl`,
    page: "notes",
    framing: "N",
    issuer: options.issuer,
    build: options.build,
    reading: true,
    children: (
      <div
        data-enter="marker"
        aria-hidden="true"
        className="absolute bg-signal-base"
        style={{ left: DETAIL_N.x - 1.5, top: marker, width: 3, height: 36 }}
      />
    ),
    details: (
      <Detail
        at="N"
        as="main"
        grow
        label={["NOTES", words.title.toUpperCase()]}
        className="flex min-w-0 flex-col gap-[10px] border border-rule-strong bg-paper-raised p-[12px]"
      >
        <Rack teeth={[]} tag={words.tag} />
        <h1 className="type-heading-m m-0 min-w-0 text-ink-strong">
          {words.title}
        </h1>
        {options.which === "privacy" ? (
          <Privacy {...facts} />
        ) : (
          <Terms {...facts} />
        )}
        <p className="type-body-s m-0 mt-[14px] flex min-w-0 flex-wrap gap-x-[16px] gap-y-[4px] text-ink-strong">
          <a href="/" className="underline">
            ‹ Back to the drawing
          </a>
          <a href={`/notes/${words.other}`} className="underline">
            {`Also: ${OTHER_TITLE[words.other]} ›`}
          </a>
        </p>
      </Detail>
    ),
  });
}
