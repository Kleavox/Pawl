import type { ReactNode } from "react";

export const EFFECTIVE = { long: "10 December 2026", short: "10 DEC 2026" };

export const AGREEMENT = {
  before: (host: string): string =>
    `By making a key or signing in at ${host}, you accept these terms and the `,
  link: "privacy note",
};

export interface NotesFacts {
  root: string;
  host: string;
  contact: string;
}

const BODY =
  "m-0 min-w-0 font-sans text-[21px] leading-[1.55] text-ink-body [overflow-wrap:anywhere] max-[700px]:text-[16px]";
const LEAD =
  "m-0 min-w-0 max-w-[992px] font-sans text-[24px] leading-[1.5] text-ink-strong [overflow-wrap:anywhere] max-[700px]:text-[17px]";
const MARGIN =
  "min-w-0 pt-[6px] font-mono text-[17px] leading-none font-medium tracking-[0.04em] text-ink-muted max-[700px]:pt-[4px] max-[700px]:text-[12px]";
const GRID =
  "m-0 grid min-w-0 grid-cols-[112px_minmax(0,880px)_minmax(0,1fr)] gap-y-[14px] p-0 max-[700px]:grid-cols-[38px_minmax(0,1fr)] max-[700px]:gap-y-[10px]";
const ROW = "col-span-full m-0 grid min-w-0 grid-cols-subgrid";
const WIDE = "m-0 min-w-0 [grid-column:2/-1] max-[700px]:[grid-column:1/-1]";
const MONO =
  "font-mono text-[14px] leading-[1.3] font-medium tracking-[0.08em] max-[700px]:text-[11px]";
const CELL =
  "box-border border border-rule-strong px-[14px] py-[10px] text-left align-top max-[700px]:block max-[700px]:border-0 max-[700px]:p-0 max-[700px]:before:block max-[700px]:before:pb-[2px] max-[700px]:before:font-mono max-[700px]:before:text-[11px] max-[700px]:before:tracking-[0.08em] max-[700px]:before:text-ink-muted max-[700px]:before:content-[attr(data-label)]";
const TABLE =
  "w-full min-w-0 table-fixed border-collapse bg-paper-raised max-[700px]:block max-[700px]:bg-transparent";
const HEAD = `${MONO} box-border border border-rule-strong bg-paper-sunk px-[14px] py-[8px] text-left text-ink-strong`;
const TR =
  "max-[700px]:mb-[10px] max-[700px]:flex max-[700px]:flex-col max-[700px]:gap-[8px] max-[700px]:border max-[700px]:border-rule-strong max-[700px]:bg-paper-base max-[700px]:p-[12px]";

function Clause(props: {
  n: number;
  title: string;
  children: ReactNode;
}): ReactNode {
  return (
    <section aria-labelledby={`clause-${props.n}`} className={GRID}>
      <h2
        id={`clause-${props.n}`}
        className={`${ROW} items-baseline font-display text-[30px] leading-[1.15] font-semibold tracking-[0.01em] text-ink-strong uppercase max-[700px]:text-[20px]`}
      >
        <span data-margin="">{props.n}</span>{" "}
        <span className="min-w-0">{props.title}</span>
      </h2>
      {props.children}
    </section>
  );
}

function Sub(props: { at: string; children: ReactNode }): ReactNode {
  return (
    <p data-clause={props.at} className={ROW}>
      <span className={MARGIN}>{props.at}</span>{" "}
      <span className={BODY}>{props.children}</span>
    </p>
  );
}

function Subs(props: {
  n: number;
  from?: number;
  items: readonly ReactNode[];
}): ReactNode {
  const from = props.from ?? 1;
  return (
    <ol className={`${ROW} list-none gap-y-[14px] p-0`}>
      {props.items.map((item, at) => {
        const number = `${props.n}.${from + at}`;
        return (
          <li key={number} data-clause={number} className={ROW}>
            <span className={MARGIN}>{number}</span>{" "}
            <span className={BODY}>{item}</span>
          </li>
        );
      })}
    </ol>
  );
}

function Mail(props: { contact: string }): ReactNode {
  return (
    <a href={`mailto:${props.contact}`} className="underline">
      {props.contact}
    </a>
  );
}

interface Kept {
  id: string;
  what: ReactNode;
  why: ReactNode;
  until: ReactNode;
}

const KEY = "You delete your key (8.1).";

const KEPT: readonly Kept[] = [
  {
    id: "email",
    what: "Your email address and whether it is verified.",
    why: "Your codes, links and new-device emails go to it (3.3, 4.1, 4.2). An outside app gets it only if it asked (5.1).",
    until: KEY,
  },
  {
    id: "username",
    what: "Your username, and your role: visitor or owner.",
    why: "To show you who is signed in. An outside app gets your username only if it asked; apps run by the operator also learn your role (5.1).",
    until: KEY,
  },
  {
    id: "dates",
    what: "When the key was made and when you last signed in.",
    why: "To show you who is signed in.",
    until: KEY,
  },
  {
    id: "password",
    what: "If you set a password: a salt and a hash of the verifier your browser derived from it. The password is stretched with Argon2 in your browser. Pawl never receives it and cannot read it back.",
    why: "To sign you in with your password.",
    until: KEY,
  },
  {
    id: "passkeys",
    what: "For each passkey: its public key, a name, how many times it was used, when it was last used, and the kind of authenticator it reported.",
    why: "To sign you in with a passkey.",
    until: KEY,
  },
  {
    id: "providers",
    what: "If you use Google or GitHub: the identifier that provider gives your account, and the email it reports for it. Your name is read and not kept.",
    why: "To sign you in with Google or GitHub.",
    until: KEY,
  },
  {
    id: "sessions",
    what: "Each sign-in session: a device label, a place and its times (3.1).",
    why: "To keep you signed in, and to show you the devices that signed in, under 02 Devices (9.2).",
    until:
      "7 days without use, 30 days at most. The record: cleared 30 days after sign-out or the 30-day limit, the next time you sign in (3.1).",
  },
  {
    id: "records",
    what: "Security records: what happened, a keyed hash of your IP address, your browser's user-agent text and, for sign-ins, the place (3.2).",
    why: "Security records keep what happened.",
    until:
      "Dropped after 90 days, whenever anyone's next sign-in or error is recorded (3.2).",
  },
  {
    id: "device",
    what: "A hash of a random token in your browser (3.3).",
    why: "It tells Pawl whether a device has signed in to your key before. Once your key has been used on one device, a sign-in from a new one gets you an email.",
    until: KEY,
  },
  {
    id: "grants",
    what: "Which apps you let in (5.1).",
    why: "To list every app you let in under 03 Apps, and to send a signed message to those that asked to be told when your session ends.",
    until: "You delete your key (8.1, 9.4).",
  },
  {
    id: "cookies",
    what: "Six cookies, and four values kept by your browser (6.1).",
    why: "Every cookie is needed to sign you in or keep you signed in.",
    until: "As listed in 6.",
  },
];

function PartsList(): ReactNode {
  const columns = ["ITEM", "WHAT", "WHY", "KEPT UNTIL"] as const;
  return (
    <table data-part="parts-list" className={`${WIDE} ${TABLE}`}>
      <caption
        className={`${MONO} pb-[8px] text-left text-ink-strong max-[700px]:block`}
      >
        PARTS LIST · WHAT YOUR KEY HOLDS
      </caption>
      <colgroup>
        <col className="w-[72px]" />
        <col className="w-[38%]" />
        <col className="w-[33%]" />
        <col />
      </colgroup>
      <thead className="max-[700px]:hidden">
        <tr>
          {columns.map((name) => (
            <th key={name} scope="col" className={HEAD}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="max-[700px]:block">
        {KEPT.map((row, at) => (
          <tr key={row.id} data-kept={row.id} className={TR}>
            <td
              data-label="ITEM"
              className={`${CELL} font-mono text-[19px] text-ink-strong max-[700px]:text-[14px]`}
            >
              {String(at + 1)}
            </td>
            <td data-label="WHAT" className={`${CELL} ${BODY}`}>
              {row.what}
            </td>
            <td data-label="WHY" className={`${CELL} ${BODY}`}>
              {row.why}
            </td>
            <td
              data-label="KEPT UNTIL"
              className={`${CELL} ${BODY} text-ink-strong`}
            >
              {row.until}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const COOKIES: readonly { name: string; what: string; lasts: string }[] = [
  {
    name: "__Host-session",
    what: "Your session.",
    lasts:
      "30 days at most, and the session ends sooner after 7 days without use",
  },
  {
    name: "__Host-verified",
    what: "That you passed the human check.",
    lasts: "24 hours, or 30 minutes for sensitive steps",
  },
  {
    name: "__Host-device",
    what: "The random token that tells Pawl a device is known.",
    lasts: "1 year",
  },
  {
    name: "__Host-tags",
    what: "Up to three keys that signed in on this browser, so they skip the human check while someone elsewhere guesses.",
    lasts: "1 year",
  },
  {
    name: "__Host-register",
    what: "A key waiting for its email link.",
    lasts: "30 minutes",
  },
  {
    name: "__Secure-oauth",
    what: "Ties a Google or GitHub sign-in to this browser.",
    lasts: "10 minutes",
  },
  {
    name: "pawl.sound",
    what: "Whether you turned the sound on (local storage).",
    lasts: "until you clear it",
  },
  {
    name: "pawl.rev",
    what: "The revision letter on the title block, which steps when you turn the wheel a full turn by hand (local storage).",
    lasts: "until you clear it",
  },
  {
    name: "pawl.passkey-offer",
    what: "When Pawl may offer a passkey again (local storage).",
    lasts: "until you clear it",
  },
  {
    name: "pawl.away",
    what: "That you left for Google or GitHub (session storage).",
    lasts: "until you close the tab",
  },
];

function Cookies(): ReactNode {
  const columns = ["NAME", "WHAT", "LASTS"] as const;
  return (
    <table data-part="cookies" className={`${WIDE} ${TABLE}`}>
      <caption
        className={`${MONO} pb-[8px] text-left text-ink-strong max-[700px]:block`}
      >
        COOKIES AND BROWSER STORAGE
      </caption>
      <colgroup>
        <col className="w-[30%]" />
        <col className="w-[42%]" />
        <col />
      </colgroup>
      <thead className="max-[700px]:hidden">
        <tr>
          {columns.map((name) => (
            <th key={name} scope="col" className={HEAD}>
              {name}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className="max-[700px]:block">
        {COOKIES.map((row) => (
          <tr key={row.name} data-cookie={row.name} className={TR}>
            <td
              data-label="NAME"
              className={`${CELL} font-mono text-[18px] text-ink-strong [overflow-wrap:anywhere] max-[700px]:text-[14px]`}
            >
              {row.name}
            </td>
            <td data-label="WHAT" className={`${CELL} ${BODY}`}>
              {row.what}
            </td>
            <td data-label="LASTS" className={`${CELL} ${BODY}`}>
              {`Lasts: ${row.lasts}.`}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

interface Dimension {
  name: string;
  period: string;
  then?: string;
  source: string;
  said: string;
  from: number;
  to: number;
}

interface Scale {
  unit: string;
  max: number;
  ticks: readonly number[];
  dims: readonly Dimension[];
}

const SCALES: readonly Scale[] = [
  {
    unit: "MINUTES",
    max: 60,
    ticks: [0, 15, 30, 45, 60],
    dims: [
      {
        name: "Sign-in code handed to an app",
        period: "60 seconds",
        source: "5.1",
        said: "A sign-in code handed to an app lasts 60 seconds",
        from: 0,
        to: 1,
      },
      {
        name: "Email code",
        period: "10 minutes",
        source: "4.1",
        said: "Email codes are stored as hashes and are good for 10 minutes",
        from: 0,
        to: 10,
      },
      {
        name: "An app's tokens",
        period: "10 minutes",
        source: "5.1",
        said: "its tokens 10 minutes",
        from: 0,
        to: 10,
      },
      {
        name: "Password-reset link",
        period: "15 minutes",
        source: "4.2",
        said: "password-reset links for 15 minutes",
        from: 0,
        to: 15,
      },
      {
        name: "Three wrong code tries",
        period: "15 minutes",
        source: "4.1",
        said: "Three wrong tries in 15 minutes",
        from: 0,
        to: 15,
      },
      {
        name: "Email-verification link",
        period: "30 minutes",
        source: "4.2",
        said: "Email-verification links are good for 30 minutes",
        from: 0,
        to: 30,
      },
      {
        name: "Rate-limit counters",
        period: "within an hour",
        source: "4.4",
        said: "Rate-limit counters are keyed by a hash of your address or IP and expire within an hour",
        from: 0,
        to: 60,
      },
    ],
  },
  {
    unit: "DAYS",
    max: 120,
    ticks: [0, 30, 60, 90, 120],
    dims: [
      {
        name: "Session, without use",
        period: "7 days",
        source: "3.1",
        said: "A session ends after 7 days without use",
        from: 0,
        to: 7,
      },
      {
        name: "Session, at most",
        period: "30 days",
        source: "3.1",
        said: "never lasts past 30 days",
        from: 0,
        to: 30,
      },
      {
        name: "Session record, after sign-out or the limit",
        period: "30 days",
        then: "the next time you sign in",
        source: "3.1",
        said: "Its record is cleared 30 days after it is signed out or reaches its 30-day limit, the next time you sign in",
        from: 30,
        to: 60,
      },
      {
        name: "An outside app's refresh token",
        period: "30 days",
        source: "5.1",
        said: "an outside app's refresh token 30 days",
        from: 0,
        to: 30,
      },
      {
        name: "Security records",
        period: "90 days",
        then: "whenever anyone's next sign-in or error is recorded",
        source: "3.2",
        said: "They are dropped after 90 days, whenever anyone's next sign-in or error is recorded",
        from: 0,
        to: 90,
      },
    ],
  },
];

const ROOM = 40;
const TIGHT = 6;

function Arrow(props: { tip: number; points: "left" | "right" }): ReactNode {
  return (
    <svg
      data-arrow=""
      aria-hidden="true"
      viewBox="0 0 14 10"
      width={14}
      height={10}
      className={`absolute top-[-5px] block fill-ink-strong ${props.points === "left" ? "" : "-translate-x-full"}`}
      style={{ left: `${props.tip}%` }}
    >
      <path d={props.points === "left" ? "M0 5L14 0V10Z" : "M14 5L0 0V10Z"} />
    </svg>
  );
}

const EXTENSION =
  "absolute top-[6px] bottom-0 w-px bg-ink-muted max-[700px]:top-[4px]";
const ON_LINE =
  "absolute right-0 bottom-[12px] left-0 [--over:22px] max-[700px]:bottom-[9px] max-[700px]:[--over:16px]";
const FIGURE =
  "absolute top-0 font-mono text-[17px] leading-none font-medium tracking-[0.04em] whitespace-nowrap text-ink-strong max-[700px]:text-[12px]";
const TRACK =
  "relative h-[46px] min-w-0 max-[700px]:mx-[8px] max-[700px]:h-[36px]";

function Open(props: { from: number }): ReactNode {
  return (
    <svg
      data-open=""
      aria-hidden="true"
      viewBox="0 0 64 10"
      width={64}
      height={10}
      className="absolute top-[-5px] block overflow-visible fill-none stroke-ink-strong"
      style={{ left: `${props.from}%` }}
    >
      <path d="M0 5H54" strokeWidth={1} strokeDasharray="5 4" />
      <path d="M56 1L62 5L56 9" strokeWidth={1} />
    </svg>
  );
}

function Track(props: { dim: Dimension; max: number }): ReactNode {
  const { dim, max } = props;
  const from = (dim.from / max) * 100;
  const to = (dim.to / max) * 100;
  const tight = to - from < TIGHT;
  const inside = to - from >= ROOM;
  const open = dim.then !== undefined;
  const lines = (
    <>
      <span
        aria-hidden="true"
        className={EXTENSION}
        style={{ left: `${from}%` }}
      />
      <span
        aria-hidden="true"
        className={`${EXTENSION} -translate-x-full`}
        style={{ left: `${to}%` }}
      />
      <div className={ON_LINE}>
        <span
          data-line=""
          aria-hidden="true"
          className="absolute top-0 block h-px bg-ink-strong"
          style={
            tight
              ? {
                  left: `calc(${from}% - var(--over))`,
                  width: `calc(${to - from}% + 2 * var(--over))`,
                }
              : { left: `${from}%`, width: `${to - from}%` }
          }
        />
        <Arrow tip={from} points={tight ? "right" : "left"} />
        <Arrow tip={to} points={tight ? "left" : "right"} />
        {open ? <Open from={to} /> : null}
      </div>
    </>
  );
  if (open) {
    return (
      <div className="flex min-w-0 flex-col gap-[6px] max-[700px]:mx-[8px]">
        <span
          data-label=""
          className="block font-mono text-[17px] leading-[1.25] font-medium tracking-[0.04em] text-ink-strong max-[700px]:text-[12px]"
          style={{ paddingLeft: `${from}%` }}
        >
          {`${dim.period}, ${dim.then}`.toUpperCase()}
        </span>
        <div className="relative h-[26px] min-w-0 max-[700px]:h-[22px]">
          {lines}
        </div>
      </div>
    );
  }
  return (
    <div className={TRACK}>
      {lines}
      <span
        data-label=""
        className={`${FIGURE} ${inside ? "-translate-x-1/2" : ""}`}
        style={{
          left: inside
            ? `${(from + to) / 2}%`
            : `calc(${to}% + ${tight ? 28 : 10}px)`,
        }}
      >
        {dim.period.toUpperCase()}
      </span>
    </div>
  );
}

function Ruler(props: { scale: Scale }): ReactNode {
  const { ticks, max, unit } = props.scale;
  return (
    <div
      aria-hidden="true"
      className="relative col-start-2 h-[52px] min-w-0 border-t border-ink-strong max-[700px]:col-start-1 max-[700px]:mx-[8px] max-[700px]:h-[40px]"
    >
      {ticks.map((tick) => (
        <span
          key={tick}
          className="absolute top-0 flex -translate-x-1/2 flex-col items-center"
          style={{ left: `${(tick / max) * 100}%` }}
        >
          <span className="block h-[8px] w-px bg-ink-strong" />
          <span className="pt-[4px] font-mono text-[14px] leading-none text-ink-muted max-[700px]:text-[11px]">
            {tick}
          </span>
        </span>
      ))}
      <span className="absolute right-0 bottom-0 font-mono text-[14px] leading-none tracking-[0.08em] text-ink-muted max-[700px]:text-[11px]">
        {unit}
      </span>
    </div>
  );
}

const DIM_ROW =
  "col-span-full grid grid-cols-subgrid items-end max-[700px]:grid-cols-1 max-[700px]:gap-y-[4px]";
const DIM_NAME =
  "min-w-0 pb-[4px] font-sans text-[21px] leading-[1.3] text-ink-body max-[700px]:pb-0 max-[700px]:text-[16px]";
const SCALE_GRID =
  "grid min-w-0 grid-cols-[300px_minmax(0,1fr)_120px] gap-x-[24px] max-[700px]:grid-cols-[minmax(0,1fr)] max-[700px]:gap-x-0";

function Retention(): ReactNode {
  return (
    <figure
      data-part="retention"
      className={`${WIDE} flex flex-col gap-[28px] max-[700px]:gap-[20px]`}
    >
      <figcaption className={`${MONO} text-ink-strong`}>
        RETENTION, DIMENSIONED · SCALES IN MINUTES AND IN DAYS
      </figcaption>
      {SCALES.map((scale) => (
        <div
          key={scale.unit}
          data-scale={scale.unit.toLowerCase()}
          className={SCALE_GRID}
        >
          <ol className="col-span-full m-0 grid list-none grid-cols-subgrid gap-y-[4px] p-0 max-[700px]:gap-y-[10px]">
            {scale.dims.map((dim) => (
              <li
                key={dim.name}
                data-period={dim.period}
                data-then={dim.then}
                data-source={dim.source}
                data-said={dim.said}
                className={DIM_ROW}
              >
                <span className={DIM_NAME}>{dim.name}</span>
                <Track dim={dim} max={scale.max} />
              </li>
            ))}
          </ol>
          <Ruler scale={scale} />
        </div>
      ))}
      <div
        data-period="until you delete it"
        data-source="8.1"
        data-said="Your key and what hangs off it stay until you delete it"
        className={`${SCALE_GRID} items-end`}
      >
        <span className={DIM_NAME}>Your key and what hangs off it</span>
        <div className={TRACK}>
          <span aria-hidden="true" className={`${EXTENSION} left-0`} />
          <div className={ON_LINE}>
            <span
              data-line=""
              aria-hidden="true"
              className="absolute top-0 left-0 block h-px w-[calc(100%-64px)] bg-ink-strong"
            />
            <Arrow tip={0} points="left" />
            <svg
              aria-hidden="true"
              viewBox="0 0 64 20"
              width={64}
              height={20}
              className="absolute top-[-10px] right-0 block overflow-visible fill-none stroke-ink-strong"
            >
              <path d="M0 10H18L23 2L31 18L36 10H50" strokeWidth={1} />
              <path
                d="M64 10L50 5V15Z"
                className="fill-ink-strong stroke-none"
              />
            </svg>
          </div>
          <span data-label="" className={`${FIGURE} left-1/2 -translate-x-1/2`}>
            UNTIL YOU DELETE IT
          </span>
        </div>
      </div>
    </figure>
  );
}

export function Privacy(props: NotesFacts): ReactNode {
  const { root, host, contact } = props;
  return (
    <>
      <p className={LEAD}>
        {`Effective ${EFFECTIVE.long}. In one breath: Pawl keeps what it needs to sign you in and to show you who is signed in. That is your email, a username, a hash of a hash of your password if you set one, the public half of your passkeys, the devices that signed in, and which apps you let in. Nothing is sold and nothing is used for advertising or analytics.`}
      </p>
      <Clause n={1} title="Who runs this">
        <Sub at="1.1">
          {`Pawl at ${host} is run by the operator of ${root} ("we", "us"). We decide what is kept and why. Write to `}
          <Mail contact={contact} />
          {" with any question or request about your data."}
        </Sub>
      </Clause>
      <Clause n={2} title="What your key holds">
        <PartsList />
      </Clause>
      <Clause n={3} title="Devices and sign-in records">
        <Subs
          n={3}
          items={[
            `Each sign-in session keeps a device label such as "Chrome on Windows", a place (city and country, as the connection reports it) and its times. A session ends after 7 days without use and never lasts past 30 days. Its record is cleared 30 days after it is signed out or reaches its 30-day limit, the next time you sign in.`,
            "Security records keep what happened, a keyed hash of your IP address (never the address), your browser's user-agent text and, for sign-ins, the place. They are dropped after 90 days, whenever anyone's next sign-in or error is recorded.",
            "A hash of a random token in your browser tells Pawl whether a device has signed in to your key before. Once your key has been used on one device, a sign-in from a new one gets you an email.",
          ]}
        />
      </Clause>
      <Clause n={4} title="Codes, links and human checks">
        <Subs
          n={4}
          items={[
            "Email codes are stored as hashes and are good for 10 minutes. Three wrong tries in 15 minutes make an address rest until those 15 minutes are over.",
            "Email-verification links are good for 30 minutes and password-reset links for 15 minutes, and are stored as hashes.",
            "Opening a verification link verifies the address and signs nobody in, not even the tab that asked for it. Opened on a different device or browser from the one that made the key, it verifies the address there, drops the password and passkeys set up so far, and you sign in with an email code.",
            "Rate-limit counters are keyed by a hash of your address or IP and expire within an hour.",
            "Cloudflare Turnstile checks you are human before you make a key, set or reset a password or delete your key, and when many failed sign-ins come from one browser.",
          ]}
        />
      </Clause>
      <Clause n={5} title="Apps you sign in to">
        <Sub at="5.1">
          An outside app receives only what the consent page showed you: an ID
          made for that app alone, so two apps cannot match notes about you, and
          your username and email if it asked for them. Apps run by the operator
          are not asked, and also learn your role. A sign-in code handed to an
          app lasts 60 seconds, its tokens 10 minutes, and an outside app's
          refresh token 30 days. Apps that asked to be told get a signed message
          when your session ends. Your key lists every app you let in under 03
          Apps, where you can disconnect each one. What an app does next is
          covered by its own privacy policy.
        </Sub>
      </Clause>
      <Clause n={6} title="Cookies and browser storage">
        <Sub at="6.1">
          Every cookie is needed to sign you in or keep you signed in, and each
          is HttpOnly, Secure and SameSite Lax. There are no analytics or
          advertising cookies. The last four entries are values kept by your
          browser, not cookies.
        </Sub>
        <Cookies />
      </Clause>
      <Clause n={7} title="Who processes data for us">
        <Subs
          n={7}
          items={[
            "Cloudflare runs Pawl (Workers), stores keys, sessions and records (D1) and provides Turnstile.",
            "Resend delivers the emails we send you.",
            "Google and GitHub, only when you choose to sign in with them.",
          ]}
        />
        <Sub at="7.4">
          Cloudflare operates worldwide, so data may be processed in countries
          other than yours.
        </Sub>
      </Clause>
      <Clause n={8} title="How long it is kept">
        <Sub at="8.1">
          Your key and what hangs off it stay until you delete it. Sessions,
          codes, links, counters and records expire as written above.
        </Sub>
        <Retention />
      </Clause>
      <Clause n={9} title="Your choices">
        <Subs
          n={9}
          items={[
            "See and change your details under 01 Profile.",
            "Sign out any device under 02 Devices.",
            "Disconnect any app under 03 Apps.",
            "Delete your key under 04 Security. It removes your identities, passkeys, sessions, app grants and tokens, and the records that name you. Apps that asked to be told are sent a sign-out message.",
            <>
              Ask for a copy of your data, or anything else about it, at{" "}
              <Mail contact={contact} />. You may also complain to the data
              protection authority where you live.
            </>,
          ]}
        />
      </Clause>
      <Clause n={10} title="Security">
        <Sub at="10.1">
          Every connection is encrypted over HTTPS. Passwords never leave your
          browser, and tokens, codes and links are kept as hashes. No system is
          perfectly secure, and we will tell affected people promptly if
          something goes wrong.
        </Sub>
      </Clause>
      <Clause n={11} title="Children">
        <Sub at="11.1">
          Pawl is not meant for anyone under 13, or under the age your country
          sets for consenting to online services if that is higher.
        </Sub>
      </Clause>
      <Clause n={12} title="Changes">
        <Sub at="12.1">
          When this text changes in a way that matters, the effective date at
          its top changes with it.
        </Sub>
      </Clause>
    </>
  );
}

const HELD: readonly {
  held: "promised" | "not promised";
  head: string;
  lines: readonly [string, string][];
}[] = [
  {
    held: "promised",
    head: "PROMISED",
    lines: [
      ["Your password never reaches us.", "4"],
      ["A passkey stays on your device.", "4"],
      ["An outside app receives only what the consent page showed.", "6"],
      ["You can disconnect any app at any time.", "6"],
      ["You can delete your key at any time.", "9"],
      [
        "We may suspend or close keys used against section 5, or when the law requires it, and will tell you where we can.",
        "9",
      ],
    ],
  },
  {
    held: "not promised",
    head: "NOT PROMISED",
    lines: [
      ["Any level of uptime.", "8"],
      ["That a feature stays: we may change, pause or retire it.", "8"],
      ["Getting your password back: we cannot read it or recover it.", "4"],
      ["What an app does next: its own terms govern that.", "6"],
      ["Warranties of any kind, to the extent the law allows.", "10"],
      ["Indirect or consequential losses, to the extent the law allows.", "11"],
    ],
  },
];

function Tolerances(): ReactNode {
  return (
    <section
      data-part="tolerances"
      aria-labelledby="tolerances"
      className="grid max-w-[1110px] min-w-0 grid-cols-2 border-2 border-rule-strong bg-paper-raised max-[700px]:grid-cols-1"
    >
      <h2
        id="tolerances"
        className={`${MONO} col-span-full m-0 border-b-[1.5px] border-rule-strong bg-paper-sunk px-[16px] py-[10px] text-ink-strong`}
      >
        TOLERANCES · WHAT PAWL HOLDS TO, AND WHAT IT DOES NOT
      </h2>
      {HELD.map((column) => (
        <div
          key={column.held}
          data-held={column.held}
          className="min-w-0 border-rule-strong px-[16px] pt-[12px] pb-[16px] first-of-type:border-r-[1.5px] max-[700px]:first-of-type:border-r-0 max-[700px]:first-of-type:border-b-[1.5px]"
        >
          <h3 className={`${MONO} m-0 pb-[8px] text-ink-muted`}>
            {column.head}
          </h3>
          <ul className="m-0 flex list-none flex-col gap-[8px] p-0">
            {column.lines.map(([line, clause]) => (
              <li
                key={line}
                className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-baseline gap-x-[10px]"
              >
                <span
                  aria-hidden="true"
                  className="font-mono text-[18px] leading-none text-ink-strong max-[700px]:text-[14px]"
                >
                  {column.held === "promised" ? "±0" : "—"}
                </span>
                <span className={BODY}>{line}</span>
                <span className="font-mono text-[14px] text-ink-muted max-[700px]:text-[11px]">
                  {`(${clause})`}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

export function Terms(props: NotesFacts): ReactNode {
  const { root, host, contact } = props;
  return (
    <>
      <p className={LEAD}>
        {`Effective ${EFFECTIVE.long}. In one breath: use Pawl honestly, keep your password and passkeys to yourself, and know that you can leave whenever you like. Pawl is offered as it is.`}
      </p>
      <Tolerances />
      <Clause n={1} title="Agreement">
        <Sub at="1.1">
          {AGREEMENT.before(host)}
          <a href="/privacy" className="underline">
            {AGREEMENT.link}
          </a>
          . If you do not accept them, do not use Pawl.
        </Sub>
      </Clause>
      <Clause n={2} title="What Pawl is">
        <Sub at="2.1">
          {`Pawl is a sign-in service run by the operator of ${root}. One key signs you in to every app that works with it, each through the same standard OpenID Connect sign-in. Each app is its own service with its own terms.`}
        </Sub>
      </Clause>
      <Clause n={3} title="Your key">
        <Subs
          n={3}
          items={[
            "Give an email address you control and keep it current.",
            "A key is for one person. Do not share it.",
            "You are responsible for what happens under your key. Sign out devices you no longer use, under 02 Devices.",
            "Usernames must not impersonate anyone or mislead.",
          ]}
        />
      </Clause>
      <Clause n={4} title="Your password and passkeys">
        <Sub at="4.1">
          Your password never reaches us, so we cannot read it or recover it. If
          you forget it, you can set a new one from a link we email you. A
          passkey stays on your device. Keep both safe, and keep access to the
          email address on your key.
        </Sub>
      </Clause>
      <Clause n={5} title="Acceptable use">
        <p data-clause="5.1" className={ROW}>
          <span className={MARGIN}>5.1</span>{" "}
          <span className={`${BODY} flex flex-col gap-[8px]`}>
            <span>Do not:</span>
            <span className="m-0 flex flex-col gap-[6px] p-0">
              {[
                "try to get into keys that are not yours;",
                "guess passwords or codes, or reuse leaked credentials;",
                "get around the human check, rate limits or other protections;",
                "attack, overload, scrape or probe Pawl or the apps behind it;",
                "use Pawl to break the law or to harm others.",
              ].map((line, at) => (
                <span
                  key={line}
                  className="grid grid-cols-[36px_minmax(0,1fr)] max-[700px]:grid-cols-[26px_minmax(0,1fr)]"
                >
                  <span className="font-mono text-[0.85em] text-ink-muted">
                    {`(${"abcde"[at]})`}
                  </span>{" "}
                  <span>{line}</span>
                </span>
              ))}
            </span>
          </span>
        </p>
      </Clause>
      <Clause n={6} title="Apps you connect">
        <Sub at="6.1">
          When you allow an app, it receives only what the consent page showed.
          That app's own terms and privacy policy govern what it does next. You
          can disconnect any app at any time under 03 Apps.
        </Sub>
      </Clause>
      <Clause n={7} title="Signing in with Google or GitHub">
        <Sub at="7.1">
          If you sign in with Google or GitHub, their terms apply to your
          account with them. If either suspends it, you may need another way in
          here, such as a passkey or an email code.
        </Sub>
      </Clause>
      <Clause n={8} title="Availability and changes">
        <Sub at="8.1">
          Pawl is provided as it is and as available. We may change, pause or
          retire features, and we do not promise any level of uptime.
        </Sub>
      </Clause>
      <Clause n={9} title="Ending your key">
        <Sub at="9.1">
          You can delete your key at any time under 04 Security. We may suspend
          or close keys used against section 5, or when the law requires it, and
          will tell you where we can.
        </Sub>
      </Clause>
      <Clause n={10} title="Disclaimer">
        <Sub at="10.1">
          To the extent the law allows, Pawl comes without warranties of any
          kind, express or implied, including fitness for a particular purpose
          and uninterrupted or error-free operation.
        </Sub>
      </Clause>
      <Clause n={11} title="Limitation of liability">
        <Sub at="11.1">
          To the extent the law allows, we are not liable for indirect or
          consequential losses. Nothing here limits liability that the law does
          not allow to be limited.
        </Sub>
      </Clause>
      <Clause n={12} title="Changes to these terms">
        <Sub at="12.1">
          When these terms change in a way that matters, the effective date at
          their top changes with them. Using Pawl after that date means you
          accept the new terms.
        </Sub>
      </Clause>
      <Clause n={13} title="Contact">
        <Sub at="13.1">
          Questions about these terms: <Mail contact={contact} />.
        </Sub>
      </Clause>
    </>
  );
}
