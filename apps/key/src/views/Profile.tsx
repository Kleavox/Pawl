import { createPasswordCredential } from "@pawl/crypto";
import type { Identity } from "@pawl/protocol";
import { Button, ListRow } from "@pawl/ui";
import { useState, type FormEvent, type ReactNode } from "react";

import { ApiError, apiFetch } from "../api";
import { api, redirectToFreshChallenge } from "../helpers";
import {
  begin,
  failed,
  Frame,
  refusedKey,
  SCREEN_FORM,
  signOutVia,
  usePass,
  withConfirmation,
  type Pass,
} from "./context";
import {
  Field,
  Form,
  PlainButton,
  ROW_TOOL,
  ROWS,
  Title,
  ViewButton,
} from "./panel";
import { sendResetLink } from "./reset";

const PROVIDER_LABELS: Record<string, string> = {
  password: "Password",
  google: "Google",
  github: "GitHub",
};

function saved(pass: Pass, text: string): void {
  pass.dispatch({ type: "open", view: "profile" });
  pass.dispatch({ type: "say", say: { kind: "success", text } });
}

function linked(providers: string[] | undefined): string {
  if (providers === undefined) return "--";
  const names = providers
    .filter((provider) => provider !== "password")
    .map((provider) => PROVIDER_LABELS[provider] ?? provider);
  return names.length === 0 ? "None" : names.join(" · ");
}

export function ProfileStep(props: {
  user: Identity;
  providers: string[] | undefined;
}): ReactNode {
  const pass = usePass();
  const { user, providers } = props;
  return (
    <Frame name="profile" labelledBy="profile-title" tells>
      <Title id="profile-title">Profile.</Title>
      <ul className={ROWS}>
        <ListRow
          title="Username"
          meta={user.username ?? "--"}
          action={
            <button
              className={ROW_TOOL}
              type="button"
              aria-label="Change username"
              onClick={() =>
                pass.dispatch({ type: "open", view: "profile-name" })
              }
            >
              Change
            </button>
          }
        />
        <ListRow title="Email" meta={user.email} />
        <ListRow
          title="Password"
          meta={
            providers === undefined
              ? "--"
              : providers.includes("password")
                ? "Set · hashed on your device"
                : "Not set"
          }
          action={
            providers === undefined ? undefined : providers.includes(
                "password",
              ) ? (
              <PlainButton
                className={ROW_TOOL}
                aria-label="Change password"
                inactive={pass.state.busy}
                onClick={() => void sendResetLink(pass, user.email)}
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
        <ListRow title="Linked sign-ins" meta={linked(providers)} />
      </ul>
      <Button
        kind="secondary"
        inactive={pass.state.busy}
        onClick={() => void signOutVia(pass, "/api/logout", "sign out")}
      >
        Sign out
      </Button>
    </Frame>
  );
}

export function ProfileNameStep(props: { user: Identity }): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "profile-name";
  const [name, setName] = useState(props.user.username ?? "");
  const [wasShown, setWasShown] = useState(shown);
  if (shown !== wasShown) {
    setWasShown(shown);
    if (shown) setName(props.user.username ?? "");
  }

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (pass.state.busy || name.trim() === "") return;
    begin(pass);
    try {
      const result = await apiFetch<{ ok: true; user: Identity }>(
        "/api/account",
        { method: "PATCH", body: JSON.stringify({ username: name }) },
      );
      pass.setUser(result.user);
      saved(pass, "Username updated.");
    } catch (cause) {
      failed(pass, cause);
    }
  }

  return (
    <Frame name="profile-name" labelledBy="profile-name-title">
      <Title id="profile-name-title">Change your username</Title>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => void save(event)}
      >
        <Field
          label="Username"
          id="profile-username"
          name="username"
          autoComplete="username"
          maxLength={20}
          value={name}
          onChange={(event) => setName(event.target.value)}
          data-autofocus
          action={
            <ViewButton
              tone="go"
              type="submit"
              inactive={pass.state.busy || name.trim() === ""}
            >
              Save
            </ViewButton>
          }
        />
      </Form>
    </Frame>
  );
}

export function ProfileKeyStep(props: { onPassword: () => void }): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "profile-key";
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [wasShown, setWasShown] = useState(shown);
  if (shown !== wasShown) {
    setWasShown(shown);
    setPassword("");
    setConfirm("");
  }

  async function save(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (pass.state.busy) return;
    if (refusedKey(pass, password, confirm)) return;
    begin(pass);
    try {
      const credential = await createPasswordCredential(password);
      await withConfirmation(
        pass,
        () => api("/api/account/password", { credential }),
        "set a password",
      );
      props.onPassword();
      saved(pass, "Password set. You can now sign in with it.");
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === "challenge_failed") {
        redirectToFreshChallenge();
        return;
      }
      failed(pass, cause);
    }
  }

  return (
    <Frame name="profile-key" labelledBy="profile-key-title" go="Save">
      <Title id="profile-key-title">Set a password</Title>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => void save(event)}
      >
        <Field
          label="New password"
          id="profile-password"
          name="new-password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          data-autofocus
        />
        <Field
          label="Confirm password"
          id="profile-confirm"
          name="confirm-new-password"
          type="password"
          autoComplete="new-password"
          minLength={12}
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
        />
      </Form>
    </Frame>
  );
}
