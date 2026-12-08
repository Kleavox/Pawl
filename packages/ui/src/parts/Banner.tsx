import type { ReactNode } from "react";

import { join } from "./classes";

export type BannerKind = "info" | "error" | "success";

const KIND: Record<
  BannerKind,
  { box: string; word: string; role: "status" | "alert" }
> = {
  info: {
    box: "border-signal-base bg-paper-raised",
    word: "text-ink-muted",
    role: "status",
  },
  error: {
    box: "border-state-danger bg-state-danger-soft",
    word: "text-state-danger",
    role: "alert",
  },
  success: {
    box: "border-state-ok bg-paper-raised",
    word: "text-state-ok",
    role: "status",
  },
};

export function Banner(props: {
  kind: BannerKind;
  word: ReactNode;
  children: ReactNode;
}): ReactNode {
  const { box, word, role } = KIND[props.kind];
  return (
    <div
      data-part="banner"
      data-kind={props.kind}
      role={role}
      className={join(
        "flex min-w-0 flex-col gap-[2px] border-l-[4px] py-[12px] pr-[16px] pl-[12px]",
        box,
      )}
    >
      <span
        data-part="word"
        className={join("type-label min-w-0 [overflow-wrap:anywhere]", word)}
      >
        {props.word}
      </span>
      <span className="type-body-s min-w-0 text-ink-strong [overflow-wrap:anywhere]">
        {props.children}
      </span>
    </div>
  );
}
