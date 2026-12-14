import { Button, FocusMarks } from "@pawl/ui";
import {
  useId,
  type ButtonHTMLAttributes,
  type ComponentPropsWithoutRef,
  type ReactNode,
} from "react";

export const LINK =
  "type-body-s m-0 cursor-pointer border-0 bg-transparent p-0 text-ink-strong underline underline-offset-[3px] [overflow-wrap:anywhere] aria-disabled:text-ink-muted";

export const ROW_TOOL =
  "type-button cursor-pointer border-[1.5px] border-rule-strong bg-transparent px-[14px] py-[8px] text-ink-strong aria-disabled:text-ink-muted data-current:border-signal-base";

export const ROWS = "m-0 flex w-full min-w-0 list-none flex-col p-0";

const LINK_BUTTON: Record<"plain" | "go" | "danger", string> = {
  plain:
    "type-button inline-flex min-w-0 items-center justify-center border-[1.5px] border-rule-strong bg-transparent px-[22px] py-[15px] text-ink-strong no-underline",
  go: "type-button inline-flex min-w-0 items-center justify-center border-0 bg-ink-strong px-[22px] py-[15px] text-paper-raised no-underline",
  danger:
    "type-button inline-flex min-w-0 items-center justify-center border-0 bg-state-danger px-[22px] py-[15px] text-paper-raised no-underline",
};

const KIND = { plain: "secondary", go: "primary", danger: "danger" } as const;

const NOTE: Record<"plain" | "line" | "tries" | "email", string> = {
  plain: "type-body-s m-0 min-w-0 text-ink-body [overflow-wrap:anywhere]",
  line: "type-body-s m-0 min-w-0 text-ink-body [overflow-wrap:anywhere]",
  tries: "type-body-s m-0 min-w-0 text-state-danger [overflow-wrap:anywhere]",
  email: "type-data m-0 min-w-0 text-ink-strong [overflow-wrap:anywhere]",
};

export function View({
  name,
  hidden,
  children,
  ...rest
}: {
  name: string;
  hidden: boolean;
  children: ReactNode;
} & Omit<
  ComponentPropsWithoutRef<"section">,
  "hidden" | "className"
>): ReactNode {
  return (
    <section
      {...rest}
      data-view-panel={name}
      hidden={hidden}
      className="flex min-w-0 flex-col items-start gap-[16px] outline-none focus-visible:shadow-none [&[hidden]]:hidden"
    >
      {children}
    </section>
  );
}

export function Title(
  props: { children: ReactNode } & Omit<
    ComponentPropsWithoutRef<"h2">,
    "className"
  >,
): ReactNode {
  return (
    <h2
      {...props}
      className="type-heading-m m-0 min-w-0 text-ink-strong [overflow-wrap:anywhere]"
    />
  );
}

export function Eyebrow(props: { children: ReactNode }): ReactNode {
  return (
    <p className="type-label m-0 min-w-0 text-ink-muted">{props.children}</p>
  );
}

export function Note(
  props: {
    tone?: "plain" | "line" | "tries" | "email";
    aside?: boolean;
    children?: ReactNode;
  } & Omit<ComponentPropsWithoutRef<"p">, "className">,
): ReactNode {
  const { tone, aside, children, ...rest } = props;
  return (
    <p
      {...rest}
      className={`${NOTE[tone ?? "plain"]} empty:hidden`}
      data-aside={aside ? "" : undefined}
    >
      {children}
    </p>
  );
}

export function Say(props: { children?: ReactNode }): ReactNode {
  return (
    <p
      role="alert"
      data-say
      className="type-body-s m-0 min-w-0 text-state-danger [overflow-wrap:anywhere] empty:hidden"
    >
      {props.children}
    </p>
  );
}

export function Back(
  props: { label: string } & Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "className" | "type" | "children" | "disabled"
  >,
): ReactNode {
  const { label, ...rest } = props;
  return (
    <Button {...rest} kind="ghost" data-step-back>
      {`‹ ${label}`}
    </Button>
  );
}

export function Choices(props: { children: ReactNode }): ReactNode {
  return (
    <ol className="m-0 flex w-full min-w-0 list-none flex-col gap-[10px] p-0">
      {props.children}
    </ol>
  );
}

export function Choice(
  props: { label: string } & Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "className" | "type" | "children" | "disabled"
  >,
): ReactNode {
  const { label, ...rest } = props;
  return (
    <li className="min-w-0">
      <Button {...rest} kind="secondary" full>
        {label}
      </Button>
    </li>
  );
}

export function Form(
  props: { children: ReactNode } & Omit<
    ComponentPropsWithoutRef<"form">,
    "className"
  >,
): ReactNode {
  return (
    <form
      {...props}
      className="flex w-full min-w-0 flex-col gap-[12px]"
      noValidate
    />
  );
}

export function Field(
  props: {
    label: string;
    id: string;
    action?: ReactNode;
  } & Omit<ComponentPropsWithoutRef<"input">, "className" | "id" | "disabled">,
): ReactNode {
  const { label, id, action, ...input } = props;
  return (
    <div data-part="field" className="flex w-full min-w-0 flex-col gap-[8px]">
      <label
        htmlFor={id}
        className="type-label min-w-0 text-ink-body [overflow-wrap:anywhere]"
      >
        {label}
      </label>
      <div className="flex min-w-0 flex-wrap items-stretch gap-[12px]">
        <FocusMarks className="min-w-0 flex-1">
          <input
            {...input}
            id={id}
            className="type-body-m box-border h-[54px] w-full min-w-0 border-[1.25px] border-rule-strong bg-paper-raised px-[16px] text-ink-strong outline-none placeholder:text-ink-muted focus:border-[2px] focus:border-signal-base focus-visible:shadow-none"
          />
        </FocusMarks>
        {action}
      </div>
    </div>
  );
}

export function Lines(props: {
  label: string;
  name: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
}): ReactNode {
  const id = useId();
  return (
    <div data-part="field" className="flex w-full min-w-0 flex-col gap-[8px]">
      <label
        htmlFor={id}
        className="type-label min-w-0 text-ink-body [overflow-wrap:anywhere]"
      >
        {props.label}
      </label>
      <FocusMarks>
        <textarea
          id={id}
          name={props.name}
          rows={2}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          placeholder={props.placeholder}
          aria-describedby={props.hint === undefined ? undefined : `${id}-hint`}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          className="type-body-m box-border block min-h-[54px] w-full min-w-0 resize-y border-[1.25px] border-rule-strong bg-paper-raised px-[16px] py-[14px] text-ink-strong outline-none placeholder:text-ink-muted focus:border-[2px] focus:border-signal-base focus-visible:shadow-none"
        />
      </FocusMarks>
      {props.hint === undefined ? null : (
        <p
          id={`${id}-hint`}
          data-part="hint"
          className="type-body-s m-0 min-w-0 text-ink-muted [overflow-wrap:anywhere]"
        >
          {props.hint}
        </p>
      )}
    </div>
  );
}

export function Actions(props: { children: ReactNode }): ReactNode {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-[12px]">
      {props.children}
    </div>
  );
}

export function ViewButton(
  props: {
    tone?: "plain" | "go" | "danger";
    inactive?: boolean;
    children: ReactNode;
  } & Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "className" | "children" | "disabled"
  >,
): ReactNode {
  const { tone, children, ...rest } = props;
  return (
    <Button {...rest} kind={KIND[tone ?? "plain"]}>
      {children}
    </Button>
  );
}

export function PlainButton(
  props: { className: string; inactive?: boolean } & Omit<
    ButtonHTMLAttributes<HTMLButtonElement>,
    "className" | "type" | "disabled"
  >,
): ReactNode {
  const { inactive, onClick, ...rest } = props;
  return (
    <button
      {...rest}
      type="button"
      aria-disabled={inactive ? true : undefined}
      onClick={(event) => {
        if (inactive === true) {
          event.preventDefault();
          return;
        }
        onClick?.(event);
      }}
    />
  );
}

export function ViewLink(
  props: { tone?: "plain" | "go" | "danger" } & Omit<
    ComponentPropsWithoutRef<"a">,
    "className"
  >,
): ReactNode {
  const { tone, ...rest } = props;
  return <a {...rest} className={LINK_BUTTON[tone ?? "plain"]} />;
}

export function Loader(): ReactNode {
  return (
    <p aria-hidden="true" className="type-data m-0 text-ink-muted">
      · · ·
    </p>
  );
}
