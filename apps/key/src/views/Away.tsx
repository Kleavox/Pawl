import { Button } from "@pawl/ui";
import type { ReactNode } from "react";

import { Frame, usePass } from "./context";
import { Note, Title } from "./panel";

export function AwayStep(): ReactNode {
  const pass = usePass();
  const name = pass.state.away === "github" ? "GitHub" : "Google";
  return (
    <Frame name="away" labelledBy="away-title">
      <Title id="away-title">Back in a moment.</Title>
      <Note>
        {`${name} asks who you are, then sends you straight back to this drawing. ${pass.client ?? "The app"} waits.`}
      </Note>
      <Button kind="secondary" arrow inactive>
        {`Opening ${name}…`}
      </Button>
    </Frame>
  );
}
