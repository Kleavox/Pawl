import { LockoutTag, TAG_HANG } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { clock, REST_SECONDS, SECOND } from "../flow";
import { dropTag, hangTag } from "../motion";
import { Frame, leaveFor, usePass } from "./context";
import { Choice, Choices, Note, Title } from "./panel";

export function LockedStep(): ReactNode {
  const pass = usePass();
  const { providers, state } = pass;
  const minutes = Math.ceil((state.rest ?? REST_SECONDS) / 60);
  return (
    <Frame name="locked" labelledBy="locked-title">
      <Title id="locked-title">This address rests for a bit.</Title>
      <Note>
        Three wrong codes. Codes for <strong>{state.email}</strong> work again
        in {minutes} {minutes === 1 ? "minute" : "minutes"}. Another way in
        works now.
      </Note>
      <Choices>
        {providers.google ? (
          <Choice
            label="Continue with Google"
            data-method="google"
            onClick={() => leaveFor(pass, "google")}
          />
        ) : null}
        {providers.github ? (
          <Choice
            label="Continue with GitHub"
            data-method="github"
            onClick={() => leaveFor(pass, "github")}
          />
        ) : null}
        <Choice
          label="Use a password"
          data-method="password"
          onClick={() => pass.dispatch({ type: "open", view: "password" })}
        />
      </Choices>
    </Frame>
  );
}

export function Lockout(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "locked";
  const rest = pass.state.rest ?? REST_SECONDS;
  const [left, setLeft] = useState(rest);
  const holder = useRef<HTMLDivElement>(null);
  const latest = useRef(pass);
  latest.current = pass;

  useEffect(() => {
    if (!shown) return;
    let live = true;
    const end = Date.now() + rest * SECOND;
    setLeft(rest);
    const tagOf = (): Element | null =>
      holder.current?.querySelector('[data-part="lockout"]') ?? null;
    const hang = setTimeout(() => {
      const tag = tagOf();
      if (tag) hangTag(tag);
    }, BAR.lock.hang);
    const tick = setInterval(() => {
      const seconds = Math.max(0, Math.ceil((end - Date.now()) / SECOND));
      setLeft(seconds);
      if (seconds > 0) return;
      clearInterval(tick);
      const tag = tagOf();
      const [dropped] = tag ? dropTag(tag) : [];
      const reopen = (): void => {
        if (live) latest.current.dispatch({ type: "open", view: "code" });
      };
      if (dropped) dropped.addEventListener("finish", reopen);
      else reopen();
    }, SECOND);
    return () => {
      live = false;
      clearTimeout(hang);
      clearInterval(tick);
    };
  }, [shown]);

  if (!shown) return null;
  return (
    <div
      ref={holder}
      className="pointer-events-none absolute"
      style={{ left: TAG_HANG.x, top: TAG_HANG.y }}
    >
      <LockoutTag
        word="DANGER"
        lines={["LOCKED", "OUT"]}
        countdown={clock(left)}
        signed="SIGNED: PAWL"
      />
    </div>
  );
}
