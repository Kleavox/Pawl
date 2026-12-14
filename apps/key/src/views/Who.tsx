import type { FormEvent, ReactNode } from "react";

import { apiFetch } from "../api";
import {
  begin,
  failed,
  Frame,
  SCREEN_FORM,
  usePass,
  withConfirmation,
} from "./context";
import { Form, Lines, Title } from "./panel";
import {
  leadOf,
  settingsOf,
  suiteOffered,
  type Access,
  type Draft,
  type Made,
  type RegisteredClient,
} from "./registered";
import { ChoiceRows } from "./Trust";

const RULES = [
  {
    value: "everyone",
    title: "Everyone",
    meta: "Anyone with a Pawl key can sign in, as today.",
  },
  {
    value: "owner",
    title: "Only the owner",
    meta: "Only an ADMIN key. A promotion or a disable shows at once.",
  },
  {
    value: "listed",
    title: "Only these people",
    meta: "Addresses, or a whole domain such as @example.com.",
  },
] as const satisfies readonly {
  value: Access;
  title: string;
  meta: string;
}[];

const EMPTY_LIST = "An access list needs at least one address or @domain.";

export function WhoStep(props: {
  draft: Draft;
  editing: RegisteredClient | null;
  onDraft: (draft: Draft) => void;
  onMade: (made: Made) => void;
}): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "registry-who";
  const { draft, editing, onDraft } = props;

  function register(): Promise<Made> {
    return withConfirmation(
      pass,
      () =>
        apiFetch<Made>("/api/registry/clients", {
          method: "POST",
          body: JSON.stringify({
            ...settingsOf(draft),
            confidential: draft.confidential,
            trust: draft.trust,
            testSuite: suiteOffered(draft) && draft.testSuite,
          }),
        }),
      "register an app",
    );
  }

  async function change(app: RegisteredClient): Promise<Made> {
    const { client } = await withConfirmation(
      pass,
      () =>
        apiFetch<{ client: RegisteredClient }>(
          `/api/registry/clients/${encodeURIComponent(app.id)}`,
          { method: "PATCH", body: JSON.stringify(settingsOf(draft)) },
        ),
      "change an app",
    );
    return { client, secret: null };
  }

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (pass.state.busy) return;
    if (
      draft.access === "listed" &&
      settingsOf(draft).allowedEmails.length === 0
    ) {
      pass.dispatch({ type: "say", say: { kind: "error", text: EMPTY_LIST } });
      return;
    }
    begin(pass);
    try {
      props.onMade(await (editing === null ? register() : change(editing)));
    } catch (cause) {
      failed(pass, cause);
    }
  }

  return (
    <Frame
      name="registry-who"
      labelledBy="registry-who-title"
      go={editing === null ? "Register" : "Save"}
    >
      <Title id="registry-who-title">{`${leadOf(editing !== null)} — who.`}</Title>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => void save(event)}
      >
        <ChoiceRows
          choices={RULES}
          chosen={draft.access}
          fixed={false}
          dense
          onChoose={(access) => onDraft({ ...draft, access })}
        />
        {draft.access === "listed" ? (
          <Lines
            label="People and domains"
            name="people"
            hint="One a line: an address, or @domain for everyone at that domain (not its subdomains)."
            value={draft.people}
            onChange={(people) => onDraft({ ...draft, people })}
          />
        ) : null}
      </Form>
    </Frame>
  );
}
