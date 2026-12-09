import type { ReactNode } from "react";

export function Released(props: {
  back?: string | null;
  titleId?: string;
  children?: ReactNode;
}): ReactNode {
  return (
    <div
      data-part="released"
      className="flex min-w-0 flex-col items-start gap-[16px]"
    >
      <p className="type-label m-0 min-w-0 text-ink-muted">RELEASED</p>
      <h2
        id={props.titleId}
        className="type-heading-m m-0 min-w-0 text-ink-strong [overflow-wrap:anywhere]"
      >
        Signed out.
      </h2>
      {props.back ? (
        <p
          data-part="back"
          className="type-body-s m-0 min-w-0 text-ink-body [overflow-wrap:anywhere]"
        >
          {`Back to ${props.back}…`}
        </p>
      ) : null}
      {props.children}
    </div>
  );
}
