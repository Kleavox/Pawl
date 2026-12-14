import type { ReactNode } from "react";

import { Banner } from "../parts/Banner";
import { Button, ButtonLink } from "../parts/Button";
import { Rack } from "../parts/Rack";
import { RevisionCloud } from "../parts/RevisionCloud";
import { StickyNote } from "../parts/StickyNote";
import { Detail } from "../world/Detail";
import { RELEASE_LIFT } from "../world/geometry";
import { COPY_SCRIPT } from "./scripts";
import { openWords, Panel, renderWorldPage } from "./WorldPage";

interface BadRequestOptions {
  issuer: string;
  build?: string;
  clientId: string | null;
  address: string | null;
}

interface RefusedOptions {
  issuer: string;
  build?: string;
  client: string;
  host: string;
  username: string | null;
  email: string;
  rule: "owner" | "listed";
  query: string;
  back: string;
  days?: number;
}

interface NotFoundOptions {
  issuer: string;
  build?: string;
  host: string;
  path: string;
}

interface FaultOptions {
  issuer: string;
  build?: string;
  reference: string | null;
  retry: string;
}

export const PATH_LIMIT = 80;
const SHOWN_LIMIT = 100;
const KEPT_LIMIT = 2048;
const CHARACTER = 7.8;

const TORN =
  "150,0 420,0 420,300 368,262 350,236 318,244 296,204 262,214 240,170 204,176 188,128 152,132 150,84 120,70 132,32";

const HEADING =
  "type-heading-m m-0 min-w-0 text-ink-strong [overflow-wrap:anywhere]";

const TEXT = "type-body-s m-0 min-w-0 text-ink-body [overflow-wrap:anywhere]";

function cut(text: string, limit: number): string {
  const letters = [...text];
  return letters.length > limit ? `${letters.slice(0, limit).join("")}…` : text;
}

function Fact(props: {
  name: string;
  value: string | null;
  cloud?: boolean;
}): ReactNode {
  const text = props.value === null ? "—" : cut(props.value, SHOWN_LIMIT);
  const width = Math.ceil([...text].length * CHARACTER) + 52;
  return (
    <div
      className={
        props.cloud === true
          ? "flex min-w-0 flex-col gap-[24px] phone:gap-[2px]"
          : "flex min-w-0 flex-col gap-[2px]"
      }
    >
      <dt className="type-label min-w-0 text-ink-muted">{props.name}</dt>
      <dd className="relative m-0 min-w-0">
        <span
          className="type-data inline-block min-w-0 py-[6px] text-ink-strong [overflow-wrap:anywhere]"
          title={props.value ?? undefined}
        >
          {text}
        </span>
        {props.cloud === true && props.value !== null ? (
          <RevisionCloud
            delta={1}
            width={width}
            height={54}
            className="absolute -top-[18px] -left-[26px] phone:hidden"
          />
        ) : null}
      </dd>
    </div>
  );
}

export function renderBadRequestPage(options: BadRequestOptions): string {
  const { clientId, address } = options;
  const details = [
    `client_id: ${clientId === null ? "—" : cut(clientId, KEPT_LIMIT)}`,
    `asked to return to: ${address === null ? "—" : cut(address, KEPT_LIMIT)}`,
  ].join("\n");
  return renderWorldPage({
    title: "Bad request · Pawl",
    page: "bad",
    framing: "A",
    issuer: options.issuer,
    build: options.build,
    hub: { top: "REQUEST", bottom: "BAD" },
    titleBlock: {
      client: clientId === null ? "—" : `${cut(clientId, 24)} (?)`,
    },
    scripts: [COPY_SCRIPT],
    details: (
      <Panel label={["DETAIL A", "FAULT"]}>
        <Rack teeth={[]} tag="FAULT · THE REQUEST IS NOT ON THE DRAWING" />
        <h1 className={HEADING}>An app sent a bad request.</h1>
        <p className={TEXT}>
          Pawl won’t send you to an address that app never registered. Nothing
          was shared.
        </p>
        <dl className="m-0 flex w-full min-w-0 flex-col gap-[12px]">
          <Fact name="client_id" value={clientId} />
          <Fact name="asked to return to" value={address} cloud />
        </dl>
        <div hidden>
          <Button kind="secondary" data-copy={details}>
            Copy details for the owner
          </Button>
        </div>
      </Panel>
    ),
  });
}

const WHO_GETS_IN = {
  listed: "the people they listed",
  owner: "the owner's key",
};

export function renderRefusedPage(options: RefusedOptions): string {
  const { client, username } = options;
  return renderWorldPage({
    title: `${client} doesn't let this key in · Pawl`,
    page: "refused",
    framing: "A",
    issuer: options.issuer,
    build: options.build,
    wheel: 45,
    pawl: RELEASE_LIFT,
    hub: { top: "ACCESS", bottom: "NO" },
    titleBlock: {
      client,
      holder: username ?? options.email,
      session: openWords(options.days),
    },
    details: (
      <Panel label={["DETAIL A", "ACCESS"]}>
        <Rack teeth={[]} tag="ACCESS · THIS APP IS NOT OPEN TO YOUR KEY" />
        <h1 className={HEADING}>{`${client} doesn't let this key in.`}</h1>
        <p className={TEXT}>
          {`Its owner lets in only ${WHO_GETS_IN[options.rule]}. Nothing new was shared with ${client}.`}
        </p>
        <dl className="m-0 flex w-full min-w-0 flex-col gap-[12px]">
          <Fact
            name="signed in as"
            value={
              username === null
                ? options.email
                : `${username} · ${options.email}`
            }
          />
          <Fact name="app" value={`${client} · ${options.host}`} />
        </dl>
        <div className="flex min-w-0 flex-wrap items-center gap-[12px] phone:flex-col phone:items-stretch">
          <form
            id="switch"
            method="post"
            action="/oauth/switch"
            className="m-0"
          >
            <input type="hidden" name="request" value={options.query} />
            <Button kind="primary" type="submit">
              Use another key
            </Button>
          </form>
          <ButtonLink kind="ghost" href={options.back}>
            {`Back to ${client}`}
          </ButtonLink>
        </div>
      </Panel>
    ),
  });
}

export function renderNotFoundPage(options: NotFoundOptions): string {
  const path = cut(options.path, PATH_LIMIT);
  return renderWorldPage({
    title: "Not on this drawing · Pawl",
    page: "lost",
    framing: "OFF",
    issuer: options.issuer,
    build: options.build,
    details: (
      <Detail at="OFF">
        <div className="absolute top-[268px] left-[729px] flex min-w-0 flex-col items-start gap-[28px] phone:static phone:gap-[20px]">
          <div data-enter="note" className="rotate-[-4deg]">
            <StickyNote
              title="NOT ON THIS DRAWING."
              body="SEE SHEET 4 OF 3."
              signature="— the drafter"
            />
          </div>
          <ButtonLink kind="primary" href="/" autoFocus>
            Back on the drawing
          </ButtonLink>
          <p className="type-data m-0 min-w-0 text-ink-body [overflow-wrap:anywhere]">
            {`${options.host}${path} — no such view`}
          </p>
        </div>
      </Detail>
    ),
  });
}

export function renderFaultPage(options: FaultOptions): string {
  return renderWorldPage({
    title: "The mechanism stuck · Pawl",
    page: "fault",
    framing: "A",
    issuer: options.issuer,
    build: options.build,
    wheel: 15,
    hub: { top: "FAULT", bottom: "500" },
    overlay: (
      <svg
        aria-hidden="true"
        viewBox="0 0 420 300"
        className="pointer-events-none fixed top-0 right-0 h-[calc(300px*var(--fit))] w-[calc(420px*var(--fit))] phone:right-[calc(100vw-var(--win-w)*1px)] phone:h-auto phone:w-[calc(var(--win-w)*0.28px)]"
      >
        <polygon points={TORN} className="fill-paper-sunk" />
        <polygon
          data-enter="tear"
          points={TORN}
          className="fill-paper-base stroke-ink-strong"
          strokeWidth={1.5}
          strokeLinejoin="round"
        />
      </svg>
    ),
    details: (
      <Panel label={["DETAIL A", "FAULT"]}>
        <Rack teeth={[]} tag="FAULT · 500" />
        <h1 className={HEADING}>The mechanism stuck.</h1>
        <p className={TEXT}>
          Something inside Pawl failed. It was nothing you did.
        </p>
        {options.reference === null ? null : (
          <Banner kind="error" word={`REFERENCE ${options.reference}`}>
            Quote it if you write to the owner.
          </Banner>
        )}
        <ButtonLink kind="primary" href={options.retry} autoFocus>
          Try again
        </ButtonLink>
      </Panel>
    ),
  });
}
