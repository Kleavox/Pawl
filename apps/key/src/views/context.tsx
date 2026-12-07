import type { Identity } from "@pawl/protocol";
import {
  Back,
  Bar,
  BarLink,
  Body,
  Foot,
  Note,
  Say,
  shouldAnimateClick,
  Step,
  View,
} from "@pawl/ui";
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  type ReactNode,
} from "react";

import { ApiError, errorMessage } from "../api";
import { departTo } from "../depart";
import {
  backLabel,
  SCREEN_NAME,
  stepOf,
  type PassEvent,
  type PassState,
  type PassView,
} from "../flow";
import {
  api,
  displayHandle,
  redirectToFreshChallenge,
  returnTo,
} from "../helpers";
import { passkeyCancelled } from "../passkeys";
import type { OAuthProviders } from "../types";

export const SCREEN_FORM = "screen-form";

export type Draft = { username: string; email: string };

export type Pass = {
  state: PassState;
  dispatch: (event: PassEvent) => void;
  siteName: string;
  rootOrigin: string;
  providers: OAuthProviders;
  user: Identity | null;
  setUser: (user: Identity | null) => void;
  draft: Draft;
  setDraft: (draft: Draft) => void;
  askConfirmation: () => Promise<void>;
  endConfirmation: () => void;
};

export const PassContext = createContext<Pass | null>(null);

export function usePass(): Pass {
  const pass = useContext(PassContext);
  if (pass === null)
    throw new Error("A view needs the sign-in page around it.");
  return pass;
}

export type Who = "guest" | "owner" | "visitor";

export function whoOf(user: Identity | null): Who {
  if (user === null || !user.username) return "guest";
  return user.role === "ADMIN" ? "owner" : "visitor";
}

function handleOf(user: Identity | null): string {
  return user === null
    ? ""
    : displayHandle(user.username, user.email).toUpperCase();
}

export function finish(pass: Pass, user: Identity): void {
  if (!user.username) {
    pass.setUser(user);
    pass.dispatch({ type: "signed-in", needsUsername: true });
    return;
  }
  if (returnTo) {
    departTo(returnTo);
    return;
  }
  pass.setUser(user);
  pass.dispatch({ type: "signed-in", needsUsername: false });
}

function said(pass: Pass, name: PassView): string {
  const say = pass.state.say;
  return pass.state.view === name && say?.kind === "error" ? say.text : "";
}

function told(pass: Pass, name: PassView): string {
  const say = pass.state.say;
  return pass.state.view === name && say?.kind === "success" ? say.text : "";
}

const SHORTEST_KEY = 12;

export function refusedKey(
  pass: Pass,
  password: string,
  confirm: string = password,
): boolean {
  const problem =
    password.length < SHORTEST_KEY
      ? `Use at least ${SHORTEST_KEY} characters.`
      : password !== confirm
        ? "Passwords do not match."
        : null;
  if (problem === null) return false;
  pass.dispatch({ type: "say", say: { kind: "error", text: problem } });
  return true;
}

export function begin(pass: Pass): void {
  pass.dispatch({ type: "say", say: null });
  pass.dispatch({ type: "busy", busy: true });
}

export const PASS_ENDED = "Your pass ended. Sign in to go on.";
const SIGN_IN_AGAIN = "Sign in again to change registered apps.";

function followedEnd(pass: Pass, cause: unknown): boolean {
  if (!(cause instanceof ApiError)) return false;
  const ended =
    cause.status === 401 &&
    (cause.code === "unauthorized" || cause.code === "login_required");
  if (!ended && cause.code !== "reauth_required") return false;
  const lead = (): void => {
    pass.setUser(null);
    pass.dispatch({
      type: "expired",
      text: ended ? PASS_ENDED : SIGN_IN_AGAIN,
    });
  };
  if (ended) lead();
  else void api("/api/logout", {}).then(lead, lead);
  return true;
}

export function useFollowEnd(): (cause: unknown) => boolean {
  const pass = usePass();
  const latest = useRef(pass);
  latest.current = pass;
  return useCallback((cause) => followedEnd(latest.current, cause), []);
}

export class Declined extends Error {}

export async function withConfirmation<T>(
  pass: Pass,
  action: () => Promise<T>,
): Promise<T> {
  try {
    return await action();
  } catch (cause) {
    if (
      !(cause instanceof ApiError) ||
      cause.code !== "confirmation_required"
    ) {
      throw cause;
    }
  }
  await pass.askConfirmation();
  return action();
}

export function failed(pass: Pass, cause: unknown): void {
  if (cause instanceof Declined || followedEnd(pass, cause)) return;
  pass.dispatch({ type: "busy", busy: false });
  pass.dispatch({
    type: "say",
    say: { kind: "error", text: errorMessage(cause) },
  });
}

export function passkeyFailed(
  pass: Pass,
  cause: unknown,
  fromAutofill = false,
): void {
  if (cause instanceof ApiError && cause.code === "challenge_required") {
    redirectToFreshChallenge();
    return;
  }
  if (passkeyCancelled(cause)) {
    if (fromAutofill) return;
    pass.dispatch({ type: "busy", busy: false });
    pass.dispatch({
      type: "say",
      say: { kind: "error", text: "The passkey was not used." },
    });
    return;
  }
  failed(pass, cause);
}

export function signedOut(pass: Pass): void {
  pass.setUser(null);
  pass.dispatch({ type: "signed-out" });
}

export async function signOutVia(pass: Pass, path: string): Promise<void> {
  begin(pass);
  try {
    await withConfirmation(pass, () => api(path, {}));
    signedOut(pass);
  } catch (cause) {
    failed(pass, cause);
  }
}

export function Frame(props: {
  name: PassView;
  labelledBy?: string;
  label?: string;
  autofocus?: boolean;
  foot: ReactNode;
  alone?: boolean;
  stay?: boolean;
  tells?: boolean;
  children: ReactNode;
}): ReactNode {
  const pass = usePass();
  const who = whoOf(pass.user);
  const machine = `${pass.rootOrigin}/`;
  const confirming = props.name === "code" && pass.state.confirming !== null;
  const step =
    props.alone || confirming ? null : stepOf(props.name, who === "owner");
  const back = props.stay
    ? null
    : confirming
      ? "Cancel"
      : backLabel(props.name);
  return (
    <View
      name={props.name}
      hidden={pass.state.view !== props.name}
      tabIndex={-1}
      aria-labelledby={props.labelledBy}
      aria-label={props.label}
      data-autofocus={props.autofocus ? "" : undefined}
    >
      <Bar
        where={
          who === "guest"
            ? SCREEN_NAME[props.name]
            : `HI, ${handleOf(pass.user)} · ${who.toUpperCase()}`
        }
      >
        {step === null ? null : <Step>{step}</Step>}
        <BarLink
          href={machine}
          data-to-machine
          onClick={(event) => {
            if (!shouldAnimateClick(event.nativeEvent)) return;
            event.preventDefault();
            departTo(event.currentTarget.href);
          }}
        >
          ‹ MACHINE
        </BarLink>
      </Bar>
      <Body>
        {props.children}
        <Say>{said(pass, props.name)}</Say>
        {props.tells ? (
          <Note tone="line" role="status">
            {told(pass, props.name)}
          </Note>
        ) : null}
        {back === null ? null : (
          <Back label={back} onClick={() => pass.dispatch({ type: "back" })} />
        )}
      </Body>
      <Foot hint={props.foot} />
    </View>
  );
}
