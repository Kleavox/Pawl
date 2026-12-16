import type { Identity } from "@pawl/protocol";
import { Button, SheetLinks } from "@pawl/ui";
import { NAV_HOLD, NAV_HOLD_LEAVE, NAV_HOLD_PASSKEY } from "@pawl/ui/motion";
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  type ReactNode,
} from "react";

import { ApiError, errorMessage } from "../api";
import { rememberAway } from "../away";
import { departTo } from "../depart";
import {
  backLabel,
  sectionOf,
  type PassEvent,
  type PassState,
  type PassView,
  type Provider,
  type Via,
} from "../flow";
import { api, oauthUrl, redirectToFreshChallenge, returnTo } from "../helpers";
import { offerDue } from "../offer";
import { passkeyCancelled } from "../passkeys";
import type { OAuthProviders, SignIn } from "../types";
import { Back, Note, Say, View } from "./panel";

export const SCREEN_FORM = "screen-form";

export type Draft = { username: string; email: string };

export type Pass = {
  state: PassState;
  dispatch: (event: PassEvent) => void;
  siteName: string;
  providers: OAuthProviders;
  user: Identity | null;
  setUser: (user: Identity | null) => void;
  draft: Draft;
  setDraft: (draft: Draft) => void;
  askConfirmation: (what: string) => Promise<void>;
  endConfirmation: () => void;
  signIns: SignIn[] | undefined;
  setSignIns: (signIns: SignIn[] | undefined) => void;
  reauth: boolean;
  passkeyOnly: boolean;
  client: string | null;
  came: Provider | null;
};

export const PassContext = createContext<Pass | null>(null);

export function usePass(): Pass {
  const pass = useContext(PassContext);
  if (pass === null)
    throw new Error("A view needs the sign-in page around it.");
  return pass;
}

export function leaveToApp(via: Via = "other"): void {
  if (returnTo) {
    departTo(returnTo, via === "passkey" ? NAV_HOLD_PASSKEY : NAV_HOLD);
  }
}

export function showHandOff(pass: Pass, via: Via = "other"): void {
  pass.dispatch(
    returnTo
      ? { type: "engaged", via }
      : { type: "signed-in", needsUsername: false },
  );
}

export function handOff(pass: Pass, via: Via = "other"): void {
  showHandOff(pass, via);
  leaveToApp(via);
}

export function finish(
  pass: Pass,
  user: Identity,
  via: Via = "other",
  offer = false,
): void {
  pass.setUser(user);
  if (!user.username) {
    pass.dispatch({ type: "signed-in", needsUsername: true });
    return;
  }
  if (offer && via !== "passkey" && !pass.reauth && offerDue()) {
    pass.dispatch({ type: "offer" });
    return;
  }
  handOff(pass, via);
}

export function leaveFor(pass: Pass, provider: Provider): void {
  rememberAway(provider);
  pass.dispatch({ type: "away", provider });
  departTo(oauthUrl(provider, returnTo), NAV_HOLD_LEAVE);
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

export function done(pass: Pass, text: string): void {
  pass.dispatch({ type: "busy", busy: false });
  pass.dispatch({ type: "say", say: { kind: "success", text } });
}

export function begin(pass: Pass): void {
  pass.dispatch({ type: "say", say: null });
  pass.dispatch({ type: "busy", busy: true });
}

export const PASS_ENDED = "Your session ended. Sign in to go on.";
const SIGN_IN_AGAIN = "Sign in again to change registered apps.";

function keyEnded(pass: Pass): boolean {
  return sectionOf(pass.state.confirming ?? pass.state.view) !== null;
}

function followedEnd(pass: Pass, cause: unknown): boolean {
  if (!(cause instanceof ApiError)) return false;
  const ended =
    cause.status === 401 &&
    (cause.code === "unauthorized" || cause.code === "login_required");
  if (!ended && cause.code !== "reauth_required") return false;
  const lead = (): void => {
    if (ended && keyEnded(pass)) {
      pass.dispatch({ type: "slipped" });
      return;
    }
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
  what = "",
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
  await pass.askConfirmation(what);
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
  if (fromAutofill) return;
  if (passkeyCancelled(cause)) {
    pass.dispatch({ type: "open", view: "passkey-off" });
    return;
  }
  pass.dispatch({ type: "open", view: "methods" });
  failed(pass, cause);
}

export function signedOut(pass: Pass): void {
  pass.setUser(null);
  pass.dispatch({ type: "signed-out" });
}

function releasedOut(pass: Pass): void {
  pass.dispatch({ type: "released" });
}

export function goneOut(pass: Pass): void {
  pass.setUser(null);
  pass.dispatch({ type: "gone" });
}

export async function signOutVia(
  pass: Pass,
  path: string,
  what: string,
): Promise<void> {
  begin(pass);
  try {
    await withConfirmation(pass, () => api(path, {}), what);
    releasedOut(pass);
  } catch (cause) {
    failed(pass, cause);
  }
}

const OFF_CARD: ReadonlySet<PassView> = new Set([
  "revisions",
  "registry-secret",
]);

function keyCard(name: PassView): boolean {
  return name === "note" || (sectionOf(name) !== null && !OFF_CARD.has(name));
}

export function Frame(props: {
  name: PassView;
  labelledBy?: string;
  label?: string;
  autofocus?: boolean;
  go?: string;
  going?: string;
  why?: string;
  ready?: boolean;
  stay?: boolean;
  tells?: boolean;
  children?: ReactNode;
}): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === props.name;
  const confirming = props.name === "code" && pass.state.confirming !== null;
  const back = props.stay
    ? null
    : confirming
      ? "Cancel"
      : backLabel(props.name);
  return (
    <View
      name={props.name}
      hidden={!shown}
      tabIndex={-1}
      aria-labelledby={props.labelledBy}
      aria-label={props.label}
      data-autofocus={props.autofocus ? "" : undefined}
    >
      {props.children}
      <Say>{said(pass, props.name)}</Say>
      {props.tells ? (
        <Note tone="line" role="status">
          {told(pass, props.name)}
        </Note>
      ) : null}
      {shown && props.go !== undefined ? (
        <Button
          kind="primary"
          type="submit"
          form={SCREEN_FORM}
          aria-busy={
            pass.state.busy && props.going !== undefined ? true : undefined
          }
          why={props.why}
          inactive={pass.state.busy || props.ready === false}
        >
          {props.going === undefined ? (
            props.go
          ) : (
            <span className="inline-grid">
              <span
                aria-hidden={pass.state.busy ? true : undefined}
                className={
                  pass.state.busy
                    ? "invisible col-start-1 row-start-1 phone:hidden"
                    : "col-start-1 row-start-1"
                }
              >
                {props.go}
              </span>
              <span
                aria-hidden={pass.state.busy ? undefined : true}
                className={
                  pass.state.busy
                    ? "col-start-1 row-start-1"
                    : "invisible col-start-1 row-start-1 phone:hidden"
                }
              >
                {props.going}
              </span>
            </span>
          )}
        </Button>
      ) : null}
      {back === null ? null : (
        <Back label={back} onClick={() => pass.dispatch({ type: "back" })} />
      )}
      {keyCard(props.name) ? <SheetLinks /> : null}
    </View>
  );
}
