import type { ReactNode } from "react";

import { Button, ButtonLink } from "../parts/Button";
import { Rack } from "../parts/Rack";
import { Released } from "../parts/Released";
import { RELEASE_LIFT } from "../world/geometry";
import { RELEASE_SCRIPT } from "./scripts";
import { openWords, Panel, renderWorldPage } from "./WorldPage";

interface LogoutAskOptions {
  issuer: string;
  build?: string;
  client: string | null;
  holder: string | null;
  days?: number;
  stay: string;
  fields: Record<string, string>;
}

interface ReleasedPageOptions {
  issuer: string;
  build?: string;
  client: string | null;
  next: string | null;
  signIn: string;
}

const HEADING =
  "type-heading-m m-0 min-w-0 text-ink-strong [overflow-wrap:anywhere]";

const TEXT = "type-body-s m-0 min-w-0 text-ink-body [overflow-wrap:anywhere]";

export function renderLogoutAskPage(options: LogoutAskOptions): string {
  const { client } = options;
  return renderWorldPage({
    title: "Sign out of Pawl?",
    page: "ask",
    framing: "A",
    issuer: options.issuer,
    build: options.build,
    wheel: 45,
    pawl: RELEASE_LIFT,
    hub: { top: "STATE", bottom: "OPEN" },
    titleBlock: {
      client: client ?? "—",
      holder: options.holder ?? "—",
      session: openWords(options.days),
    },
    details: (
      <Panel label={["DETAIL A", "SIGN-OUT"]}>
        <Rack
          teeth={[]}
          tag={
            client === null
              ? "SIGN OUT"
              : `SIGN OUT · ${client.toUpperCase()} ASKED`
          }
        />
        <h1 className={HEADING}>Sign out of Pawl?</h1>
        <p className={TEXT}>
          This ends your Pawl key on this browser. Apps that asked to be told
          are sent a signed message to sign you out too (back-channel logout).
        </p>
        <div className="flex min-w-0 flex-wrap items-center gap-[12px] phone:flex-col phone:items-stretch">
          <form
            id="logout"
            method="post"
            action="/oauth/logout"
            className="m-0"
          >
            {Object.entries(options.fields).map(([name, value]) => (
              <input key={name} type="hidden" name={name} value={value} />
            ))}
            <Button kind="primary" type="submit" autoFocus>
              Sign out
            </Button>
          </form>
          <ButtonLink kind="secondary" href={options.stay}>
            Stay signed in
          </ButtonLink>
        </div>
      </Panel>
    ),
  });
}

function Next(props: { next: string | null; signIn: string }): ReactNode {
  return props.next === null ? (
    <ButtonLink kind="primary" href={props.signIn} autoFocus>
      Sign in again
    </ButtonLink>
  ) : (
    <ButtonLink kind="ghost" href={props.next} autoFocus>
      Continue
    </ButtonLink>
  );
}

export function renderReleasedPage(options: ReleasedPageOptions): string {
  const { client, next } = options;
  return renderWorldPage({
    title: "Signed out · Pawl",
    page: "released",
    framing: "WHOLE",
    issuer: options.issuer,
    build: options.build,
    wheel: 45,
    hub: { top: "STATE", bottom: "CLOSED" },
    titleBlock: {
      client: client ?? "—",
      holder: "—",
      session: "CLOSED",
    },
    refresh: next === null ? undefined : `1;url=${next}`,
    scripts: next === null ? [] : [RELEASE_SCRIPT],
    details: (
      <Panel label={["CLOSED", "SIGNED OUT"]}>
        <Released back={next === null ? null : (client ?? "the app")}>
          <Next next={next} signIn={options.signIn} />
        </Released>
      </Panel>
    ),
  });
}
