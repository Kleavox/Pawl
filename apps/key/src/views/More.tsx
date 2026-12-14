import { Field } from "@pawl/ui";
import type { ReactNode } from "react";

import { Frame, SCREEN_FORM, usePass } from "./context";
import { Form, Lines, Title } from "./panel";
import { leadOf, type Draft } from "./registered";

export function MoreStep(props: {
  draft: Draft;
  editing: boolean;
  onDraft: (draft: Draft) => void;
}): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "registry-more";
  const { draft, editing, onDraft } = props;

  return (
    <Frame name="registry-more" labelledBy="registry-more-title" go="Next">
      <Title id="registry-more-title">{`${leadOf(editing)} — more.`}</Title>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => {
          event.preventDefault();
          pass.dispatch({ type: "open", view: "registry-access" });
        }}
      >
        <Lines
          label="Post-logout addresses"
          name="postLogout"
          hint="One a line. Where the app sends people after they sign out. Exact match."
          value={draft.postLogout}
          onChange={(postLogout) => onDraft({ ...draft, postLogout })}
        />
        <Field
          label="Back-channel logout address"
          name="backchannel"
          type="url"
          autoComplete="off"
          hint="https only, except localhost. Told when someone signs out."
          value={draft.backchannel}
          onChange={(event) =>
            onDraft({ ...draft, backchannel: event.target.value })
          }
        />
      </Form>
    </Frame>
  );
}
