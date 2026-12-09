import { Button } from "@pawl/ui";
import { useEffect, useRef, type ReactNode } from "react";

import { PASSKEY_WAIT_MS } from "../flow";
import { signInWithPasskey, stopPasskeyPrompt } from "../passkeys";
import { finish, Frame, passkeyFailed, usePass } from "./context";
import { Note, Title } from "./panel";

export function PasskeyStep(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "passkey";
  const latest = useRef(pass);
  latest.current = pass;

  useEffect(() => {
    if (!shown) return;
    let live = true;
    const timer = setTimeout(stopPasskeyPrompt, PASSKEY_WAIT_MS);
    void (async () => {
      try {
        const result = await signInWithPasskey(false, () => live);
        if (live) finish(latest.current, result.user, "passkey");
      } catch (cause) {
        if (live) passkeyFailed(latest.current, cause);
      }
    })();
    return () => {
      live = false;
      clearTimeout(timer);
      stopPasskeyPrompt();
    };
  }, [shown]);

  return (
    <Frame name="passkey" labelledBy="passkey-title" autofocus>
      <Title id="passkey-title">Touch your key.</Title>
      <Note>
        Your device is asking for your fingerprint, face or PIN. Pawl never sees
        it.
      </Note>
    </Frame>
  );
}

export function PasskeyOffStep(): ReactNode {
  const pass = usePass();
  return (
    <Frame name="passkey-off" labelledBy="passkey-off-title">
      <Title id="passkey-off-title">No passkey used.</Title>
      <Note>
        You cancelled, or your device did not answer. Nothing was sent.
      </Note>
      <Button
        kind="primary"
        full
        data-method="passkey"
        data-autofocus=""
        onClick={() => pass.dispatch({ type: "open", view: "passkey" })}
      >
        Try the passkey again
      </Button>
      <Button
        kind="secondary"
        full
        data-method="email"
        onClick={() => pass.dispatch({ type: "open", view: "email" })}
      >
        Email me a code
      </Button>
    </Frame>
  );
}
