import type { Identity } from "@pawl/protocol";
import { Banner, Button, Field, ListRow } from "@pawl/ui";
import { useState, type FormEvent, type ReactNode } from "react";

import { ApiError, apiFetch } from "../api";
import { redirectToFreshChallenge } from "../helpers";
import { addPasskey, passkeyCancelled, passkeysAvailable } from "../passkeys";
import type { Passkey, SignIn } from "../types";
import { dayOf, whenOf } from "../when";
import type { Listed } from "./Account";
import {
  begin,
  done,
  failed,
  Frame,
  goneOut,
  usePass,
  withConfirmation,
} from "./context";
import { foldAway, rowOf, Unread } from "./Lists";
import { Form, Loader, PlainButton, ROW_TOOL, ROWS, Title } from "./panel";
import { sendResetLink } from "./reset";

const SIGN_IN_WORDS: Readonly<Record<SignIn["method"], string>> = {
  password: "password",
  code: "email code",
  passkey: "passkey",
  google: "Google",
  github: "GitHub",
};

export function describeSignIn(entry: SignIn): string {
  return `${entry.place ?? "--"} · ${SIGN_IN_WORDS[entry.method]}`;
}

function passwordWords(password: boolean | undefined): string {
  if (password === undefined) return "--";
  return password ? "Set · hashed on your device" : "Not set";
}

export function SecurityStep(props: {
  passkeys: Listed<Passkey>;
  signIns: Listed<SignIn>;
  password: boolean | undefined;
}): ReactNode {
  const pass = usePass();
  const { items: keys } = props.passkeys;
  const latest = props.signIns.items?.[0];

  async function add(): Promise<void> {
    if (pass.state.busy) return;
    if (!passkeysAvailable()) {
      pass.dispatch({
        type: "say",
        say: { kind: "error", text: "This browser cannot use passkeys." },
      });
      return;
    }
    begin(pass);
    try {
      await withConfirmation(pass, addPasskey, "add a passkey");
      props.passkeys.reload();
      done(pass, "Passkey added.");
    } catch (cause) {
      if (passkeyCancelled(cause)) {
        pass.dispatch({ type: "busy", busy: false });
        pass.dispatch({
          type: "say",
          say: { kind: "error", text: "No passkey was added." },
        });
        return;
      }
      failed(pass, cause);
    }
  }

  async function remove(key: Passkey, row: HTMLElement | null): Promise<void> {
    begin(pass);
    try {
      await withConfirmation(
        pass,
        () =>
          apiFetch(`/api/passkeys/${encodeURIComponent(key.id)}`, {
            method: "DELETE",
          }),
        "remove a passkey",
      );
    } catch (cause) {
      failed(pass, cause);
      return;
    }
    foldAway(row, () => {
      props.passkeys.setItems(
        (keys ?? []).filter((each) => each.id !== key.id),
      );
      done(pass, "Passkey removed.");
    });
  }

  const none = keys !== undefined && keys.length === 0;
  const loading = keys === undefined && props.passkeys.failed === null;
  const addButton = (
    <Button
      kind={none ? "primary" : "secondary"}
      inactive={pass.state.busy}
      onClick={() => void add()}
    >
      Add a passkey
    </Button>
  );

  return (
    <Frame name="security" labelledBy="security-title" tells>
      <Title id="security-title">Security.</Title>
      {none ? (
        <>
          <Banner kind="info" word="NO PASSKEY YET">
            Sign in with this device’s fingerprint, face or PIN. Nothing to
            type, nothing to phish.
          </Banner>
          {addButton}
        </>
      ) : null}
      {keys === undefined && props.passkeys.failed !== null ? (
        <Unread text={props.passkeys.failed} onRetry={props.passkeys.reload} />
      ) : null}
      {loading ? <Loader /> : null}
      <ul className={ROWS}>
        {(keys ?? []).map((key) => (
          <ListRow
            key={key.id}
            title={`Passkey · ${key.name}`}
            meta={`Added ${dayOf(key.createdAt)} · last used ${key.lastUsedAt === null ? "never" : whenOf(key.lastUsedAt)}`}
            action={
              <PlainButton
                className={ROW_TOOL}
                aria-label={`Remove passkey ${key.name}`}
                inactive={pass.state.busy}
                onClick={(event) => void remove(key, rowOf(event))}
              >
                Remove
              </PlainButton>
            }
          />
        ))}
        <ListRow
          title="Password"
          meta={passwordWords(props.password)}
          action={
            props.password === undefined ? undefined : props.password ? (
              <PlainButton
                className={ROW_TOOL}
                aria-label="Change password"
                inactive={pass.state.busy}
                onClick={() => void sendResetLink(pass, pass.user?.email ?? "")}
              >
                Change
              </PlainButton>
            ) : (
              <button
                className={ROW_TOOL}
                type="button"
                aria-label="Set a password"
                onClick={() =>
                  pass.dispatch({ type: "open", view: "profile-key" })
                }
              >
                Set
              </button>
            )
          }
        />
        <ListRow
          title="Recent sign-ins"
          meta={
            latest === undefined
              ? "--"
              : `${describeSignIn(latest)} · ${whenOf(latest.at)}`
          }
          action={
            <button
              className={ROW_TOOL}
              type="button"
              onClick={() => pass.dispatch({ type: "open", view: "revisions" })}
            >
              Revisions
            </button>
          }
        />
        <ListRow
          title="Delete account"
          meta="Your key, devices and app links go with it"
          action={
            <button
              className={ROW_TOOL}
              type="button"
              onClick={() => pass.dispatch({ type: "open", view: "delete" })}
            >
              Delete…
            </button>
          }
        />
      </ul>
      {none || loading ? null : addButton}
    </Frame>
  );
}

const LETTERS = ["No", "One", "Two", "Three", "Four", "Five", "Six"] as const;

function lettersLeft(typed: string, name: string): string {
  if (typed === name) return "That is the name.";
  if (!name.startsWith(typed)) return "That is not your username.";
  const left = name.length - typed.length;
  return `${LETTERS[left] ?? left} more ${left === 1 ? "letter" : "letters"}.`;
}

export function DeleteStep(props: { user: Identity }): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "delete";
  const [typed, setTyped] = useState("");
  const [wasShown, setWasShown] = useState(shown);
  if (shown !== wasShown) {
    setWasShown(shown);
    setTyped("");
  }
  const name = props.user.username ?? "";
  const matches = name !== "" && typed === name;

  async function remove(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    if (pass.state.busy || !matches) return;
    begin(pass);
    try {
      await withConfirmation(
        pass,
        () =>
          apiFetch("/api/account", {
            method: "DELETE",
            body: JSON.stringify({
              confirmEmail: props.user.email.toLowerCase(),
              confirmUsername: typed,
            }),
          }),
        "delete account",
      );
      goneOut(pass);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "challenge_failed") {
        redirectToFreshChallenge();
        return;
      }
      failed(pass, cause);
    }
  }

  return (
    <Frame name="delete" labelledBy="delete-title">
      <Title id="delete-title">Delete account.</Title>
      <Form onSubmit={(event) => void remove(event)}>
        <Field
          label={`TYPE ${name} TO CONFIRM`}
          name="confirm-delete-name"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={typed}
          onChange={(event) => setTyped(event.target.value)}
          hint={typed === "" ? undefined : lettersLeft(typed, name)}
          data-autofocus=""
        />
      </Form>
      <Banner kind="error" word="CANNOT BE UNDONE">
        Your apps lose you at their next check. A new key with the same email
        starts from nothing.
      </Banner>
      <Button
        kind="danger"
        why={`Type ${name} first.`}
        inactive={pass.state.busy || !matches}
        onClick={() => void remove()}
      >
        Delete for good
      </Button>
    </Frame>
  );
}
