import type { Framing } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";

import type { Mode } from "./types";

export const VIEWS = [
  "loading",
  "methods",
  "email",
  "code",
  "passkey",
  "passkey-off",
  "locked",
  "engaged",
  "away",
  "offer",
  "password",
  "register",
  "register-key",
  "waiting",
  "sent",
  "forgot",
  "welcome",
  "welcome-key",
  "verify",
  "reset",
  "link",
  "challenge",
  "profile",
  "profile-name",
  "profile-key",
  "devices",
  "apps",
  "security",
  "delete",
  "revisions",
  "note",
  "catch",
  "slipped",
  "released",
  "gone",
  "registry",
  "registry-name",
  "registry-trust",
  "registry-return",
  "registry-more",
  "registry-access",
  "registry-who",
  "registry-secret",
  "registry-remove",
] as const;

export type PassView = (typeof VIEWS)[number];

export type Method = "passkey" | "google" | "github" | "email" | "password";

export type Via = "passkey" | "other";

export type Provider = "google" | "github";

type Say = { kind: "error" | "success" | "info"; text: string } | null;

export type PassState = {
  view: PassView;
  email: string;
  digits: string;
  attemptsLeft: number | null;
  attemptsAllowed: number | null;
  restLength: number | null;
  rest: number | null;
  page: number;
  busy: boolean;
  say: Say;
  resume: PassView | null;
  confirming: PassView | null;
  catching: string;
  locked: boolean;
  slips: number;
  rejected: string | null;
  codeAt: number;
  via: Via | null;
  winding: number;
  held: boolean;
  away: Provider | null;
  opened: boolean;
  wrong: boolean;
  note: 1 | 2;
  noted: PassView | null;
};

export type Route =
  "/" | "/verify" | "/reset" | "/challenge" | "/link-oauth" | "/welcome";

export type PassEvent =
  | {
      type: "arrived";
      route: Route;
      signedIn: boolean;
      needsUsername: boolean;
      mode?: "register" | "forgot";
      want?: PassView;
    }
  | { type: "open"; view: PassView }
  | { type: "note"; number: 1 | 2 }
  | { type: "email"; email: string }
  | { type: "code-sent"; email: string; at: number }
  | { type: "resent"; at: number }
  | { type: "catch"; what: string }
  | { type: "confirm"; email: string; at: number }
  | { type: "cleared"; digits: string }
  | { type: "engaged"; via: Via }
  | { type: "wind"; count: number }
  | { type: "held"; held: boolean }
  | { type: "away"; provider: Provider }
  | { type: "offer" }
  | { type: "waiting"; at: number }
  | { type: "wrong-address" }
  | { type: "link-opened" }
  | { type: "digit"; digit: string }
  | { type: "digits"; digits: string }
  | { type: "erase" }
  | {
      type: "code-rejected";
      attemptsLeft: number;
      attemptsAllowed: number;
      restSeconds?: number;
    }
  | { type: "rested"; seconds: number }
  | { type: "retry" }
  | { type: "code-locked"; text: string; locked?: boolean; rest?: number }
  | { type: "signed-in"; needsUsername: boolean }
  | { type: "done"; text: string }
  | { type: "page"; step: 1 | -1; total: number }
  | { type: "busy"; busy: boolean }
  | { type: "say"; say: Say }
  | { type: "back" }
  | { type: "signed-out" }
  | { type: "released" }
  | { type: "gone" }
  | { type: "slipped" }
  | { type: "expired"; text: string };

export const CODE_LENGTH = 6;
export const SECOND = 1000;
export const REST_SECONDS = 15 * 60;
export const COOLDOWN_SECONDS = BAR.push.dial[1] / SECOND;
export const PASSKEY_WAIT_MS = 60_000;

export const BACK: Readonly<Partial<Record<PassView, PassView>>> = {
  email: "methods",
  code: "email",
  passkey: "methods",
  "passkey-off": "methods",
  locked: "methods",
  away: "methods",
  password: "methods",
  register: "methods",
  "register-key": "register",
  waiting: "register",
  forgot: "password",
  sent: "methods",
  "welcome-key": "welcome",
  "profile-name": "profile",
  "profile-key": "profile",
  delete: "security",
  revisions: "security",
  note: "apps",
  "registry-name": "registry",
  "registry-trust": "registry-name",
  "registry-return": "registry-trust",
  "registry-more": "registry-return",
  "registry-access": "registry-more",
  "registry-who": "registry-access",
  "registry-secret": "registry",
  "registry-remove": "registry",
};

const SECTION_NAMES = [
  ["profile", "Profile"],
  ["devices", "Devices"],
  ["apps", "Apps"],
  ["security", "Security"],
  ["registry", "Registry"],
] as const;

const BACK_TO: Readonly<Partial<Record<PassView, string>>> = {
  methods: "Ways in",
  email: "Email",
  password: "Password",
  register: "Name and email",
  welcome: "Username",
  ...Object.fromEntries(SECTION_NAMES),
  "registry-name": "Name",
  "registry-trust": "Trust",
  "registry-return": "Return",
  "registry-more": "More",
  "registry-access": "Access",
};

export function backLabel(view: PassView): string | null {
  if (view === "passkey") return "Other ways in";
  const to = BACK[view];
  return to === undefined ? null : (BACK_TO[to] ?? null);
}

const SECTION: Readonly<Partial<Record<PassView, number>>> = {
  profile: 1,
  "profile-name": 1,
  "profile-key": 1,
  devices: 2,
  apps: 3,
  security: 4,
  delete: 4,
  revisions: 4,
  note: 3,
  registry: 5,
  "registry-name": 5,
  "registry-trust": 5,
  "registry-return": 5,
  "registry-more": 5,
  "registry-access": 5,
  "registry-who": 5,
  "registry-secret": 5,
  "registry-remove": 5,
};

export function sectionOf(view: PassView): number | null {
  return SECTION[view] ?? null;
}

export function sectionName(view: PassView): string | null {
  const at = sectionOf(view);
  return at === null ? null : (SECTION_NAMES[at - 1]?.[1] ?? null);
}

export const TABS: readonly { view: PassView; label: string }[] =
  SECTION_NAMES.map(([view, name], at) => ({
    view,
    label: `0${at + 1} ${name.toUpperCase()}`,
  }));

export function framingOf(view: PassView): Framing {
  if (view === "revisions") return "TABLE";
  if (view === "note") return "N";
  if (sectionOf(view) !== null) return "B";
  if (view === "engaged" || view === "released" || view === "gone") {
    return "WHOLE";
  }
  if (view === "catch") return "LOCK";
  if (view === "offer" || view === "slipped") return "B";
  return view === "code" || view === "locked" ? "A2" : "A";
}

const CARD: Readonly<Partial<Record<PassView, readonly [string, string]>>> = {
  code: ["DETAIL A", "SCALE 4 : 1"],
  locked: ["DETAIL A", "SCALE 4 : 1"],
  engaged: ["OPEN", "HAND-OFF"],
  released: ["CLOSED", "SIGNED OUT"],
  gone: ["CLOSED", "SIGNED OUT"],
};

export function cardLabel(
  view: PassView,
): readonly [string, string] | undefined {
  return CARD[view];
}

const RACK: Readonly<Partial<Record<PassView, readonly [number, number]>>> = {
  methods: [1, 3],
  email: [2, 3],
  code: [3, 3],
  passkey: [1, 3],
  "passkey-off": [1, 3],
  password: [2, 2],
  register: [1, 2],
  "register-key": [2, 2],
  welcome: [1, 2],
  "welcome-key": [2, 2],
};

export function rackOf(view: PassView): { at: number; of: number } | null {
  const rack = RACK[view];
  return rack === undefined ? null : { at: rack[0], of: rack[1] };
}

const TURNS: Readonly<Partial<Record<PassView, number>>> = {
  email: 1,
  code: 2,
  locked: 2,
  engaged: 3,
  password: 1,
  forgot: 2,
  register: 1,
  "register-key": 2,
  waiting: 2,
  offer: 1,
  sent: 3,
  welcome: 1,
  "welcome-key": 2,
};

export const TOOTH_ANGLE = 15;

const APP_STEPS: readonly PassView[] = [
  "registry-name",
  "registry-trust",
  "registry-return",
  "registry-more",
  "registry-access",
  "registry-who",
  "registry-secret",
];

export function angleOf(view: PassView): number {
  return (
    TOOTH_ANGLE *
    ((sectionOf(view) ?? TURNS[view] ?? 0) + APP_STEPS.indexOf(view) + 1)
  );
}

export function openIn(view: PassView): boolean {
  return sectionOf(view) !== null || view === "engaged" || view === "offer";
}

export function poseOf(state: PassState): PassView {
  if (state.view === "catch") return state.confirming ?? "profile";
  if (state.view === "slipped") return state.resume ?? "profile";
  if (state.view === "note") return state.noted ?? "apps";
  return state.view;
}

const two = (n: number): string => String(n).padStart(2, "0");

export function hubOf(
  view: PassView,
  flags: { slipped?: boolean; winding?: number; held?: boolean } = {},
): { top: string; bottom: string } {
  if (flags.held === true || view === "challenge") {
    return { top: "HOLD", bottom: "CHECK" };
  }
  if ((flags.winding ?? 0) > 0) {
    return { top: "HASHING", bottom: `×${flags.winding}` };
  }
  if (view === "delete") return { top: "SECTION", bottom: "DEL?" };
  if (view === "catch") return { top: "SECTION", bottom: "LOCK" };
  if (view === "slipped") return { top: "SECTION", bottom: "SLIP" };
  if (view === "released") return { top: "STATE", bottom: "CLOSED" };
  if (view === "gone") return { top: "STATE", bottom: "GONE" };
  if (view === "away") return { top: "TOOTH", bottom: "AWAY" };
  if (view === "offer") return { top: "SECTION", bottom: "+KEY" };
  if (view === "waiting") return { top: "WAITING", bottom: "LINK" };
  if (view === "register" || view === "register-key") {
    return { top: "NEW KEY", bottom: `${two(rackOf(view)!.at)}/02` };
  }
  if (view === "passkey") return { top: "TOOTH", bottom: "…" };
  if (view === "locked") return { top: "TOOTH", bottom: "LOCKED" };
  if (view === "engaged") return { top: "STATE", bottom: "OPEN" };
  if (view === "code" && flags.slipped === true)
    return { top: "TOOTH", bottom: "SLIP" };
  const step = APP_STEPS.indexOf(view) + 1;
  if (step > 0) {
    return {
      top: "SECTION",
      bottom: `${two(step)}/${two(APP_STEPS.length)}`,
    };
  }
  const section = sectionOf(view);
  if (section !== null) return { top: "SECTION", bottom: two(section) };
  const rack = rackOf(view);
  if (rack !== null) {
    return { top: "TOOTH", bottom: `${two(rack.at)}/${two(rack.of)}` };
  }
  return { top: "STATE", bottom: "--" };
}

export function rackTag(
  view: PassView,
  context: {
    client: string | null;
    email: string;
    via: Via | null;
    away: Provider | null;
    held: boolean;
  },
): string | null {
  if (context.held) return "HOLD ON · HUMAN CHECK";
  const rack = rackOf(view);
  const count =
    rack === null ? null : `TOOTH ${two(rack.at)} OF ${two(rack.of)}`;
  switch (view) {
    case "methods":
      return `${count} · ${context.client === null ? "CHOOSE A WAY IN" : `FOR ${context.client.toUpperCase()}`}`;
    case "email":
      return `${count} · EMAIL A CODE`;
    case "code":
      return `${count} · KEY IN THE CODE`;
    case "locked":
      return `LOCKED OUT · ${context.email}`;
    case "passkey":
      return "PASSKEY · ASKING YOUR DEVICE";
    case "passkey-off":
      return "PASSKEY · NOTHING HAPPENED";
    case "engaged":
      return context.via === "passkey" ? "PASSKEY · OPEN" : "OPEN";
    case "password":
      return `${count} · PASSWORD`;
    case "register":
      return "NEW KEY · 01 OF 02 · NAME AND EMAIL";
    case "register-key":
      return "NEW KEY · 02 OF 02 · CHOOSE A PASSWORD";
    case "waiting":
      return "VERIFY EMAIL · WAITING";
    case "away":
      return `LEAVING FOR ${(context.away ?? "").toUpperCase()} · BACK IN A MOMENT`;
    case "challenge":
      return "HOLD ON · HUMAN CHECK";
    default:
      return count;
  }
}

const RESUMED: Readonly<Partial<Record<PassView, PassView>>> = {
  revisions: "security",
  note: "apps",
  "registry-name": "registry",
  "registry-trust": "registry",
  "registry-return": "registry",
  "registry-more": "registry",
  "registry-access": "registry",
  "registry-who": "registry",
};

const RESUMABLE: ReadonlySet<PassView> = new Set<PassView>([
  "profile",
  "profile-name",
  "profile-key",
  "devices",
  "apps",
  "security",
  "delete",
  "registry",
  "registry-remove",
]);

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

function resumeOf(view: PassView): PassView | null {
  const there = RESUMED[view] ?? view;
  return RESUMABLE.has(there) ? there : null;
}

export function initialFlow(): PassState {
  return {
    view: "loading",
    email: "",
    digits: "",
    attemptsLeft: null,
    attemptsAllowed: null,
    restLength: null,
    rest: null,
    page: 0,
    busy: false,
    say: null,
    resume: null,
    confirming: null,
    catching: "",
    locked: false,
    slips: 0,
    rejected: null,
    codeAt: 0,
    via: null,
    winding: 0,
    held: false,
    away: null,
    opened: false,
    wrong: false,
    note: 2,
    noted: null,
  };
}

function opened(state: PassState, view: PassView): PassState {
  return {
    ...state,
    view,
    digits: "",
    attemptsLeft: null,
    attemptsAllowed: null,
    restLength: null,
    rest: null,
    page: 0,
    busy: false,
    say: null,
    confirming: null,
    catching: "",
    locked: false,
    slips: 0,
    rejected: null,
    via: null,
    winding: 0,
    away: null,
    opened: false,
    wrong: false,
  };
}

function landing(
  signedIn: boolean,
  needsUsername: boolean,
  want: PassView | undefined,
): PassView {
  if (!signedIn) return "methods";
  return needsUsername ? "welcome" : (want ?? "profile");
}

const ROUTED: Partial<Record<Route, PassView>> = {
  "/verify": "verify",
  "/reset": "reset",
  "/challenge": "challenge",
  "/link-oauth": "link",
};

export function reduceFlow(state: PassState, event: PassEvent): PassState {
  switch (event.type) {
    case "arrived": {
      const routed = ROUTED[event.route];
      if (routed !== undefined) return opened(state, routed);
      if (!event.signedIn && event.mode !== undefined) {
        return opened(state, event.mode);
      }
      const want =
        event.want === undefined || sectionOf(event.want) === null
          ? undefined
          : event.want;
      return {
        ...opened(state, landing(event.signedIn, event.needsUsername, want)),
        resume: event.signedIn ? null : (want ?? state.resume),
      };
    }
    case "open":
      return opened(state, event.view);
    case "note":
      return {
        ...opened(state, "note"),
        email: state.email,
        note: event.number,
        noted: state.view,
      };
    case "email":
      return { ...state, email: event.email };
    case "code-sent":
      return {
        ...opened(state, "code"),
        email: event.email,
        codeAt: event.at,
      };
    case "resent":
      return {
        ...state,
        digits: "",
        attemptsLeft: null,
        attemptsAllowed: null,
        restLength: null,
        busy: false,
        say: null,
        slips: 0,
        rejected: null,
        codeAt: event.at,
      };
    case "catch":
      if (state.view === "catch") return { ...state, catching: event.what };
      return {
        ...opened(state, "catch"),
        email: state.email,
        confirming: state.view,
        catching: event.what,
      };
    case "confirm":
      return {
        ...opened(state, "code"),
        email: event.email,
        codeAt: event.at,
        confirming: state.confirming ?? state.view,
        catching: state.catching,
      };
    case "engaged":
      return {
        ...opened(state, "engaged"),
        email: state.email,
        via: event.via,
      };
    case "wind":
      return { ...state, winding: event.count };
    case "held":
      return state.held === event.held ? state : { ...state, held: event.held };
    case "away":
      return {
        ...opened(state, "away"),
        email: state.email,
        away: event.provider,
      };
    case "offer":
      return { ...opened(state, "offer"), email: state.email };
    case "waiting":
      return {
        ...opened(state, "waiting"),
        email: state.email,
        codeAt: event.at,
      };
    case "wrong-address":
      return { ...opened(state, "register"), wrong: true };
    case "link-opened":
      return {
        ...opened(state, "password"),
        email: state.email,
        opened: true,
      };
    case "cleared":
      return state.digits === event.digits
        ? { ...state, digits: "", rejected: null }
        : state;
    case "retry":
      return { ...state, rejected: null };
    case "digit": {
      if (state.view !== "code" || state.busy) return state;
      if (!DIGITS.includes(event.digit)) return state;
      const spent = state.rejected !== null && state.digits === state.rejected;
      const typed = spent ? "" : state.digits;
      if (typed.length >= CODE_LENGTH) return state;
      return {
        ...state,
        digits: typed + event.digit,
        rejected: spent ? null : state.rejected,
        say: null,
      };
    }
    case "digits": {
      if (state.view !== "code" || state.busy) return state;
      const digits = event.digits.replace(/\D/gu, "").slice(0, CODE_LENGTH);
      return digits === state.digits ? state : { ...state, digits, say: null };
    }
    case "erase": {
      if (state.view !== "code" || state.busy) return state;
      if (state.digits === "") {
        return {
          ...opened(state, state.confirming ?? "email"),
          email: state.email,
        };
      }
      return { ...state, digits: state.digits.slice(0, -1) };
    }
    case "code-rejected":
      return {
        ...state,
        slips: state.slips + 1,
        rejected: state.digits,
        attemptsLeft: event.attemptsLeft,
        attemptsAllowed: event.attemptsAllowed,
        restLength: event.restSeconds ?? null,
        busy: false,
      };
    case "rested":
      return {
        ...opened(state, "locked"),
        email: state.email,
        locked: true,
        rest: event.seconds,
      };
    case "code-locked":
      return {
        ...opened(state, state.confirming ?? "email"),
        email: state.email,
        say: { kind: "error", text: event.text },
        locked: event.locked === true,
        rest: event.rest ?? null,
      };
    case "signed-in":
      if (event.needsUsername) return opened(state, "welcome");
      return { ...opened(state, state.resume ?? "profile"), resume: null };
    case "done":
      return {
        ...opened(state, "sent"),
        say: { kind: "success", text: event.text },
      };
    case "page": {
      const last = Math.max(0, event.total - 1);
      return {
        ...state,
        page: Math.min(
          last,
          Math.max(0, Math.min(state.page, last) + event.step),
        ),
      };
    }
    case "busy":
      return { ...state, busy: event.busy };
    case "say":
      return { ...state, say: event.say };
    case "back": {
      const to =
        state.view === "note"
          ? (state.noted ?? "apps")
          : (state.confirming ?? BACK[state.view]);
      if (to === undefined || state.busy) return state;
      return { ...opened(state, to), email: state.email };
    }
    case "signed-out":
      return { ...opened(state, "methods"), email: "", resume: null };
    case "released":
      return { ...opened(state, "released"), email: "", resume: null };
    case "gone":
      return { ...opened(state, "gone"), email: "", resume: null };
    case "slipped":
      return {
        ...opened(state, "slipped"),
        email: "",
        resume: resumeOf(state.confirming ?? state.view) ?? state.resume,
      };
    case "expired":
      return {
        ...opened(state, "methods"),
        email: "",
        resume: resumeOf(state.confirming ?? state.view) ?? state.resume,
        say: { kind: "error", text: event.text },
      };
  }
}

export function methodChoices(providers: {
  google: boolean;
  github: boolean;
}): { key: string; method: Method }[] {
  const methods: Method[] = [
    "passkey",
    "email",
    ...(providers.google ? (["google"] as const) : []),
    ...(providers.github ? (["github"] as const) : []),
    "password",
  ];
  return methods.map((method, index) => ({ key: String(index + 1), method }));
}

export function pageOf<T>(
  items: readonly T[],
  page: number,
  size = 3,
): { rows: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const at = Math.min(Math.max(0, page), pages - 1);
  return { rows: items.slice(at * size, at * size + size), page: at, pages };
}

const MODES: readonly Mode[] = ["login", "register", "forgot"];

export function initialMode(search: string): Mode {
  const wanted = new URLSearchParams(search).get("mode");
  return MODES.find((mode) => mode === wanted) ?? "login";
}

export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
