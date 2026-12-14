import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { PAGE_CSS } from "../page-css";
import { HubPlate } from "../parts/HubPlate";
import { Detail } from "../world/Detail";
import { FIT_SCRIPT } from "../world/fit-script";
import { engaged, WHEEL } from "../world/geometry";
import { FIRST_LETTER, revisionOf } from "../world/revision";
import type { TitleBlockProps } from "../world/TitleBlock";
import { World } from "../world/World";

type Framing = "WHOLE" | "A" | "C" | "OFF" | "SHEET";

type PageKind =
  | "consent"
  | "ask"
  | "refused"
  | "released"
  | "bad"
  | "lost"
  | "fault"
  | "sheet";

export interface WorldPageProps {
  title: string;
  page: PageKind;
  framing: Framing;
  issuer: string;
  build?: string;
  wheel?: number;
  pawl?: number;
  hub?: { top: string; bottom: string };
  titleBlock?: Partial<TitleBlockProps>;
  scripts?: readonly string[];
  refresh?: string;
  reading?: boolean;
  overlay?: ReactNode;
  details?: ReactNode;
  children?: ReactNode;
}

const INSIDE =
  "box-border flex h-full min-w-0 flex-col items-start gap-[20px] p-[48px] phone:h-auto phone:items-stretch phone:gap-[16px] phone:p-0";

const BLANK: TitleBlockProps = {
  client: "—",
  holder: "GUEST",
  session: "CLOSED",
  rev: FIRST_LETTER,
};

export function openWords(days: number | undefined): string {
  return days === undefined ? "OPEN" : `OPEN · ${days} DAYS`;
}

export function Panel(props: {
  label?: readonly [string, string];
  children: ReactNode;
}): ReactNode {
  return (
    <Detail at="A" label={props.label}>
      <div className={INSIDE}>{props.children}</div>
    </Detail>
  );
}

function WorldPage(props: WorldPageProps): ReactNode {
  return (
    <html
      lang="en"
      data-framing={props.framing}
      data-page={props.page}
      data-run={engaged(props.pawl ?? 0) ? undefined : ""}
    >
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="robots" content="noindex" />
        <meta name="theme-color" content="#efebe2" />
        <link
          rel="icon"
          type="image/png"
          sizes="192x192"
          href="/icon-192.png"
        />
        <link
          rel="icon"
          type="image/png"
          sizes="512x512"
          href="/icon-512.png"
        />
        <link rel="icon" type="image/svg+xml" sizes="any" href="/favicon.svg" />
        {props.refresh === undefined ? null : (
          <meta httpEquiv="refresh" content={props.refresh} />
        )}
        <title>{props.title}</title>
        <script dangerouslySetInnerHTML={{ __html: FIT_SCRIPT }} />
        <style dangerouslySetInnerHTML={{ __html: PAGE_CSS }} />
      </head>
      <body>
        <div
          data-camera=""
          className={
            props.reading === true
              ? "relative overflow-x-clip bg-paper-sunk phone:fixed phone:inset-0 phone:overflow-clip"
              : "fixed inset-0 overflow-clip bg-paper-sunk"
          }
        >
          <World
            issuer={props.issuer}
            wheelAngle={props.wheel}
            pawlLift={props.pawl}
            titleBlock={{
              ...BLANK,
              rev: revisionOf(FIRST_LETTER, props.build),
              ...props.titleBlock,
            }}
            details={props.details}
          >
            {props.hub === undefined ? null : (
              <div
                className="absolute -translate-x-1/2 -translate-y-1/2"
                style={{ left: WHEEL.cx, top: WHEEL.cy }}
              >
                <HubPlate top={props.hub.top} bottom={props.hub.bottom} />
              </div>
            )}
            {props.children}
          </World>
          {props.overlay}
        </div>
        {(props.scripts ?? []).map((script) => (
          <script key={script} dangerouslySetInnerHTML={{ __html: script }} />
        ))}
      </body>
    </html>
  );
}

export function renderWorldPage(props: WorldPageProps): string {
  return `<!doctype html>${renderToStaticMarkup(<WorldPage {...props} />)}`;
}
