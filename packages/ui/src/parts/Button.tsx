import { useState, type ComponentProps, type ReactNode } from "react";

import { FOCUS, join } from "./classes";

export type ButtonKind =
  "primary" | "secondary" | "signal" | "ghost" | "danger";

const BASE = join(
  "group type-button relative min-w-0 items-center justify-center gap-[12px] py-[15px] text-center [overflow-wrap:anywhere]",
  "transition-transform duration-(--dur-tick) ease-in active:translate-y-[1px]",
  FOCUS,
  "focus-visible:outline-signal-base",
);

const KIND: Record<ButtonKind, string> = {
  primary: "border-0 bg-ink-strong px-[22px] text-paper-raised",
  secondary:
    "border-[1.5px] border-rule-strong bg-transparent px-[22px] text-ink-strong",
  signal: "border-0 bg-signal-base px-[22px] text-ink-strong",
  ghost:
    "border-0 bg-transparent pr-[3px] pl-0 text-ink-strong hover:underline",
  danger: "border-0 bg-state-danger px-[22px] text-paper-raised",
};

const WHY =
  "type-body-s absolute top-full left-0 z-10 mt-[6px] w-max max-w-[280px] min-w-0 text-ink-body [overflow-wrap:anywhere]";

const WHY_TOLD = "border border-ink-strong bg-paper-raised px-[10px] py-[6px]";

function face(kind: ButtonKind, extra: string | undefined, ...own: string[]) {
  return join(BASE, KIND[kind], ...own, extra);
}

function Face(props: { children: ReactNode; arrow?: boolean }): ReactNode {
  const withArrow =
    props.arrow ??
    !(typeof props.children === "string" && props.children.startsWith("‹"));
  return (
    <>
      <span className="min-w-0">{props.children}</span>
      {withArrow ? (
        <span
          aria-hidden="true"
          className="shrink-0 transition-transform duration-(--dur-out) ease-out group-hover:translate-x-[3px]"
        >
          →
        </span>
      ) : null}
    </>
  );
}

export interface ButtonProps extends Omit<
  ComponentProps<"button">,
  "disabled" | "children"
> {
  kind: ButtonKind;
  children: ReactNode;
  full?: boolean;
  inactive?: boolean;
  why?: string;
  arrow?: boolean;
}

export function Button({
  kind,
  children,
  full,
  inactive,
  why,
  arrow,
  className,
  onClick,
  onPointerDown,
  onKeyDown,
  onBlur,
  type = "button",
  ...rest
}: ButtonProps): ReactNode {
  const [told, setTold] = useState(false);
  const button = (
    <button
      {...rest}
      type={type}
      data-kind={kind}
      aria-disabled={inactive ? true : undefined}
      className={face(kind, className, full ? "flex w-full" : "inline-flex")}
      onPointerDown={(event) => {
        setTold(false);
        onPointerDown?.(event);
      }}
      onKeyDown={(event) => {
        setTold(false);
        onKeyDown?.(event);
      }}
      onBlur={(event) => {
        setTold(false);
        onBlur?.(event);
      }}
      onClick={(event) => {
        if (inactive === true) {
          event.preventDefault();
          if (why !== undefined) setTold(true);
          return;
        }
        onClick?.(event);
      }}
    >
      <Face arrow={arrow}>{children}</Face>
    </button>
  );
  if (why === undefined) return button;
  const shown = told && inactive === true;
  return (
    <span
      className={join(
        "relative min-w-0 flex-col",
        full ? "flex w-full" : "inline-flex phone:flex phone:w-full",
      )}
    >
      {button}
      <span role="status" className={join(WHY, shown && WHY_TOLD)}>
        {shown ? why : null}
      </span>
    </span>
  );
}

export function ButtonLink({
  kind,
  children,
  arrow,
  className,
  ...rest
}: Omit<ComponentProps<"a">, "children"> & {
  kind: ButtonKind;
  children: ReactNode;
  arrow?: boolean;
}): ReactNode {
  return (
    <a
      {...rest}
      data-kind={kind}
      className={face(kind, className, "inline-flex no-underline")}
    >
      <Face arrow={arrow}>{children}</Face>
    </a>
  );
}
