import { Button, Stamp } from "@pawl/ui";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { stampIn } from "../motion";
import { Frame, usePass } from "./context";
import { Actions, Note, Title } from "./panel";
import type { Made } from "./registered";

const SECRET_LABEL = "type-label text-ink-muted uppercase";

const SECRETS = "m-0 flex w-full min-w-0 flex-col gap-[12px]";

const SECRET = "relative flex min-w-0 flex-col gap-[4px]";

const SECRET_TEXT = "type-data min-w-0 break-all text-ink-strong select-all";

const COPY_REFUSED =
  "Copy did not work here. Select the text and copy it yourself.";

const two = (value: number): string => String(value).padStart(2, "0");

function clockOf(at: Date): string {
  return `${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;
}

export function SecretStep(props: {
  made: Made | null;
  editing: boolean;
  onDone: () => void;
}): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "registry-secret";
  const [copiedAt, setCopiedAt] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const made = shown ? props.made : null;
  const secret = made?.secret ?? null;

  useEffect(() => setCopiedAt(null), [props.made]);

  useLayoutEffect(() => {
    const stamp = box.current?.querySelector('[data-part="stamp"]');
    if (stamp) stampIn(stamp);
  }, [copiedAt]);

  function copy(): void {
    if (secret === null) return;
    const clipboard = globalThis.navigator?.clipboard;
    const refused = (): void =>
      pass.dispatch({
        type: "say",
        say: { kind: "error", text: COPY_REFUSED },
      });
    if (clipboard === undefined) {
      refused();
      return;
    }
    clipboard.writeText(secret).then(() => {
      pass.dispatch({ type: "say", say: null });
      setCopiedAt(clockOf(new Date()));
    }, refused);
  }

  return (
    <Frame name="registry-secret" labelledBy="registry-secret-title" stay>
      <Title id="registry-secret-title">
        {props.editing ? "Edit app — saved." : "New app — the secret."}
      </Title>
      <Note aside>
        {props.editing
          ? "Its settings are saved. Its secret is unchanged."
          : made !== null && secret === null
            ? "A public app has no secret. Put the client ID in the app’s settings."
            : "It is not shown again. Put both in the app’s settings."}
      </Note>
      {made === null ? (
        shown ? (
          <>
            <Note tone="line" role="status">
              The secret was not kept when this page was left, and it cannot be
              shown again. Remove the app and register it again for a new one.
            </Note>
            <Actions>
              <Button kind="primary" onClick={props.onDone}>
                Done
              </Button>
            </Actions>
          </>
        ) : null
      ) : (
        <>
          <dl className={SECRETS}>
            <div className={SECRET}>
              <dt className={SECRET_LABEL}>Client ID</dt>
              <dd className="m-0 min-w-0">
                <span className={SECRET_TEXT}>{made.client.id}</span>
              </dd>
            </div>
            {secret === null ? null : (
              <div ref={box} className={SECRET}>
                <dt className={SECRET_LABEL}>
                  Client secret · shown once · select all
                </dt>
                <dd className="m-0 min-w-0">
                  <span className={SECRET_TEXT}>{secret}</span>
                </dd>
                {copiedAt === null ? null : (
                  <Stamp
                    kind="copied"
                    lines={["COPIED", "SHOWN ONCE"]}
                    decorative
                    className="absolute top-1/2 right-[8px] -translate-y-1/2 -rotate-6"
                  />
                )}
              </div>
            )}
          </dl>
          <Note tone="line" role="status">
            {copiedAt === null ? "" : `Copied to the clipboard at ${copiedAt}.`}
          </Note>
          <Actions>
            {secret === null ? null : (
              <Button kind="secondary" onClick={copy}>
                Copy secret
              </Button>
            )}
            <Button kind="primary" onClick={props.onDone}>
              Done
            </Button>
          </Actions>
        </>
      )}
    </Frame>
  );
}
