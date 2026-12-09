import { Banner, Button } from "@pawl/ui";
import type { ReactNode } from "react";

import { sectionName } from "../flow";
import { Frame, signedOut, usePass } from "./context";
import { Eyebrow, Note, Title } from "./panel";

export function SlippedStep(): ReactNode {
  const pass = usePass();
  const name = sectionName(pass.state.resume ?? "profile");

  function again(): void {
    pass.setUser(null);
    pass.dispatch({ type: "open", view: "methods" });
  }

  return (
    <Frame name="slipped" labelledBy="slipped-title" stay>
      <Eyebrow>YOUR KEY · THE KEY SLIPPED</Eyebrow>
      <Title id="slipped-title">Your session ended.</Title>
      <Note>
        {`It ran out while you were away. Sign in again and you land back on ${name ?? "your key"}.`}
      </Note>
      <Banner kind="info" word="WHY">
        Sessions slide: seven days without use, never past thirty (NOTE 3).
      </Banner>
      <Button kind="primary" data-autofocus="" onClick={again}>
        Sign in again
      </Button>
      <Button kind="ghost" onClick={() => signedOut(pass)}>
        ‹ Leave
      </Button>
    </Frame>
  );
}
