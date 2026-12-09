import { Button, Stamp } from "@pawl/ui";
import { DUR } from "@pawl/ui/motion";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { snoozeOffer } from "../offer";
import { stampIn } from "../motion";
import { addPasskey, passkeyCancelled } from "../passkeys";
import {
  failed,
  Frame,
  handOff,
  leaveToApp,
  showHandOff,
  usePass,
  withConfirmation,
} from "./context";
import { Note, Title } from "./panel";

const two = (value: number): string => String(value).padStart(2, "0");

const STAMP_GRACE = DUR.flick;

export function OfferStep(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "offer";
  const [cut, setCut] = useState<string | null>(null);
  const stamp = useRef<HTMLDivElement>(null);
  const latest = useRef(pass);
  latest.current = pass;

  useLayoutEffect(() => {
    const mark = stamp.current?.querySelector('[data-part="stamp"]');
    if (cut === null || !mark) return;
    let shown = false;
    const show = (): void => {
      if (shown) return;
      shown = true;
      clearTimeout(fallback);
      showHandOff(latest.current);
    };
    const fallback = setTimeout(show, DUR.stamp + STAMP_GRACE);
    const [landed] = stampIn(mark);
    landed?.addEventListener("finish", show);
    return () => clearTimeout(fallback);
  }, [cut]);

  async function add(): Promise<void> {
    if (pass.state.busy || cut !== null) return;
    pass.dispatch({ type: "say", say: null });
    pass.dispatch({ type: "busy", busy: true });
    try {
      await withConfirmation(pass, addPasskey, "add a passkey");
    } catch (cause) {
      if (passkeyCancelled(cause)) {
        pass.dispatch({ type: "busy", busy: false });
        return;
      }
      failed(pass, cause);
      return;
    }
    snoozeOffer();
    pass.dispatch({ type: "busy", busy: false });
    leaveToApp();
    const now = new Date();
    setCut(`${two(now.getHours())}:${two(now.getMinutes())}`);
  }

  function later(): void {
    if (pass.state.busy || cut !== null) return;
    snoozeOffer();
    handOff(pass);
  }

  return (
    <Frame name="offer" labelledBy="offer-title" stay>
      <Title id="offer-title">Make it one touch.</Title>
      <Note>
        Next time, sign in with your fingerprint, face or PIN. Nothing to type,
        nothing to phish.
      </Note>
      <Button
        kind="primary"
        data-autofocus=""
        inactive={pass.state.busy || cut !== null}
        onClick={() => void add()}
      >
        Add a passkey
      </Button>
      <Button kind="ghost" onClick={later}>
        Not now
      </Button>
      <div ref={stamp}>
        {shown && cut !== null ? (
          <Stamp
            kind="key-cut"
            lines={["KEY CUT", cut]}
            className="absolute right-[48px] bottom-[48px] origin-bottom-right -rotate-6 scale-[1.2]"
          />
        ) : null}
      </div>
    </Frame>
  );
}
