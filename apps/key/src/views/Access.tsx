import { FocusMarks } from "@pawl/ui";
import { useId, type FormEvent, type ReactNode } from "react";

import { apiFetch } from "../api";
import {
  begin,
  failed,
  Frame,
  SCREEN_FORM,
  usePass,
  withConfirmation,
} from "./context";
import { Form, Note, Title } from "./panel";
import {
  leadOf,
  linesOf,
  originFrom,
  pkceLine,
  scopesOf,
  suiteOffered,
  type Draft,
  type Made,
  type RegisteredClient,
} from "./registered";
import { ChoiceRows } from "./Trust";

const TYPES = [
  {
    value: "confidential",
    title: "Confidential",
    meta: "It has a server and gets a client secret, shown once.",
  },
  {
    value: "public",
    title: "Public",
    meta: "A page or a phone app. No secret: it signs in with PKCE.",
  },
] as const;

const SUITE = "Test suite client: no PKCE for 7 days";

function Tick(props: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  describedBy?: string;
}): ReactNode {
  return (
    <FocusMarks>
      <label className="type-body-m flex min-h-[24px] min-w-0 cursor-pointer items-center gap-[12px] text-ink-strong">
        <input
          type="checkbox"
          checked={props.checked}
          aria-describedby={props.describedBy}
          onChange={(event) => props.onChange(event.target.checked)}
          className="m-0 h-[20px] w-[20px] shrink-0 cursor-pointer accent-ink-strong outline-none"
        />
        <span className="min-w-0 [overflow-wrap:anywhere]">{props.label}</span>
      </label>
    </FocusMarks>
  );
}

function settingsOf(draft: Draft) {
  const backchannel = draft.backchannel.trim();
  return {
    name: draft.title.trim(),
    homepage: draft.address.trim() === "" ? null : originFrom(draft.address),
    redirectUris: [draft.returnTo.trim(), ...linesOf(draft.more)],
    postLogoutRedirectUris: linesOf(draft.postLogout),
    backchannelLogoutUri: backchannel === "" ? null : backchannel,
    allowedScopes: scopesOf(draft),
  };
}

function pkceNote(app: RegisteredClient): string {
  const until = pkceLine(app);
  if (until !== null) return `Test suite client: ${until}.`;
  return app.pkceExemptUntil === null
    ? "PKCE is required."
    : "Test suite client: its 7 days are over, so PKCE is required.";
}

export function AccessStep(props: {
  draft: Draft;
  editing: RegisteredClient | null;
  onDraft: (draft: Draft) => void;
  onMade: (made: Made) => void;
}): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "registry-access";
  const { draft, editing, onDraft } = props;
  const suiteId = useId();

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
    begin(pass);
    try {
      props.onMade(await (editing === null ? register() : change(editing)));
    } catch (cause) {
      failed(pass, cause);
    }
  }

  return (
    <Frame
      name="registry-access"
      labelledBy="registry-access-title"
      go={editing === null ? "Register" : "Save"}
    >
      <Title id="registry-access-title">{`${leadOf(editing !== null)} — access.`}</Title>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => void save(event)}
      >
        <fieldset className="m-0 flex min-w-0 flex-col gap-[10px] border-0 p-0">
          <legend className="type-label mb-[8px] min-w-0 p-0 text-ink-body">
            Scopes (openid is always included)
          </legend>
          <div className="flex min-w-0 flex-wrap gap-x-[32px] gap-y-[10px]">
            <Tick
              label="email"
              checked={draft.email}
              onChange={(email) => onDraft({ ...draft, email })}
            />
            <Tick
              label="profile"
              checked={draft.profile}
              onChange={(profile) => onDraft({ ...draft, profile })}
            />
          </div>
        </fieldset>
        <ChoiceRows
          choices={TYPES}
          chosen={draft.confidential ? "confidential" : "public"}
          fixed={editing !== null}
          onChoose={(type) =>
            onDraft({ ...draft, confidential: type === "confidential" })
          }
        />
        {editing === null && suiteOffered(draft) ? (
          <div className="flex min-w-0 flex-col gap-[8px]">
            <Tick
              label={SUITE}
              checked={draft.testSuite}
              describedBy={suiteId}
              onChange={(testSuite) => onDraft({ ...draft, testSuite })}
            />
            <Note id={suiteId}>
              For a conformance test suite only. It ends by itself after 7 days
              and cannot be changed.
            </Note>
          </div>
        ) : null}
      </Form>
      {editing === null ? null : (
        <>
          <Note tone="line">{pkceNote(editing)}</Note>
          <Note tone="line">
            The type and the PKCE setting cannot change once an app is
            registered. Register a new app to change them.
          </Note>
        </>
      )}
    </Frame>
  );
}
