import { Button, Field, ListRow } from "@pawl/ui";
import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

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
import { Paged, Unread, useReadAgain } from "./Lists";
import {
  Actions,
  Form,
  Loader,
  Note,
  PlainButton,
  ROW_TOOL,
  Title,
  ViewButton,
} from "./panel";
import {
  leadOf,
  type Draft,
  type Made,
  type RegisteredClient,
} from "./registered";
import { SecretStep } from "./Secret";
import { TrustStep } from "./Trust";

const EMPTY: Draft = { title: "", address: "", returnTo: "", trust: "outside" };

function originFrom(address: string): string {
  return address.trim().replace(/\/+$/u, "");
}

function metaOf(app: RegisteredClient): string {
  const where = (app.redirectUris[0] ?? "").replace(/^https?:\/\//u, "");
  return [
    where === "" ? "--" : where,
    app.trust === "first_party" ? "first-party" : "outside",
    app.trust === "outside"
      ? app.confidential
        ? "confidential"
        : "public + PKCE"
      : null,
  ]
    .filter((part): part is string => part !== null)
    .join(" · ");
}

function said(pass: Pass, text: string): void {
  pass.dispatch({ type: "busy", busy: false });
  pass.dispatch({ type: "say", say: { kind: "success", text } });
}

function ListStep(props: {
  apps: RegisteredClient[] | undefined;
  failed: string | null;
  onRetry: () => void;
  onEdit: (app: RegisteredClient) => void;
  onRemove: (app: RegisteredClient) => void;
  onNew: () => void;
}): ReactNode {
  const pass = usePass();
  return (
    <Frame name="registry" labelledBy="registry-title" tells>
      <Title id="registry-title">Registry.</Title>
      {props.apps === undefined ? (
        props.failed === null ? (
          <Loader />
        ) : (
          <Unread text={props.failed} onRetry={props.onRetry} />
        )
      ) : props.apps.length === 0 ? (
        <Note tone="line">No app is registered yet.</Note>
      ) : (
        <Paged
          view="registry"
          items={props.apps}
          row={(app) => (
            <ListRow
              key={app.id}
              title={app.name}
              meta={metaOf(app)}
              action={
                <div className="flex min-w-0 items-center gap-[8px]">
                  <PlainButton
                    className={ROW_TOOL}
                    aria-label={`Edit ${app.name}`}
                    inactive={pass.state.busy}
                    onClick={() => props.onEdit(app)}
                  >
                    Edit
                  </PlainButton>
                  <PlainButton
                    className={ROW_TOOL}
                    aria-label={`Remove ${app.name}`}
                    inactive={pass.state.busy}
                    onClick={() => props.onRemove(app)}
                  >
                    Remove
                  </PlainButton>
                </div>
              }
            />
          )}
        />
      )}
      <Button
        kind="primary"
        inactive={pass.state.busy}
        onClick={() => props.onNew()}
      >
        Register an app
      </Button>
    </Frame>
  );
}

function NameStep(props: {
  draft: Draft;
  editing: boolean;
  onDraft: (draft: Draft) => void;
}): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "registry-name";
  const { draft, editing } = props;

  function next(event: FormEvent): void {
    event.preventDefault();
    if (
      draft.title.trim() === "" ||
      (!editing && draft.address.trim() === "")
    ) {
      pass.dispatch({
        type: "say",
        say: {
          kind: "error",
          text: editing
            ? "Give the app a name."
            : "Give the app a name and its address.",
        },
      });
      return;
    }
    if (draft.returnTo === "" && draft.address.trim() !== "") {
      props.onDraft({
        ...draft,
        returnTo: `${originFrom(draft.address)}/auth/callback`,
      });
    }
    pass.dispatch({ type: "open", view: "registry-trust" });
  }

  return (
    <Frame name="registry-name" labelledBy="registry-name-title" go="Next">
      <Title id="registry-name-title">{`${leadOf(editing)} — name.`}</Title>
      <Form id={shown ? SCREEN_FORM : undefined} onSubmit={next}>
        <Field
          label="Name"
          name="title"
          autoComplete="off"
          maxLength={64}
          hint="Shown on the page where people allow it."
          value={draft.title}
          onChange={(event) =>
            props.onDraft({ ...draft, title: event.target.value })
          }
          data-autofocus=""
        />
        <Field
          label="Address"
          name="address"
          type="url"
          autoComplete="off"
          placeholder="https://app.example"
          hint="The app’s own address. Its return address is suggested from it."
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
  editing: RegisteredClient | null;
  onDraft: (draft: Draft) => void;
  onMade: (made: Made) => void;
}): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "registry-return";
  const { draft, editing } = props;

  function register(): Promise<Made> {
    return withConfirmation(
      pass,
      () =>
        apiFetch<{ client: RegisteredClient; secret: string }>(
          "/api/registry/clients",
          {
            method: "POST",
            body: JSON.stringify({
              name: draft.title.trim(),
              homepage: originFrom(draft.address),
              redirectUris: [draft.returnTo.trim()],
              trust: draft.trust,
            }),
          },
        ),
      "register an app",
    );
  }

  async function change(app: RegisteredClient): Promise<Made> {
    const { client } = await withConfirmation(
      pass,
      () =>
        apiFetch<{ client: RegisteredClient }>(
          `/api/registry/clients/${encodeURIComponent(app.id)}`,
          {
            method: "PATCH",
            body: JSON.stringify({
              name: draft.title.trim(),
              homepage:
                draft.address.trim() === "" ? null : originFrom(draft.address),
              redirectUris: [
                draft.returnTo.trim(),
                ...app.redirectUris.slice(1),
              ],
            }),
          },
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
      name="registry-return"
      labelledBy="registry-return-title"
      go={editing === null ? "Register" : "Save"}
    >
      <Title id="registry-return-title">{`${leadOf(editing !== null)} — return.`}</Title>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => void save(event)}
      >
        <Field
          label="Return address"
          name="returnTo"
          type="url"
          autoComplete="off"
          hint="Exact match. https only, except localhost."
          value={draft.returnTo}
          onChange={(event) =>
            props.onDraft({ ...draft, returnTo: event.target.value })
          }
          data-autofocus=""
        />
      </Form>
      <Note aside>
        Change the return address only for an app behind Cloudflare Access.
      </Note>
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
      await withConfirmation(
        pass,
        () =>
          apiFetch(`/api/registry/clients/${encodeURIComponent(id)}`, {
            method: "DELETE",
          }),
        "remove an app",
      );
      props.onRemoved(props.app);
    } catch (cause) {
      failed(pass, cause);
    }
  }

  return (
    <Frame name="registry-remove" labelledBy="registry-remove-title">
      <Title id="registry-remove-title">{`Remove ${title}?`}</Title>
      <Note>Everyone connected to it is disconnected.</Note>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => void remove(event)}
      >
        <Actions>
          <ViewButton tone="danger" type="submit" inactive={pass.state.busy}>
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
  const [editing, setEditing] = useState<RegisteredClient | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const [removing, setRemoving] = useState<RegisteredClient | null>(null);
  const secretShown = pass.state.view === "registry-secret";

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
  useReadAgain(
    { items: apps, failed: loadFailed, reload },
    pass.state.view === "registry",
  );

  useEffect(() => {
    if (!secretShown) setMade(null);
  }, [secretShown]);

  useEffect(() => {
    const wipe = (): void => flushSync(() => setMade(null));
    window.addEventListener("pagehide", wipe);
    return () => window.removeEventListener("pagehide", wipe);
  }, []);

  return (
    <>
      <ListStep
        apps={apps}
        failed={loadFailed}
        onRetry={reload}
        onEdit={(app) => {
          setEditing(app);
          setDraft({
            title: app.name,
            address: app.homepage ?? "",
            returnTo: app.redirectUris[0] ?? "",
            trust: app.trust,
          });
          pass.dispatch({ type: "open", view: "registry-name" });
        }}
        onRemove={(app) => {
          setRemoving(app);
          pass.dispatch({ type: "open", view: "registry-remove" });
        }}
        onNew={() => {
          setEditing(null);
          setDraft(EMPTY);
          pass.dispatch({ type: "open", view: "registry-name" });
        }}
      />
      <NameStep draft={draft} editing={editing !== null} onDraft={setDraft} />
      <TrustStep draft={draft} editing={editing !== null} onDraft={setDraft} />
      <ReturnStep
        draft={draft}
        editing={editing}
        onDraft={setDraft}
        onMade={(next) => {
          setMade(next);
          setApps((current) =>
            current?.some((app) => app.id === next.client.id)
              ? current.map((app) =>
                  app.id === next.client.id ? next.client : app,
                )
              : [...(current ?? []), next.client],
          );
          pass.dispatch({ type: "open", view: "registry-secret" });
        }}
      />
      <SecretStep
        made={made}
        editing={editing !== null}
        onDone={() => {
          flushSync(() => setMade(null));
          pass.dispatch({ type: "open", view: "registry" });
        }}
      />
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
