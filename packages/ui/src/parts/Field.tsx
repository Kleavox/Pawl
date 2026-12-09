import { useId, type ComponentProps, type ReactNode } from "react";

import { join } from "./classes";
import { FocusMarks } from "./FocusMarks";

type FieldState = "default" | "focus" | "filled" | "error";

const STATE: Record<FieldState, string> = {
  default:
    "border-[1.25px] border-rule-strong focus:border-[2px] focus:border-signal-base",
  focus: "border-[2px] border-signal-base",
  filled:
    "border-[1.25px] border-rule-strong focus:border-[2px] focus:border-signal-base",
  error: "border-[2px] border-state-danger",
};

export interface FieldProps extends Omit<
  ComponentProps<"input">,
  "children" | "id" | "disabled"
> {
  label: string;
  state?: FieldState;
  hint?: ReactNode;
  error?: string;
}

export function Field({
  label,
  state = "default",
  hint,
  error,
  className,
  "aria-describedby": describedBy,
  "aria-invalid": invalid,
  ...rest
}: FieldProps): ReactNode {
  const id = useId();
  const failed = state === "error";
  return (
    <div
      data-part="field"
      data-state={state}
      className={join("flex min-w-0 flex-col gap-[8px]", className)}
    >
      <label
        htmlFor={id}
        className="type-label min-w-0 text-ink-body [overflow-wrap:anywhere]"
      >
        {label}
      </label>
      <FocusMarks>
        <input
          {...rest}
          id={id}
          aria-invalid={failed ? true : invalid}
          aria-describedby={join(describedBy, `${id}-hint`)}
          className={join(
            "type-body-m box-border h-[54px] w-full min-w-0 bg-paper-raised px-[16px] text-ink-strong outline-none placeholder:text-ink-muted focus-visible:shadow-none",
            STATE[state],
          )}
        />
      </FocusMarks>
      <p
        id={`${id}-hint`}
        data-part="hint"
        aria-live="polite"
        className={join(
          "type-body-s m-0 min-h-[20px] min-w-0 [overflow-wrap:anywhere]",
          failed ? "text-state-danger" : "text-ink-muted",
        )}
      >
        {failed ? (error ?? hint) : hint}
      </p>
    </div>
  );
}
