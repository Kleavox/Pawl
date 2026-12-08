import { Button, Released } from "@pawl/ui";
import type { ReactNode } from "react";

import { Frame, signedOut, usePass } from "./context";
import { Note, Title } from "./panel";

export function ReleasedStep(): ReactNode {
  const pass = usePass();
  return (
    <Frame name="released" labelledBy="released-title" stay>
      <Released titleId="released-title">
        <Button
          kind="primary"
          data-autofocus=""
          onClick={() => signedOut(pass)}
        >
          Sign in again
        </Button>
      </Released>
    </Frame>
  );
}

export function GoneStep(): ReactNode {
  const pass = usePass();
  return (
    <Frame name="gone" labelledBy="gone-title" stay>
      <Title id="gone-title">This key is gone.</Title>
      <Note>
        Your devices and app links went with it. Apps notice at their next
        check.
      </Note>
      <Button kind="primary" data-autofocus="" onClick={() => signedOut(pass)}>
        Start over
      </Button>
    </Frame>
  );
}
