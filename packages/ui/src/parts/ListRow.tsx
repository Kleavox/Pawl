import type { ReactNode } from "react";

export function ListRow(props: {
  title: ReactNode;
  meta?: ReactNode;
  action?: ReactNode;
}): ReactNode {
  return (
    <li
      data-part="row"
      className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-[16px] border-b border-rule-faint py-[14px]"
    >
      <div className="relative flex min-w-0 flex-col gap-[2px]">
        <span
          data-part="strike"
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-0 h-[2px] w-full origin-left bg-ink-strong [transform:scaleX(0)]"
        />
        <span className="type-body-strong min-w-0 text-ink-strong [overflow-wrap:anywhere]">
          {props.title}
        </span>
        {props.meta === undefined ? null : (
          <span className="type-data min-w-0 text-ink-muted [overflow-wrap:anywhere]">
            {props.meta}
          </span>
        )}
      </div>
      {props.action === undefined ? null : (
        <div className="flex min-w-0 shrink-0 justify-end">{props.action}</div>
      )}
    </li>
  );
}
