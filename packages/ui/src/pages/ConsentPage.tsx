import type { CSSProperties, ReactNode } from "react";

import { Button } from "../parts/Button";
import { FocusMarks } from "../parts/FocusMarks";
import { Rack } from "../parts/Rack";
import { SheetLinks } from "../parts/SheetLinks";
import { Stamp } from "../parts/Stamp";
import { Detail } from "../world/Detail";
import { RELEASE_LIFT } from "../world/geometry";
import { CONSENT_SCRIPT } from "./scripts";
import { openWords, renderWorldPage } from "./WorldPage";

interface ConsentPageOptions {
  issuer: string;
  build?: string;
  client: string;
  host: string;
  holder: string;
  email: string;
  scopes: readonly string[];
  query: string;
  days?: number;
}

const ASK = "in-data-[decision]:hidden";
const ALLOWED = "hidden in-data-[decision=allow]:block";
const DENIED = "hidden in-data-[decision=deny]:block";

const OTHERS = "Other apps get a different one, so they cannot match you";

function rows(
  options: ConsentPageOptions,
): { label: string; value: string | null; note: string | null }[] {
  const found = [];
  if (options.scopes.includes("profile")) {
    found.push({
      label: "Your username",
      value: options.holder,
      note: null,
    });
  }
  if (options.scopes.includes("email")) {
    found.push({ label: "Your email", value: options.email, note: null });
  }
  found.push({
    label: `A private ID, only for ${options.client}`,
    value: null,
    note: OTHERS,
  });
  return found;
}

function Row(props: {
  at: number;
  label: string;
  value: string | null;
  note: string | null;
}): ReactNode {
  return (
    <li
      data-enter="row"
      style={{ "--i": props.at } as CSSProperties}
      className="m-0 grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-baseline gap-x-[24px] phone:grid-cols-[minmax(0,1fr)_auto] border-t border-rule-faint py-[10px] first:border-t-0"
    >
      <div className="min-w-0">
        <p className="type-body-strong m-0 min-w-0 text-ink-strong [overflow-wrap:anywhere]">
          {props.label}
        </p>
        {props.note === null ? null : (
          <p className="type-body-s m-0 min-w-0 text-ink-body [overflow-wrap:anywhere]">
            {props.note}
          </p>
        )}
      </div>
      <p className="type-data m-0 min-w-0 justify-self-end text-ink-strong phone:col-start-1 phone:row-start-2 phone:justify-self-start [overflow-wrap:anywhere]">
        {props.value}
      </p>
      <p
        data-sent=""
        style={{ "--i": props.at } as CSSProperties}
        className="type-label m-0 text-state-ok phone:col-start-2 phone:row-start-1"
      >
        ✓ SENT
      </p>
    </li>
  );
}

export function renderConsentPage(options: ConsentPageOptions): string {
  const { client, host } = options;
  const shown = rows(options);
  return renderWorldPage({
    title: `${client} wants to know you · Pawl`,
    page: "consent",
    framing: "C",
    issuer: options.issuer,
    build: options.build,
    wheel: 45,
    pawl: RELEASE_LIFT,
    titleBlock: {
      client,
      holder: options.holder,
      session: openWords(options.days),
    },
    scripts: [CONSENT_SCRIPT],
    details: (
      <Detail at="C">
        <div className="box-border flex h-full min-w-0 flex-col items-start gap-[16px] px-[42px] pt-[56px] pb-[52px] phone:h-auto phone:p-0">
          <div className={ASK}>
            <Rack teeth={[]} tag={`OUTSIDE APP · ASKS ONCE · ${host}`} />
          </div>
          <div className={ALLOWED}>
            <Rack teeth={[]} tag="OUTSIDE APP · ALLOWED" />
          </div>
          <div className={DENIED}>
            <Rack teeth={[]} tag="OUTSIDE APP · DENIED" />
          </div>
          <h1 className="type-heading-m m-0 min-w-0 text-ink-strong [overflow-wrap:anywhere]">
            <span className={ASK}>{`${client} wants to know you.`}</span>
            <span className={ALLOWED}>{`Handing it to ${client}.`}</span>
            <span className={DENIED}>{`${client} gets nothing.`}</span>
          </h1>
          <p className="type-body-s m-0 min-w-0 text-ink-body [overflow-wrap:anywhere]">
            <span className={ASK}>
              Below the cut is everything that crosses over. Nothing else does.
            </span>
            <span className={ALLOWED}>
              You can take it back any time: Your key → 03 Apps.
            </span>
            <span className={DENIED}>
              {`Back to ${client}, empty-handed. You stay signed in to Pawl.`}
            </span>
          </p>
          <ul className="m-0 flex w-full min-w-0 list-none flex-col p-0">
            {shown.map((row, at) => (
              <Row key={row.label} at={at} {...row} />
            ))}
          </ul>
          <form
            id="consent"
            method="post"
            action="/oauth/consent"
            data-enter="buttons"
            className="m-0 flex min-w-0 flex-wrap items-center gap-[12px] in-data-[decision]:hidden phone:w-full phone:flex-col phone:items-stretch"
          >
            <input type="hidden" name="request" value={options.query} />
            <FocusMarks>
              <Button
                kind="primary"
                type="submit"
                name="decision"
                value="allow"
                autoFocus
              >
                Allow
              </Button>
            </FocusMarks>
            <Button kind="secondary" type="submit" name="decision" value="deny">
              Deny
            </Button>
            <Button
              kind="ghost"
              type="submit"
              name="decision"
              value="switch"
              arrow
              className="phone:self-start"
            >
              {`Not ${options.holder}? Switch`}
            </Button>
          </form>
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-[24px] right-[48px] rotate-[-5deg] phone:hidden"
        >
          <Stamp
            kind="for"
            lines={[`FOR ${client.toUpperCase()}`, `BACK TO ${host}`]}
          />
        </div>
        <div
          data-stamp="approved"
          aria-hidden="true"
          className="pointer-events-none absolute top-[406px] left-[738px] rotate-[-9deg] phone:static phone:m-[8px] phone:hidden phone:self-start phone:in-data-[decision=allow]:block"
        >
          <Stamp kind="approved" lines={["APPROVED", "CHECKED BY YOU"]} />
        </div>
        <div
          data-stamp="denied"
          aria-hidden="true"
          className="pointer-events-none absolute top-[406px] left-[753px] rotate-[-7deg] phone:static phone:m-[8px] phone:hidden phone:self-start phone:in-data-[decision=deny]:block"
        >
          <Stamp kind="denied" lines={["DENIED", "NOTHING WAS SENT"]} />
        </div>
        <SheetLinks />
      </Detail>
    ),
  });
}
