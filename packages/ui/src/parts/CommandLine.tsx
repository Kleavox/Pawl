import { useLayoutEffect, useRef, type ReactNode } from "react";

import { join } from "./classes";

export function CommandLine(props: {
  history: readonly string[];
  value: string;
  onChange: (value: string) => void;
  onSubmit: (value: string) => void;
  className?: string;
}): ReactNode {
  const list = useRef<HTMLOListElement>(null);
  useLayoutEffect(() => {
    if (list.current !== null)
      list.current.scrollTop = list.current.scrollHeight;
  }, [props.history]);
  return (
    <form
      data-part="command"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSubmit(props.value);
      }}
      className={join(
        "type-data flex max-h-[40vh] w-full min-w-0 flex-col gap-[4px] bg-ink-strong px-[16px] pt-[10px] pb-[12px] text-paper-raised",
        props.className,
      )}
    >
      <ol
        ref={list}
        aria-live="polite"
        className="m-0 flex min-h-0 min-w-0 list-none flex-col gap-[4px] overflow-y-auto p-0 text-paper-sunk"
      >
        {props.history.map((line, index) => (
          <li
            key={index}
            className="min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]"
          >
            {line}
          </li>
        ))}
      </ol>
      <label className="relative block min-w-0 whitespace-pre-wrap [overflow-wrap:anywhere]">
        <span aria-hidden="true">Command: {props.value}</span>
        <span data-part="caret" aria-hidden="true">
          █
        </span>
        <input
          aria-label="Command"
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          className="absolute inset-0 h-full w-full cursor-text border-0 bg-transparent p-0 opacity-0 outline-none"
        />
      </label>
    </form>
  );
}
