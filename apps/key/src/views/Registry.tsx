import {
  Actions,
  Field,
  Form,
  formatAge,
  Kbd,
  Loader,
  Note,
  PW_LINK,
  Title,
  ViewButton,
} from "@pawl/ui";
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { apiFetch, errorMessage } from "../api";
import { api } from "../helpers";
import {
  begin,
  failed,
  Frame,
  SCREEN_FORM,
  useFollowEnd,
  usePass,
  withConfirmation,
  type Pass,
} from "./context";
import {
  Paged,
  ROW,
  ROW_AGE,
  ROW_DETAIL,
  ROW_TITLE,
  ROW_TOOL,
  Unread,
} from "./Lists";

type RegisteredClient = {
  id: string;
  name: string;
  homepage: string | null;
  redirectUris: string[];
  createdAt: string;
};

type Draft = {
  title: string;
  address: string;
  returnTo: string;
};

const EMPTY: Draft = {
  title: "",
  address: "",
  returnTo: "",
};

const HEAD = "flex items-center justify-between gap-12 w-full m-0";

const SECRET_LABEL =
  "view__label text-pw-ice font-pw-mono text-14 font-bold tracking-[0.14em] uppercase";

const SECRETS = "grid gap-8 w-full m-0 max-desk:gap-5";

const SECRET = "grid gap-4 min-w-0";

const SECRET_VALUE =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-10 m-0 max-desk:gap-6";

const SECRET_TEXT =
  "min-w-0 text-pw-ink font-pw-mono text-14 leading-[1.3] break-all select-all";

const COPIED_MS = 1500;

function originFrom(address: string): string {
  return address.trim().replace(/\/+$/u, "");
}

function hostOf(client: RegisteredClient): string {
  try {
    return new URL(client.redirectUris[0] ?? "").host;
  } catch {
    return "--";
  }
}

function said(pass: Pass, text: string): void {
  pass.dispatch({ type: "busy", busy: false });
  pass.dispatch({ type: "say", say: { kind: "success", text } });
}

function Copyable(props: {
  label: string;
  value: string;
  copied: string | null;
  onCopy: (label: string, value: string) => void;
}): ReactNode {
  return (
    <div className={SECRET}>
      <dt className={SECRET_LABEL}>{props.label}</dt>
      <dd className={SECRET_VALUE}>
        <span className={SECRET_TEXT}>{props.value}</span>
        <button
          className={ROW_TOOL}
          type="button"
          aria-label={
            props.copied === props.label
              ? `Copied ${props.label}`
              : `Copy ${props.label}`
          }
          onClick={() => props.onCopy(props.label, props.value)}
        >
          {props.copied === props.label ? "Copied" : "Copy"}
        </button>
      </dd>
    </div>
  );
}

function ListStep(props: {
  apps: RegisteredClient[] | undefined;
  failed: string | null;
  onRetry: () => void;
  onRemove: (app: RegisteredClient) => void;
  onNew: () => void;
}): ReactNode {
  const pass = usePass();
  return (
    <Frame
      name="registry"
      labelledBy="registry-title"
      tells
      foot={
        <>
          <Kbd go>GO</Kbd> new app · <Kbd>CLR</Kbd> back
        </>
      }
    >
      <form
        id={pass.state.view === "registry" ? SCREEN_FORM : undefined}
        className={HEAD}
        onSubmit={(event) => {
          event.preventDefault();
          props.onNew();
        }}
      >
        <Title id="registry-title">Registered apps</Title>
        <button className={PW_LINK} type="submit" disabled={pass.state.busy}>
          New app
        </button>
      </form>
      {props.apps === undefined ? (
        props.failed === null ? (
          <Loader />
        ) : (
          <Unread text={props.failed} onRetry={props.onRetry} />
        )
      ) : props.apps.length === 0 ? (
        <Note tone="line">No client is registered yet.</Note>
      ) : (
        <Paged
          view="registry"
          items={props.apps}
          row={(app) => (
            <li key={app.id} className={ROW} data-registry-row>
              <span className={ROW_TITLE}>
                {app.name}
                <small className={ROW_DETAIL}>{hostOf(app)}</small>
              </span>
              <span className={ROW_AGE}>{formatAge(app.createdAt)}</span>
              <button
                className={ROW_TOOL}
                type="button"
                aria-label={`Remove ${app.name}`}
                disabled={pass.state.busy}
                onClick={() => props.onRemove(app)}
              >
                Remove
              </button>
            </li>
          )}
        />
      )}
    </Frame>
  );
}

function NameStep(props: {
  draft: Draft;
  onDraft: (draft: Draft) => void;
}): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "registry-name";
  const { draft } = props;

  function next(event: FormEvent): void {
    event.preventDefault();
    if (draft.title.trim() === "" || draft.address.trim() === "") {
      pass.dispatch({
        type: "say",
        say: { kind: "error", text: "Give the app a name and its address." },
      });
      return;
    }
    props.onDraft({
      ...draft,
      returnTo:
        draft.returnTo === ""
          ? `${originFrom(draft.address)}/auth/callback`
          : draft.returnTo,
    });
    pass.dispatch({ type: "open", view: "registry-return" });
  }

  return (
    <Frame
      name="registry-name"
      labelledBy="registry-name-title"
      foot={
        <>
          <Kbd go>GO</Kbd> next · <Kbd>CLR</Kbd> back
        </>
      }
    >
      <Title id="registry-name-title">Name and address</Title>
      <Form id={shown ? SCREEN_FORM : undefined} onSubmit={next}>
        <Field
          label="Name"
          id="registry-app-title"
          name="title"
          autoComplete="off"
          maxLength={32}
          value={draft.title}
          onChange={(event) =>
            props.onDraft({ ...draft, title: event.target.value })
          }
          data-autofocus
        />
        <Field
          label="Address"
          id="registry-app-address"
          name="address"
          type="url"
          autoComplete="off"
          placeholder="https://app.example"
          value={draft.address}
          onChange={(event) =>
            props.onDraft({ ...draft, address: event.target.value })
          }
        />
      </Form>
    </Frame>
  );
}

function ReturnStep(props: {
  draft: Draft;
  onDraft: (draft: Draft) => void;
  onCreated: (client: RegisteredClient, secret: string) => void;
}): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "registry-return";
  const { draft } = props;

  async function create(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (pass.state.busy) return;
    begin(pass);
    try {
      const created = await withConfirmation(pass, () =>
        apiFetch<{
          client: RegisteredClient;
          secret: string;
        }>("/api/registry/clients", {
          method: "POST",
          body: JSON.stringify({
            name: draft.title.trim(),
            homepage: originFrom(draft.address),
            redirectUris: [draft.returnTo.trim()],
          }),
        }),
      );
      pass.dispatch({ type: "busy", busy: false });
      props.onCreated(created.client, created.secret);
    } catch (cause) {
      failed(pass, cause);
    }
  }

  return (
    <Frame
      name="registry-return"
      labelledBy="registry-return-title"
      foot={
        <>
          <Kbd go>GO</Kbd> register · <Kbd>CLR</Kbd> back
        </>
      }
    >
      <Title id="registry-return-title">Sign-in</Title>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => void create(event)}
      >
        <Field
          label="Return address"
          id="registry-app-return"
          name="returnTo"
          type="url"
          autoComplete="off"
          value={draft.returnTo}
          onChange={(event) =>
            props.onDraft({ ...draft, returnTo: event.target.value })
          }
          data-autofocus
        />
      </Form>
      <Note aside>
        Change the return address only for an app behind Cloudflare Access.
      </Note>
    </Frame>
  );
}

function SecretStep(props: {
  created: { client: RegisteredClient; secret: string } | null;
}): ReactNode {
  const pass = usePass();
  const [copied, setCopied] = useState<string | null>(null);

  function copy(label: string, value: string): void {
    const clipboard = globalThis.navigator?.clipboard;
    const refused = (): void =>
      pass.dispatch({
        type: "say",
        say: {
          kind: "error",
          text: "Copy did not work here. Select the text and copy it yourself.",
        },
      });
    if (clipboard === undefined) {
      refused();
      return;
    }
    clipboard.writeText(value).then(() => {
      setCopied(label);
      setTimeout(
        () => setCopied((now) => (now === label ? null : now)),
        COPIED_MS,
      );
    }, refused);
  }

  return (
    <Frame
      name="registry-secret"
      labelledBy="registry-secret-title"
      foot={
        <>
          <Kbd>CLR</Kbd> registered apps
        </>
      }
    >
      <Title id="registry-secret-title">Copy the secret now</Title>
      <Note aside>It is not shown again. Put both in the app's settings.</Note>
      {props.created !== null && (
        <dl className={SECRETS}>
          <Copyable
            label="Client ID"
            value={props.created.client.id}
            copied={copied}
            onCopy={copy}
          />
          <Copyable
            label="Secret"
            value={props.created.secret}
            copied={copied}
            onCopy={copy}
          />
        </dl>
      )}
    </Frame>
  );
}

function RemoveStep(props: {
  app: RegisteredClient | null;
  onRemoved: (app: RegisteredClient) => void;
}): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "registry-remove";
  const title = props.app?.name ?? "";

  async function remove(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (pass.state.busy || props.app === null) return;
    begin(pass);
    try {
      const { id } = props.app;
      await withConfirmation(pass, () =>
        apiFetch(`/api/registry/clients/${encodeURIComponent(id)}`, {
          method: "DELETE",
        }),
      );
      props.onRemoved(props.app);
    } catch (cause) {
      failed(pass, cause);
    }
  }

  return (
    <Frame
      name="registry-remove"
      labelledBy="registry-remove-title"
      foot={
        <>
          <Kbd go>GO</Kbd> remove · <Kbd>CLR</Kbd> back
        </>
      }
    >
      <Title id="registry-remove-title">{`Remove ${title}?`}</Title>
      <Note>Everyone connected to it is disconnected.</Note>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => void remove(event)}
      >
        <Actions>
          <ViewButton tone="danger" type="submit" disabled={pass.state.busy}>
            Remove
          </ViewButton>
        </Actions>
      </Form>
    </Frame>
  );
}

export function RegistrySteps(): ReactNode {
  const pass = usePass();
  const [apps, setApps] = useState<RegisteredClient[]>();
  const [loadFailed, setLoadFailed] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [created, setCreated] = useState<{
    client: RegisteredClient;
    secret: string;
  } | null>(null);
  const [removing, setRemoving] = useState<RegisteredClient | null>(null);

  const follow = useFollowEnd();
  const reload = useCallback((): void => {
    setLoadFailed(null);
    void api<{ clients: RegisteredClient[] }>("/api/registry/clients")
      .then((body) => setApps(body.clients))
      .catch((cause) => {
        if (!follow(cause)) setLoadFailed(errorMessage(cause));
      });
  }, [follow]);
  useEffect(reload, [reload]);

  return (
    <>
      <ListStep
        apps={apps}
        failed={loadFailed}
        onRetry={reload}
        onRemove={(app) => {
          setRemoving(app);
          pass.dispatch({ type: "open", view: "registry-remove" });
        }}
        onNew={() => {
          setDraft(EMPTY);
          pass.dispatch({ type: "open", view: "registry-name" });
        }}
      />
      <NameStep draft={draft} onDraft={setDraft} />
      <ReturnStep
        draft={draft}
        onDraft={setDraft}
        onCreated={(client, secret) => {
          setCreated({ client, secret });
          setApps((current) => [...(current ?? []), client]);
          pass.dispatch({ type: "open", view: "registry-secret" });
        }}
      />
      <SecretStep created={created} />
      <RemoveStep
        app={removing}
        onRemoved={(app) => {
          setApps((current) =>
            (current ?? []).filter((entry) => entry.id !== app.id),
          );
          pass.dispatch({ type: "open", view: "registry" });
          said(pass, `${app.name} removed.`);
        }}
      />
    </>
  );
}
