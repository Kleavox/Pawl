import { ListRow, Stamp } from "@pawl/ui";
import { DUR } from "@pawl/ui/motion";
import { useLayoutEffect, useRef, type ReactNode } from "react";

import { stampIn } from "../motion";
import { Frame, SCREEN_FORM, usePass } from "./context";
import { Form, Note, ROW_TOOL, ROWS, Title } from "./panel";
import { leadOf, type Draft, type Trust } from "./registered";

const TRUSTS: readonly { trust: Trust; title: string; meta: string }[] = [
  {
    trust: "first_party",
    title: "First-party",
    meta: "It is mine. Skip consent, sign people straight in.",
  },
  {
    trust: "outside",
    title: "Outside",
    meta: "Someone else’s. Ask each person once (Section C–C).",
  },
];

export function TrustStep(props: {
  draft: Draft;
  editing: boolean;
  onDraft: (draft: Draft) => void;
}): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "registry-trust";
  const { draft, editing } = props;
  const cards = useRef<HTMLDivElement>(null);
  const chose = useRef<Trust | null>(null);

  useLayoutEffect(() => {
    if (chose.current !== draft.trust) return;
    chose.current = null;
    const stamp = cards.current?.querySelector(
      `[data-card="${draft.trust}"] [data-part="stamp"]`,
    );
    if (stamp) stampIn(stamp, 0, DUR.in);
  }, [draft.trust]);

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
        <div ref={cards} className="flex min-w-0 flex-col">
          {TRUSTS.map(({ trust, title, meta }) => {
            const chosen = draft.trust === trust;
            return (
              <ul
                key={trust}
                data-card={trust}
                data-dim={chosen ? undefined : ""}
                className={`${ROWS} relative transition-opacity duration-(--dur-in) ease-out ${chosen ? "" : "opacity-60"}`}
              >
                <ListRow
                  title={title}
                  meta={meta}
                  action={
                    <>
                      {chosen ? (
                        <Stamp
                          kind="approved"
                          lines={["✓", "CHOSEN"]}
                          decorative
                          className="absolute top-1/2 right-[132px] -translate-y-1/2 -rotate-6"
                        />
                      ) : null}
                      {chosen ? (
                        <span
                          data-current=""
                          className="type-button border-[1.5px] border-signal-base px-[14px] py-[8px] text-ink-strong"
                        >
                          ✓ Chosen
                        </span>
                      ) : editing ? null : (
                        <button
                          className={ROW_TOOL}
                          type="button"
                          aria-label={`Choose ${title}`}
                          onClick={() => {
                            chose.current = trust;
                            props.onDraft({ ...draft, trust });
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
