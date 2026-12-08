import { Banner, Button } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { hearVerified } from "../channel";
import { clock, COOLDOWN_SECONDS, SECOND } from "../flow";
import { api } from "../helpers";
import { sign } from "../motion";
import { sceneNow } from "../motion/scene";
import type { SessionResponse } from "../types";
import { useChallenge } from "../useChallenge";
import { failed, finish, Frame, usePass } from "./context";
import { Note, Title } from "./panel";

function secondsLeft(since: number): number {
  const spent = Math.floor((Date.now() - since) / SECOND);
  return Math.min(COOLDOWN_SECONDS, Math.max(0, COOLDOWN_SECONDS - spent));
}

export function WaitingStep(): ReactNode {
  const pass = usePass();
  const { state } = pass;
  const shown = state.view === "waiting";
  const challenge = useChallenge({ active: shown });
  const latest = useRef(pass);
  latest.current = pass;
  const moving = useRef(false);
  const opened = useRef(false);
  const [left, setLeft] = useState(COOLDOWN_SECONDS);

  useEffect(() => {
    if (!shown) return;
    moving.current = false;
    opened.current = false;
    const check = async (heard: boolean): Promise<void> => {
      if (heard) opened.current = true;
      if (moving.current) return;
      try {
        const session = await api<SessionResponse>("/api/session");
        if (moving.current) return;
        if (session.authenticated && session.user) {
          moving.current = true;
          finish(latest.current, session.user);
        } else if (opened.current) {
          moving.current = true;
          latest.current.dispatch({ type: "link-opened" });
        }
      } catch {
        return;
      }
    };
    const stop = hearVerified(() => void check(true));
    const poll = setInterval(() => {
      if (document.visibilityState === "visible") void check(false);
    }, BAR.listen.poll);
    const tap = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const parts = sceneNow("waiting");
      if (parts !== null) sign(parts);
    }, BAR.listen.every);
    return () => {
      stop();
      clearInterval(poll);
      clearInterval(tap);
    };
  }, [shown]);

  useEffect(() => {
    if (!shown) return;
    const tick = (): void => setLeft(secondsLeft(latest.current.state.codeAt));
    tick();
    const timer = setInterval(tick, SECOND);
    return () => clearInterval(timer);
  }, [shown, state.codeAt]);

  async function again(): Promise<void> {
    if (state.busy || left > 0) return;
    pass.dispatch({ type: "say", say: null });
    pass.dispatch({ type: "busy", busy: true });
    try {
      await challenge.ensure();
      await api("/api/verification/resend", { email: state.email });
    } catch (cause) {
      failed(pass, cause);
      return;
    }
    pass.dispatch({ type: "busy", busy: false });
    pass.dispatch({ type: "waiting", at: Date.now() });
  }

  return (
    <Frame name="waiting" labelledBy="waiting-title" stay>
      <Title id="waiting-title">Open the link we sent.</Title>
      <Note>
        Sent to <strong>{state.email}</strong>. This tab moves on by itself the
        moment you open the link in this browser.
      </Note>
      <Note tone="line">
        Opened it on another device? Come back and sign in.
      </Note>
      <Button
        kind="secondary"
        onClick={() => pass.dispatch({ type: "open", view: "password" })}
      >
        Sign in
      </Button>
      {left > 0 ? (
        <Note tone="line" role="timer">
          {`Send again in ${clock(left)}`}
        </Note>
      ) : (
        <Button kind="ghost" onClick={() => void again()}>
          Send again
        </Button>
      )}
      <Banner kind="info" word="LISTENING">
        No need to come back and press anything.
      </Banner>
      <Button
        kind="ghost"
        onClick={() => pass.dispatch({ type: "wrong-address" })}
      >
        Wrong address?
      </Button>
      {shown ? challenge.widget : null}
    </Frame>
  );
}
