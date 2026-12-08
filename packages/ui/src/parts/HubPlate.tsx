import type { ReactNode } from "react";

import { join } from "./classes";

function Glyphs(props: { text: string }): ReactNode {
  return [...props.text].map((glyph, index) => (
    <span key={index} data-glyph="">
      {glyph}
    </span>
  ));
}

export function HubPlate(props: {
  top: string;
  bottom: string;
  className?: string;
}): ReactNode {
  return (
    <div
      data-part="hub"
      className={join(
        "inline-flex w-max flex-col items-center border-[1.5px] border-ink-strong bg-paper-raised px-[8px] py-[5px] text-center whitespace-nowrap",
        props.className,
      )}
    >
      <span data-part="hub-top" className="type-label text-ink-muted">
        <Glyphs text={props.top} />
      </span>
      <span data-part="hub-bottom" className="type-heading-m text-ink-strong">
        <Glyphs text={props.bottom} />
      </span>
    </div>
  );
}
