import type { ReactNode } from "react";

import { Frame, usePass } from "./context";
import { Eyebrow, Note } from "./panel";

export function RevisionsStep(): ReactNode {
  return <Frame name="revisions" label="Recent sign-ins" />;
}

const NOTES = {
  1: "Your password is hashed on this device. Pawl receives only the result and keeps a hash of that, so it cannot read your password or give it back.",
  2: "Each outside app gets its own ID for you, so two apps cannot match notes about you.",
} as const;

export function NoteStep(): ReactNode {
  const { note } = usePass().state;
  return (
    <Frame name="note" label={`Note ${note}`}>
      <Eyebrow>{`NOTE ${note}`}</Eyebrow>
      <Note tone="line">{NOTES[note]}</Note>
    </Frame>
  );
}
