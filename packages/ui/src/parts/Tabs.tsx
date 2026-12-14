import { useRef, type KeyboardEvent, type ReactNode } from "react";

import { FOCUS, join } from "./classes";

export interface TabItem {
  id: string;
  label: string;
}

function split(label: string): ReactNode {
  const at = label.indexOf(" ");
  if (at < 0) return label;
  return (
    <>
      <span>{label.slice(0, at)}</span> <span>{label.slice(at + 1)}</span>
    </>
  );
}

export function Tabs(props: {
  label: string;
  tabs: readonly TabItem[];
  current: string;
  onSelect: (id: string) => void;
}): ReactNode {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const last = props.tabs.length - 1;
  const matched = props.tabs.some((tab) => tab.id === props.current);

  const select = (id: string): void => {
    if (id !== props.current) props.onSelect(id);
  };

  const go = (to: number): void => {
    const at = Math.min(Math.max(to, 0), last);
    const tab = props.tabs[at];
    if (tab === undefined) return;
    select(tab.id);
    refs.current[at]?.focus();
  };

  const keyDown = (event: KeyboardEvent, from: number): void => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const targets: Record<string, number> = {
      ArrowLeft: from - 1,
      ArrowRight: from + 1,
      Home: 0,
      End: last,
    };
    const to = targets[event.key];
    if (to === undefined) return;
    event.preventDefault();
    go(to);
  };

  return (
    <div
      role="tablist"
      aria-label={props.label}
      data-part="tabs"
      className="flex min-w-0 flex-wrap gap-x-[20px] gap-y-[6px] phone:flex-nowrap phone:justify-between phone:gap-x-[8px]"
    >
      {props.tabs.map((tab, index) => {
        const current = tab.id === props.current;
        return (
          <button
            key={tab.id}
            ref={(node) => {
              refs.current[index] = node;
            }}
            id={`tab-${tab.id}`}
            data-part="tab"
            data-current={current ? "" : undefined}
            type="button"
            role="tab"
            aria-selected={current}
            tabIndex={current || (!matched && index === 0) ? 0 : -1}
            onClick={() => select(tab.id)}
            onKeyDown={(event) => keyDown(event, index)}
            className={join(
              "type-label flex min-w-0 flex-col gap-[10px] border-0 bg-transparent px-0 pt-[10px] pb-0 text-left [overflow-wrap:anywhere]",
              FOCUS,
              "focus-visible:outline-ink-strong",
              current ? "text-ink-strong" : "text-ink-muted",
            )}
          >
            <span className="min-w-0 phone:flex phone:flex-col">
              {split(tab.label)}
            </span>
            <span
              aria-hidden="true"
              className={join(
                "h-[3px] w-full shrink-0",
                current ? "bg-signal-base" : "bg-transparent",
              )}
            />
          </button>
        );
      })}
    </div>
  );
}
