import { ListRow, Stamp } from "@pawl/ui";
import { DUR } from "@pawl/ui/motion";
import { useLayoutEffect, useRef, type ReactNode } from "react";

import { stampIn } from "../motion";
import { Frame, SCREEN_FORM, usePass } from "./context";
import { Form, Note, ROW_TOOL, ROWS, Title } from "./panel";
import { leadOf, type Draft, type Trust } from "./registered";

const TRUSTS: readonly Choice<Trust>[] = [
  {
    value: "first_party",
    title: "First-party",
    meta: "It is mine. Skip consent, sign people straight in.",
  },
  {
    value: "outside",
    title: "Outside",
    meta: "Someone else’s. Ask each person once (Section C–C).",
  },
];

type Choice<T extends string> = {
  value: T;
  title: string;
  meta: string;
};

export function ChoiceRows<T extends string>(props: {
  choices: readonly Choice<T>[];
  chosen: T;
  fixed: boolean;
  dense?: boolean;
  onChoose: (value: T) => void;
}): ReactNode {
  const cards = useRef<HTMLDivElement>(null);
  const chose = useRef<T | null>(null);
  const { chosen } = props;

  useLayoutEffect(() => {
    if (chose.current !== chosen) return;
    chose.current = null;
    const stamp = cards.current?.querySelector(
      `[data-card="${chosen}"] [data-part="stamp"]`,
    );
    if (stamp) stampIn(stamp, 0, DUR.in);
  }, [chosen]);

  return (
    <div ref={cards} className="flex min-w-0 flex-col">
      {props.choices.map(({ value, title, meta }) => {
        const isChosen = chosen === value;
        return (
          <ul
            key={value}
            data-card={value}
            data-dim={isChosen ? undefined : ""}
            className={`${ROWS} relative transition-opacity duration-(--dur-in) ease-out ${props.dense === true ? "[&>li]:py-[8px]" : ""} ${isChosen ? "" : "opacity-60"}`}
          >
            <ListRow
              title={title}
              meta={meta}
              action={
                <>
                  {isChosen ? (
                    <Stamp
                      kind="approved"
                      lines={["✓", "CHOSEN"]}
                      decorative
                      className="absolute top-1/2 right-[132px] phone:hidden -translate-y-1/2 -rotate-6"
                    />
                  ) : null}
                  {isChosen ? (
                    <span
                      data-current=""
                      className="type-button border-[1.5px] border-signal-base px-[14px] py-[8px] text-ink-strong"
                    >
                      ✓ Chosen
                    </span>
                  ) : props.fixed ? null : (
                    <button
                      className={ROW_TOOL}
                      type="button"
                      aria-label={`Choose ${title}`}
                      onClick={() => {
                        chose.current = value;
                        props.onChoose(value);
                      }}
                    >
                      Choose
                    </button>
                  )}
                </>
              }
            />
          </ul>
        );
      })}
    </div>
  );
}

export function TrustStep(props: {
  draft: Draft;
  editing: boolean;
  onDraft: (draft: Draft) => void;
}): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "registry-trust";
  const { draft, editing } = props;

  return (
    <Frame name="registry-trust" labelledBy="registry-trust-title" go="Next">
      <Title id="registry-trust-title">{`${leadOf(editing)} — trust.`}</Title>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          pass.dispatch({ type: "open", view: "registry-return" });
        }}
      >
        <ChoiceRows
          choices={TRUSTS}
          chosen={draft.trust}
          fixed={editing}
          onChoose={(trust) => props.onDraft({ ...draft, trust })}
        />
      </Form>
      {editing ? (
        <Note tone="line">
          Trust cannot change once an app is registered. Register a new app to
          change it.
        </Note>
      ) : null}
    </Frame>
  );
}
