import { Button } from "@pawl/ui";
import { useEffect, useRef, type ReactNode } from "react";

import { ApiError } from "../api";
import { PASSKEY_WAIT_MS, sectionName, type PassView } from "../flow";
import {
  confirmWithPasskey,
  passkeyCancelled,
  passkeysAvailable,
  stopPasskeyPrompt,
} from "../passkeys";
import { failed, Frame, usePass } from "./context";
import { Back, Note, Title } from "./panel";

const APART: Readonly<Partial<Record<PassView, string>>> = {
  "welcome-key": "Password",
  offer: "Passkey",
};

const FINAL = new Set(["delete account", "remove a passkey"]);

export function CatchStep(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "catch";
  const latest = useRef(pass);
  latest.current = pass;
  const from = pass.state.confirming ?? "profile";
  const origin = APART[from] ?? sectionName(from) ?? "Back";

  useEffect(() => {
    if (!shown) return;
    return () => stopPasskeyPrompt();
  }, [shown]);

  function refuse(text: string): void {
    pass.dispatch({ type: "busy", busy: false });
    pass.dispatch({ type: "say", say: { kind: "error", text } });
  }

  async function usePasskey(): Promise<void> {
    if (pass.state.busy) return;
    if (!passkeysAvailable()) {
      refuse("This browser cannot use passkeys. Email a code instead.");
      return;
    }
    pass.dispatch({ type: "say", say: null });
    pass.dispatch({ type: "busy", busy: true });
    const timer = setTimeout(stopPasskeyPrompt, PASSKEY_WAIT_MS);
    try {
      await confirmWithPasskey();
    } catch (cause) {
      clearTimeout(timer);
      if (passkeyCancelled(cause)) {
        refuse("No passkey used. Nothing was sent.");
      } else if (cause instanceof ApiError && cause.code === "no_passkey") {
        refuse("This key has no passkey yet. Email a code instead.");
      } else {
        failed(latest.current, cause);
      }
      return;
    }
    clearTimeout(timer);
    latest.current.endConfirmation();
  }

  function byEmail(): void {
    if (pass.state.busy) return;
    pass.dispatch({
      type: "confirm",
      email: pass.user?.email ?? "",
      at: Date.now(),
    });
  }

  return (
    <Frame name="catch" labelledBy="catch-title" stay>
      <Title id="catch-title">Confirm it’s you.</Title>
      <Note>
        {FINAL.has(pass.state.catching)
          ? "This can’t be undone, so we ask again. Good for 5 minutes."
          : "This one needs a fresh check. Good for 5 minutes."}
      </Note>
      <Button
        kind="primary"
        full
        data-method="passkey"
        data-autofocus=""
        aria-busy={pass.state.busy ? true : undefined}
        inactive={pass.state.busy}
        onClick={() => void usePasskey()}
      >
        Use a passkey
      </Button>
      <Button
        kind="secondary"
        full
        data-method="email"
        inactive={pass.state.busy}
        onClick={byEmail}
      >
        Email me a code
      </Button>
      <Back label={origin} onClick={() => pass.dispatch({ type: "back" })} />
    </Frame>
  );
}
