import { useEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

import { join } from "./classes";

const LENGTH = 6;
const CELLS = Array.from({ length: LENGTH }, (_, index) => index);

const digitsOf = (text: string): string => text.replace(/\D/gu, "");

function putAt(value: string, index: number, digits: string): string {
  const at = Math.min(index, value.length);
  return (value.slice(0, at) + digits + value.slice(at + digits.length)).slice(
    0,
    LENGTH,
  );
}

const STATE = {
  empty:
    "border-[1.25px] border-rule-faint focus:border-[2px] focus:border-signal-base",
  filled:
    "border-[1.25px] border-rule-strong focus:border-[2px] focus:border-signal-base",
  error: "border-[2px] border-state-danger",
} as const;

const FILL = {
  empty: "bg-paper-raised",
  filled: "bg-paper-raised",
  error: "bg-state-danger-soft",
} as const;

export interface OtpCellsProps {
  value: string;
  onChange: (value: string) => void;
  error?: boolean;
  onPaste?: (value: string) => void;
  autoFocus?: boolean;
  label?: string;
}

export function OtpCells(props: OtpCellsProps): ReactNode {
  const {
    value,
    onChange,
    onPaste = onChange,
    error = false,
    label = "Six-digit code",
  } = props;
  const group = useRef<HTMLDivElement>(null);
  const cells = useRef<(HTMLInputElement | null)[]>([]);
  const focus = (index: number): void => {
    cells.current[Math.min(Math.max(index, 0), LENGTH - 1)]?.focus();
  };

  useEffect(() => {
    const paste = (event: ClipboardEvent): void => {
      const target = event.target;
      if (
        target instanceof Element &&
        !group.current?.contains(target) &&
        target.closest("input, textarea, select, [contenteditable]") !== null
      ) {
        return;
      }
      const digits = digitsOf(event.clipboardData?.getData("text") ?? "").slice(
        0,
        LENGTH,
      );
      if (digits === "") return;
      event.preventDefault();
      onPaste(digits);
      focus(digits.length);
    };
    document.addEventListener("paste", paste);
    return () => document.removeEventListener("paste", paste);
  }, [onPaste]);

  const remove = (index: number): void => {
    const at = Math.min(index, value.length - 1);
    if (at < 0) return;
    onChange(value.slice(0, at) + value.slice(at + 1));
    focus(at);
  };

  const keyDown = (event: KeyboardEvent<HTMLInputElement>, index: number) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key === "Backspace") {
      event.preventDefault();
      remove(index);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      focus(index - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      focus(index + 1);
    }
  };

  return (
    <div
      ref={group}
      data-part="otp"
      role="group"
      aria-label={label}
      className="flex min-w-0 gap-[10px] max-[700px]:gap-[8px]"
    >
      {CELLS.map((index) => {
        const digit = value[index] ?? "";
        const state = error ? "error" : digit === "" ? "empty" : "filled";
        return (
          <input
            key={index}
            ref={(node) => {
              cells.current[index] = node;
            }}
            data-part="cell"
            data-index={index}
            data-state={state}
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="·"
            aria-label={`Digit ${index + 1} of ${LENGTH}`}
            aria-invalid={error ? true : undefined}
            autoFocus={props.autoFocus === true && index === 0}
            value={digit}
            onFocus={(event) => event.currentTarget.select()}
            onKeyDown={(event) => keyDown(event, index)}
            onChange={(event) => {
              const digits = digitsOf(event.target.value);
              if (event.target.value === "") {
                remove(index);
                return;
              }
              if (digits === "") return;
              onChange(putAt(value, index, digits));
              focus(Math.min(value.length, index) + digits.length);
            }}
            className={join(
              "type-numeral box-border h-[72px] w-[56px] max-[700px]:h-[62px] max-[700px]:w-[48px] min-w-0 shrink p-0 text-center text-ink-strong outline-none placeholder:text-rule-faint focus-visible:shadow-none",
              STATE[state],
              FILL[state],
            )}
          />
        );
      })}
    </div>
  );
}
