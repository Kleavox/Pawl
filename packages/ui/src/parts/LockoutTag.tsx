import type { ReactNode } from "react";

import { join } from "./classes";

export type TagWord = "DANGER" | "HOLD" | "NOTICE";

const LOOK: Record<TagWord, { band: string; word: string; count: string }> = {
  DANGER: {
    band: "fill-state-danger",
    word: "text-paper-raised",
    count: "text-state-danger",
  },
  HOLD: {
    band: "fill-state-warn",
    word: "text-ink-strong",
    count: "text-ink-strong",
  },
  NOTICE: {
    band: "fill-ink-strong",
    word: "text-paper-raised",
    count: "text-ink-strong",
  },
};

export function LockoutTag(props: {
  word: TagWord;
  lines: readonly string[];
  countdown?: string;
  signed?: string;
  className?: string;
}): ReactNode {
  const look = LOOK[props.word];
  return (
    <div
      data-part="lockout"
      data-word={props.word}
      className={join(
        "relative inline-flex w-[132px] max-w-full min-w-0 origin-[50%_44px] flex-col",
        props.className,
      )}
    >
      <svg
        data-part="string"
        aria-hidden="true"
        viewBox="0 0 132 30"
        className="block h-[30px] w-full shrink-0 origin-top"
      >
        <path
          d="M66 0C60 10 60 20 66 30"
          className="fill-none stroke-ink-strong"
          strokeWidth={1.5}
        />
      </svg>
      <div className="relative h-[52px] shrink-0">
        <svg
          aria-hidden="true"
          viewBox="0 0 132 52"
          className="absolute inset-0 block h-full w-full"
        >
          <path
            d="M21 1L111 1L131 21L131 51L1 51L1 21Z"
            className={join("stroke-ink-strong", look.band)}
            strokeWidth={2}
            strokeLinejoin="round"
          />
          <circle
            data-part="hole"
            cx={66}
            cy={14}
            r={7}
            className="fill-paper-base stroke-ink-strong"
            strokeWidth={1.5}
          />
        </svg>
        <span
          className={join(
            "relative block min-w-0 px-[8px] pt-[25px] text-center font-display text-[20px] leading-[1.1] font-bold tracking-[0.12em] [overflow-wrap:anywhere]",
            look.word,
          )}
        >
          {props.word}
        </span>
      </div>
      <div className="flex min-w-0 flex-col border-x-2 border-b-2 border-ink-strong bg-paper-raised">
        <p className="m-0 min-w-0 px-[10px] pt-[10px] text-center font-display text-[24px] leading-[0.95] font-bold text-ink-strong [overflow-wrap:anywhere]">
          {props.lines.map((line, index) => (
            <span key={index} className="block">
              {line}
            </span>
          ))}
        </p>
        {props.countdown === undefined ? null : (
          <span
            data-part="countdown"
            role="timer"
            className={join(
              "min-w-0 pt-[6px] text-center font-mono text-[18px] leading-[1.4] [overflow-wrap:anywhere]",
              look.count,
            )}
          >
            {props.countdown}
          </span>
        )}
        <span className="type-label mx-[12px] mt-[12px] min-w-0 border-t border-ink-strong pt-[6px] pb-[10px] text-center text-ink-muted [overflow-wrap:anywhere]">
          {props.signed ?? "SIGNED: PAWL"}
        </span>
      </div>
    </div>
  );
}
