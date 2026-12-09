import { createPasswordCredential } from "@pawl/crypto";
import { Banner } from "@pawl/ui";
import { useState, type FormEvent, type ReactNode } from "react";

import { errorMessage } from "../api";
import { tellVerified } from "../channel";
import { api } from "../helpers";
import { useChallenge } from "../useChallenge";
import { Frame, refusedKey, SCREEN_FORM, usePass } from "./context";
import {
  Actions,
  Field,
  Form,
  Loader,
  Note,
  Title,
  ViewButton,
  ViewLink,
} from "./panel";

type Outcome =
  | { status: "loading" }
  | { status: "done"; text: string }
  | { status: "failed"; text: string };

function token(): string {
  return typeof window === "undefined"
    ? ""
    : (new URLSearchParams(window.location.search).get("token") ?? "");
}

function usePress(
  run: () => Promise<string>,
  missing: string,
): { outcome: Outcome | { status: "ready" }; press: () => Promise<void> } {
  const [outcome, setOutcome] = useState<Outcome | { status: "ready" }>({
    status: "ready",
  });

  async function press(): Promise<void> {
    if (outcome.status !== "ready") return;
    if (token() === "") {
      setOutcome({ status: "failed", text: missing });
      return;
    }
    setOutcome({ status: "loading" });
    try {
      setOutcome({ status: "done", text: await run() });
    } catch (cause) {
      setOutcome({ status: "failed", text: errorMessage(cause) });
    }
  }

  return { outcome, press };
}

function Outcome(props: {
  outcome: Outcome;
  title: { loading: string; done: string; failed: string };
  next: { href: string; label: string };
  closing?: string;
}): ReactNode {
  const { outcome } = props;
  return (
    <>
      <Title>{props.title[outcome.status]}</Title>
      {outcome.status === "loading" ? (
        <Loader />
      ) : outcome.status === "failed" ? (
        <Banner kind="error" word="FAULT">
          {outcome.text}
        </Banner>
      ) : (
        <Note>{outcome.text}</Note>
      )}
      {outcome.status === "done" && props.closing !== undefined ? (
        <Banner kind="success" word="VERIFIED">
          {props.closing}
        </Banner>
      ) : null}
      {outcome.status === "loading" ? null : (
        <Actions>
          <ViewLink tone="go" href={props.next.href}>
            {props.next.label}
          </ViewLink>
        </Actions>
      )}
    </>
  );
}

export function VerifyStep(): ReactNode {
  const { outcome, press } = usePress(async () => {
    const result = await api<{ ok: true; keptPassword: boolean }>(
      "/api/verify-email",
      { token: token() },
    );
    tellVerified();
    return result.keptPassword
      ? "Email verified. You can now sign in."
      : "Email verified. This link was not opened in the browser you signed up in, so the password was dropped. Sign in with an email code and set it again.";
  }, "Verification token is missing.");
  return (
    <Frame name="verify" label="Verify email">
      {outcome.status === "ready" ? (
        <>
          <Title>Verify your email</Title>
          <Note>Press Verify to confirm this address.</Note>
          <ViewButton tone="go" onClick={() => void press()}>
            Verify
          </ViewButton>
        </>
      ) : (
        <Outcome
          outcome={outcome}
          title={{
            loading: "Checking the link",
            done: "Email verified",
            failed: "Verification failed",
          }}
          next={{ href: "/", label: "Continue to sign in" }}
          closing="You can close this tab."
        />
      )}
    </Frame>
  );
}

export function LinkStep(): ReactNode {
  const { outcome, press } = usePress(async () => {
    const result = await api<{ ok: true; provider: string }>(
      "/api/oauth/link",
      { token: token() },
    );
    return `${result.provider === "google" ? "Google" : "GitHub"} linked. You can now use it to sign in to this account.`;
  }, "The linking token is missing.");
  return (
    <Frame name="link" label="Link sign-in provider">
      {outcome.status === "ready" ? (
        <>
          <Title>Link a sign-in provider</Title>
          <Note>
            Press Link to let that account sign in to this one. If you did not
            ask for this, leave the page.
          </Note>
          <ViewButton tone="go" onClick={() => void press()}>
            Link
          </ViewButton>
        </>
      ) : (
        <Outcome
          outcome={outcome}
          title={{
            loading: "Linking…",
            done: "Provider linked",
            failed: "Linking failed",
          }}
          next={{ href: "/", label: "Go to sign in" }}
        />
      )}
    </Frame>
  );
}

export function ResetStep(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "reset";
  const [password, setPassword] = useState("");
  const [done, setDone] = useState("");

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (pass.state.busy || done !== "") return;
    if (token() === "") {
      pass.dispatch({
        type: "say",
        say: { kind: "error", text: "Reset token is missing." },
      });
      return;
    }
    if (refusedKey(pass, password)) return;
    pass.dispatch({ type: "say", say: null });
    pass.dispatch({ type: "busy", busy: true });
    try {
      await api("/api/password/reset", {
        token: token(),
        credential: await createPasswordCredential(password),
      });
      setPassword("");
      setDone("Password updated. All previous sessions were revoked.");
    } catch (cause) {
      pass.dispatch({
        type: "say",
        say: { kind: "error", text: errorMessage(cause) },
      });
    } finally {
      pass.dispatch({ type: "busy", busy: false });
    }
  }

  return (
    <Frame
      name="reset"
      labelledBy="reset-title"
      go={done === "" ? "Update" : undefined}
    >
      <Title id="reset-title">Choose a new password</Title>
      <Note aside>
        This signs your account out everywhere and gives it a new encryption
        key.
      </Note>
      {done === "" ? (
        <Form
          id={shown ? SCREEN_FORM : undefined}
          onSubmit={(event) => void submit(event)}
        >
          <Field
            label="New password"
            id="reset-password"
            name="password"
            type="password"
            autoComplete="new-password"
            minLength={12}
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            data-autofocus
          />
        </Form>
      ) : (
        <>
          <Note>{done}</Note>
          <Actions>
            <ViewLink tone="go" href="/">
              Return to sign in
            </ViewLink>
          </Actions>
        </>
      )}
    </Frame>
  );
}

export function ChallengeStep(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "challenge";
  const params =
    typeof window === "undefined"
      ? new URLSearchParams()
      : new URLSearchParams(window.location.search);
  const challenge = useChallenge({
    scope: params.get("scope") === "fresh" ? "fresh" : "basic",
    returnTo: params.get("returnTo"),
    skipStatusCheck: true,
    onComplete: (target) => window.location.assign(target),
    active: shown,
  });
  return (
    <Frame name="challenge" label="Security check">
      <Title>One quick check.</Title>
      <Note>
        Many tries came from this network just now. Show you are a person and
        the wheel turns again.
      </Note>
      {challenge.failed ? null : <Loader />}
      {shown ? challenge.widget : null}
    </Frame>
  );
}
