import { LockoutTag, TAG_HANG } from "@pawl/ui";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { dropTag, hangTag } from "../motion";
import { usePass } from "./context";

export function HoldTag(): ReactNode {
  const pass = usePass();
  const wanted = pass.state.held || pass.state.view === "challenge";
  const [mounted, setMounted] = useState(false);
  const holder = useRef<HTMLDivElement>(null);
  const hung = useRef(false);

  useEffect(() => {
    if (wanted) setMounted(true);
  }, [wanted]);

  useLayoutEffect(() => {
    const tag = holder.current?.querySelector('[data-part="lockout"]');
    if (!tag) return;
    if (wanted && !hung.current) {
      hung.current = true;
      hangTag(tag);
    } else if (!wanted && hung.current) {
      hung.current = false;
      const [dropped] = dropTag(tag);
      dropped?.addEventListener("finish", () => setMounted(false));
    }
  }, [wanted, mounted]);

  if (!mounted) return null;
  return (
    <div
      ref={holder}
      className="pointer-events-none absolute"
      style={{ left: TAG_HANG.x, top: TAG_HANG.y }}
    >
      <LockoutTag
        word="HOLD"
        lines={["HUMAN", "CHECK"]}
        signed="SIGNED: PAWL"
      />
    </div>
  );
}
