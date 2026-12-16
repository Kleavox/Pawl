import { Agreement, Button, Field } from "@pawl/ui";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { methodChoices, type Method } from "../flow";
import { oauthErrorMessage, returnTo } from "../helpers";
import {
  autofillAvailable,
  passkeysAvailable,
  platformKeyAvailable,
  signInWithPasskey,
  stopPasskeyPrompt,
} from "../passkeys";
import { loginHintOf } from "../return-to";
import { useHumanCheck } from "../useChallenge";
import {
  finish,
  Frame,
  leaveFor,
  passkeyFailed,
  usePass,
  type Pass,
} from "./context";
import { Form, LINK, Note, Title } from "./panel";

const REFUSED = new Set([
  "oauth_cancelled",
  "oauth_failed",
  "oauth_state_expired",
]);

const NAMED = { google: "Google", github: "GitHub" } as const;

const LABEL: Record<Exclude<Method, "passkey">, string> = {
  google: "Continue with Google",
  github: "Continue with GitHub",
  email: "Email me a code",
  password: "Use a password",
};

function usePasskeyAutofill(shown: boolean, pass: Pass): ReactNode {
  const human = useHumanCheck(shown);
  const latest = useRef(pass);
  latest.current = pass;

  useEffect(() => {
    if (!shown) return;
    let live = true;
    void (async () => {
      if (!(await autofillAvailable()) || !live) return;
      let picked = false;
      try {
        const result = await human.checked(() => {
          picked = false;
          return signInWithPasskey(
            true,
            () => live,
            () => {
              picked = true;
            },
          );
        });
        if (live) finish(latest.current, result.user, "passkey");
      } catch (cause) {
        if (live) passkeyFailed(latest.current, cause, !picked);
      }
    })();
    return () => {
      live = false;
      stopPasskeyPrompt();
    };
  }, [shown]);

  return human.widget;
}

export function Methods(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "methods";
  const widget = usePasskeyAutofill(shown, pass);
  const [email, setEmail] = useState(pass.state.email);
  const [platform, setPlatform] = useState<boolean | null>(null);
  const [oauth, setOauth] = useState<ReturnType<
    typeof oauthErrorMessage
  > | null>(null);
  const choices = methodChoices(pass.providers);
  const client = pass.client;

  useEffect(() => {
    let live = true;
    const code = new URLSearchParams(window.location.search).get("oauthError");
    setOauth(
      pass.came !== null && code !== null && REFUSED.has(code)
        ? {
            kind: "error",
            text: `${NAMED[pass.came]} didn’t sign you in. Nothing changed.`,
          }
        : oauthErrorMessage(code),
    );
    const hint = loginHintOf(window.location.search, returnTo);
    if (hint !== null) setEmail((typed) => (typed === "" ? hint : typed));
    void platformKeyAvailable().then((available) => {
      if (live) setPlatform(available);
    });
    return () => {
      live = false;
    };
  }, []);

  function askKey(): void {
    if (pass.state.busy) return;
    if (!passkeysAvailable()) {
      pass.dispatch({
        type: "say",
        say: { kind: "error", text: "This browser cannot use passkeys." },
      });
      return;
    }
    pass.dispatch({ type: "open", view: "passkey" });
  }

  function mailMe(event?: FormEvent): void {
    event?.preventDefault();
    pass.dispatch({ type: "email", email: email.trim() });
    pass.dispatch({ type: "open", view: "email" });
  }

  function choose(method: Method): void {
    if (method === "google" || method === "github") leaveFor(pass, method);
    else if (method === "email") mailMe();
    else pass.dispatch({ type: "open", view: method });
  }

  const elsewhere = platform === false && !pass.passkeyOnly;
  const passkey = (
    <Button
      key="passkey"
      kind={elsewhere ? "secondary" : "primary"}
      full
      data-method="passkey"
      data-autofocus=""
      onClick={askKey}
    >
      {elsewhere ? "Use a passkey on another device" : "Use a passkey"}
    </Button>
  );

  const field = (
    <Form key="field" onSubmit={mailMe}>
      <Field
        label="Email or passkey"
        type="email"
        autoComplete="username webauthn"
        placeholder="name@example.com"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        hint="Your device may offer your passkey here as you type."
      />
    </Form>
  );

  return (
    <Frame name="methods" labelledBy="methods-title">
      <Title id="methods-title">
        {pass.reauth
          ? "Confirm it’s you."
          : `Sign in to ${client ?? pass.siteName}.`}
      </Title>
      <Note>
        {pass.passkeyOnly
          ? `${client ?? "This app"} lets a key in only with its passkey.`
          : pass.reauth
            ? `${client ?? "An app"} asked you to sign in again.`
            : "Your passkey signs you in at once. The others take a step or two."}
      </Note>
      {pass.passkeyOnly ? (
        <>
          {passkey}
          <Note tone="line" aside>
            No passkey yet?{" "}
            <a className={LINK} href="/">
              Sign in to your key
            </a>
            , add one under Security, then open {client ?? "the app"} again.
          </Note>
        </>
      ) : (
        <>
          {elsewhere ? [field, passkey] : [passkey, field]}
          {choices
            .filter(
              ({ method }) => method !== "passkey" && method !== "password",
            )
            .map(({ method }) => (
              <Button
                key={method}
                kind="secondary"
                full
                data-method={method}
                onClick={() => choose(method)}
              >
                {LABEL[method as Exclude<Method, "passkey">]}
              </Button>
            ))}
          <Button
            kind="ghost"
            data-method="password"
            onClick={() => choose("password")}
          >
            {LABEL.password}
          </Button>
        </>
      )}
      {oauth === null ? null : (
        <Note tone={oauth.kind === "info" ? "plain" : "tries"} aside>
          {oauth.text}
        </Note>
      )}
      {pass.reauth || pass.passkeyOnly ? null : (
        <Note tone="line" aside>
          No account?{" "}
          <button
            className={LINK}
            type="button"
            onClick={() => pass.dispatch({ type: "open", view: "register" })}
          >
            Create one
          </button>
        </Note>
      )}
      <Agreement />
      {widget}
    </Frame>
  );
}
