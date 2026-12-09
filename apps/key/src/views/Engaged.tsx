import { Stamp } from "@pawl/ui";
import { useMemo, type ReactNode } from "react";

import { Frame, usePass } from "./context";
import { Note, Title } from "./panel";

const two = (value: number): string => String(value).padStart(2, "0");

function timeOf(at: Date): string {
  return `${two(at.getHours())}:${two(at.getMinutes())}`;
}

export function EngagedStep(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "engaged";
  const passkey = pass.state.via === "passkey";
  const name = pass.user?.username ?? "";
  const stamped = useMemo(() => (shown ? timeOf(new Date()) : ""), [shown]);
  return (
    <Frame name="engaged" labelledBy="engaged-title" autofocus stay>
      <Title id="engaged-title">{`Back to ${pass.client ?? "the app"}…`}</Title>
      <Note>
        {passkey
          ? `Signed in as ${name} with your passkey.`
          : `Signed in as ${name}. Nothing else to press.`}
      </Note>
      {shown ? (
        <Stamp
          kind="signed"
          lines={[
            "SIGNED",
            `${passkey ? "PASSKEY" : name.toUpperCase()} · ${stamped}`,
          ]}
          className="absolute right-[48px] bottom-[48px] origin-bottom-right -rotate-6 scale-[1.2]"
        />
      ) : null}
    </Frame>
  );
}
