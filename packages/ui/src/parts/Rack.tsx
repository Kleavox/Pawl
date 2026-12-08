import type { ReactNode } from "react";

export type ToothState = "done" | "current" | "todo";

const FACE: Record<ToothState, string> = {
  done: "fill-ink-strong stroke-ink-strong",
  current: "fill-signal-base stroke-ink-strong",
  todo: "fill-none stroke-rule-faint",
};

function Tooth(props: { state: ToothState }): ReactNode {
  return (
    <svg
      data-part="tooth"
      data-state={props.state}
      viewBox="0 0 44 24"
      className="block h-auto w-[31px] shrink-0 [transform-box:fill-box] origin-center max-[700px]:w-[22px]"
    >
      <path
        d="M1 3L1 23L40 23Z"
        className={FACE[props.state]}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Rack(props: {
  teeth: readonly ToothState[];
  tag: string;
}): ReactNode {
  return (
    <div
      data-part="rack"
      className="flex min-w-0 flex-wrap items-center gap-x-[10px] gap-y-[6px]"
    >
      {props.teeth.length > 0 ? (
        <div aria-hidden="true" className="flex shrink-0 gap-[4px]">
          {props.teeth.map((state, index) => (
            <Tooth key={index} state={state} />
          ))}
        </div>
      ) : null}
      <p
        data-part="rack-tag"
        className="type-label m-0 min-w-0 text-ink-muted [overflow-wrap:anywhere]"
      >
        {props.tag}
      </p>
    </div>
  );
}
