import type { Identity } from "@pawl/protocol";
import { BAR, NAV_HOLD } from "@pawl/ui/motion";
import {
  Detail,
  HubPlate,
  moving,
  Rack,
  SafetyPin,
  Tabs,
  useFollowFocus,
  WHEEL,
  World,
  type RevisionRow,
  type ToothState,
} from "@pawl/ui";
import {
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { forgetAway, peekAway } from "./away";
import { departTo } from "./depart";
import { useEggs } from "./eggs";
import { EggBar, EggMarks, EggRing } from "./eggs/Layer";
import { ExplorePanel, StopLabels } from "./explore/Explore";
import { offeredIn, useExplore } from "./explore/useExplore";
import {
  angleOf,
  BACK,
  cardLabel,
  framingOf,
  hubOf,
  initialFlow,
  initialMode,
  poseOf,
  rackOf,
  rackTag,
  reduceFlow,
  sectionOf,
  TOOTH_ANGLE,
  type PassState,
  type PassView,
  type Route,
  type Via,
} from "./flow";
import { api, returnTo } from "./helpers";
import { lower, raise, type MotionParts } from "./motion";
import { stepping } from "./motion/parts";
import { sceneNow, sceneOf } from "./motion/scene";
import { pathOf, placeOf, type Place } from "./routes";
import { PASS } from "./site";
import type { OAuthProviders, SessionResponse, SignIn } from "./types";
import { useCamera } from "./useCamera";
import { useKeyboard } from "./useKeyboard";
import { clientIdOf, useClient, useTitleBlock } from "./useTitleBlock";
import { shortDay } from "./when";
import { sectionsFor } from "./views/Account";
import {
  Declined,
  PASS_ENDED,
  PassContext,
  type Draft,
  type Pass,
} from "./views/context";
import { HoldTag } from "./views/Hold";
import { Lockout } from "./views/Locked";
import { KeyScreens, Loading, SignInScreens } from "./views/Screens";
import { describeSignIn } from "./views/Security";
import { NoteStep, RevisionsStep } from "./views/Table";

const ROUTED: readonly Route[] = [
  "/verify",
  "/reset",
  "/challenge",
  "/link-oauth",
];

const HOME: Place = { view: "methods", framing: "A", section: null };

const INSIDE =
  "box-border flex h-full min-w-0 flex-col gap-[20px] p-[48px] max-[700px]:h-auto max-[700px]:gap-[16px] max-[700px]:p-0";

const PIN = { left: 1134, top: 907 } as const;

const ENDED_VIEWS: ReadonlySet<PassView> = new Set<PassView>([
  "loading",
  "engaged",
  "slipped",
  "released",
  "gone",
]);

const TABLE_ROWS = 6;

function revisionsOf(signIns: SignIn[] | undefined): RevisionRow[] {
  return (signIns ?? []).slice(0, TABLE_ROWS).map((entry) => ({
    rev: entry.rev,
    description: describeSignIn(entry),
    date: shortDay(entry.at),
  }));
}

function teethOf(rack: { at: number; of: number }): ToothState[] {
  return Array.from({ length: rack.of }, (_, index) =>
    index < rack.at - 1 ? "done" : index === rack.at - 1 ? "current" : "todo",
  );
}

function teethFor(view: PassState["view"], via: Via | null): ToothState[] {
  if (view === "engaged") {
    return via === "passkey" ? ["done", "done", "done"] : [];
  }
  const rack = rackOf(view);
  return rack === null ? [] : teethOf(rack);
}

function stay(path: string): void {
  window.history.replaceState(
    window.history.state,
    "",
    `${path}${window.location.search}${window.location.hash}`,
  );
}

function searchOf(): string {
  return typeof window === "undefined" ? "" : window.location.search;
}

export function KeyPage(props: {
  siteName: string;
  path?: string;
  initial?: Partial<PassState>;
  user?: Identity | null;
  providers?: OAuthProviders;
}): ReactNode {
  const [place] = useState<Place>(
    () =>
      placeOf(
        props.path ??
          (typeof window === "undefined" ? "/" : window.location.pathname),
      ) ?? HOME,
  );
  const [state, dispatch] = useReducer(
    reduceFlow,
    props.initial,
    (initial: Partial<PassState> | undefined) => ({
      ...initialFlow(),
      ...initial,
    }),
  );
  const [providers, setProviders] = useState<OAuthProviders>(
    props.providers ?? { google: false, github: false },
  );
  const [user, setUser] = useState<Identity | null>(props.user ?? null);
  const [expiresAt, setExpiresAt] = useState<string | undefined>();
  const [draft, setDraft] = useState<Draft>({ username: "", email: "" });
  const [signIns, setSignIns] = useState<SignIn[]>();
  const [clientId] = useState(() => clientIdOf(searchOf(), returnTo));
  const [ownClient] = useState(() =>
    new URLSearchParams(searchOf()).has("client_id"),
  );
  const [reauth] = useState(
    () =>
      returnTo !== null &&
      new URLSearchParams(searchOf()).get("reauth") === "1",
  );
  const client = useClient(clientId);
  const camera = useRef<HTMLDivElement>(null);
  const focusBack = useRef<HTMLElement | null>(null);
  const seeded = useRef(props.initial !== undefined);
  const [came] = useState(() => peekAway());
  const returned = useRef(came !== null);
  const waiting = useRef<{
    resolve: () => void;
    reject: (cause: unknown) => void;
  } | null>(null);

  function askConfirmation(what: string): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      waiting.current?.reject(new Declined());
      waiting.current = { resolve, reject };
      dispatch({ type: "catch", what });
    });
  }

  function endConfirmation(): void {
    const held = waiting.current;
    waiting.current = null;
    if (held === null || state.confirming === null) return;
    dispatch({ type: "open", view: state.confirming });
    dispatch({ type: "busy", busy: true });
    held.resolve();
  }

  useEffect(() => {
    if (
      state.view === "code" ||
      state.view === "catch" ||
      waiting.current === null
    ) {
      return;
    }
    const held = waiting.current;
    waiting.current = null;
    held.reject(new Declined());
  }, [state.view]);

  const pass: Pass = {
    state,
    dispatch,
    siteName: props.siteName,
    providers,
    user,
    setUser,
    draft,
    setDraft,
    askConfirmation,
    endConfirmation,
    signIns,
    setSignIns,
    reauth,
    client: client?.name ?? null,
    came,
  };

  useLayoutEffect(() => {
    if (came === null) return;
    const parts = sceneNow("loading");
    if (parts !== null) raise(parts);
  }, []);

  useEffect(() => {
    forgetAway();
  }, []);

  useEffect(() => {
    if (seeded.current) return;
    const path = window.location.pathname;
    const routed = ROUTED.find((each) => each === path);
    if (routed !== undefined) {
      dispatch({
        type: "arrived",
        route: routed,
        signedIn: false,
        needsUsername: false,
      });
      return;
    }
    const mode = initialMode(window.location.search);
    void Promise.all([
      api<SessionResponse>("/api/session"),
      api<OAuthProviders>("/api/oauth/providers"),
    ])
      .then(([session, offered]) => {
        if (
          !reauth &&
          session.authenticated &&
          returnTo &&
          session.user?.username
        ) {
          if (came === null) {
            departTo(returnTo);
            return;
          }
          setUser(session.user);
          dispatch({ type: "engaged", via: "other" });
          departTo(returnTo, NAV_HOLD);
          return;
        }
        setProviders(offered);
        const signedIn =
          !reauth && session.authenticated && session.user !== undefined;
        setUser(signedIn ? (session.user ?? null) : null);
        setExpiresAt(signedIn ? session.expiresAt : undefined);
        dispatch({
          type: "arrived",
          route: "/",
          signedIn,
          needsUsername: signedIn && !session.user?.username,
          mode: mode === "login" ? undefined : mode,
          want: place.section === null ? undefined : place.view,
        });
      })
      .catch(() =>
        dispatch({
          type: "arrived",
          route: "/",
          signedIn: false,
          needsUsername: false,
        }),
      );
  }, []);

  const latest = useRef({
    user,
    view: state.view,
    confirming: state.confirming,
    busy: state.busy,
  });
  latest.current = {
    user,
    view: state.view,
    confirming: state.confirming,
    busy: state.busy,
  };
  useEffect(() => {
    const check = (): void => {
      if (document.visibilityState === "hidden" || reauth) return;
      void api<SessionResponse>("/api/session").then(
        (session) => {
          const now = session.authenticated ? (session.user ?? null) : null;
          const { user: was, view, confirming } = latest.current;
          if (view === "slipped" && now !== null) {
            setUser(now);
            dispatch({ type: "signed-in", needsUsername: !now.username });
          } else if (was !== null && now === null && !ENDED_VIEWS.has(view)) {
            if (sectionOf(confirming ?? view) !== null) {
              dispatch({ type: "slipped" });
              return;
            }
            setUser(null);
            dispatch({ type: "expired", text: PASS_ENDED });
          } else if (was === null && now !== null && view === "methods") {
            setUser(now);
            dispatch({ type: "signed-in", needsUsername: !now.username });
          }
        },
        () => undefined,
      );
    };
    const shown = (event: PageTransitionEvent): void => {
      if (!event.persisted) return;
      forgetAway();
      if (latest.current.view === "engaged" && returnTo) departTo(returnTo);
      else if (latest.current.view === "away") dispatch({ type: "back" });
      else check();
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", shown);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", shown);
    };
  }, []);

  const opened = sectionOf(state.view);
  useLayoutEffect(() => {
    if (opened !== null && opened > sectionsFor(user).length) {
      dispatch({ type: "open", view: "profile" });
    }
  }, [opened, user]);

  const loading = state.view === "loading";
  const section = loading ? place.section : opened;
  const home = loading ? place.framing : framingOf(state.view);
  const cam = useCamera(camera, {
    view: state.view,
    framing: home,
    angle: loading
      ? TOOTH_ANGLE * (place.section ?? 0)
      : angleOf(poseOf(state)),
    section,
    passkey: state.via === "passkey",
  });
  const explore = useExplore(camera, home, state.view);

  useLayoutEffect(() => {
    if (!returned.current || state.view === "loading") return;
    returned.current = false;
    if (state.view === "engaged") return;
    const parts = sceneNow(state.view);
    if (parts !== null) lower(parts);
  }, [state.view]);

  const backTo = ownClient && client?.origin ? `${client.origin}/` : null;
  const backShown = backTo !== null && client !== null && section !== null;
  const escape = useRef({ state, backTo: backShown ? backTo : null });
  escape.current = { state, backTo: backShown ? backTo : null };

  useEffect(() => {
    const press = (event: KeyboardEvent): void => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const { state: now, backTo: away } = escape.current;
      if (
        away !== null &&
        now.confirming === null &&
        BACK[now.view] === undefined
      ) {
        departTo(away);
        return;
      }
      dispatch({ type: "back" });
    };
    document.addEventListener("keydown", press);
    return () => document.removeEventListener("keydown", press);
  }, []);

  useEffect(() => {
    const popped = (): void => {
      const there = placeOf(window.location.pathname);
      const { user: who, view } = latest.current;
      const keyed = there !== null && there.section !== null;
      if (!who?.username) {
        if (!keyed) return;
        stay("/");
        if (who !== null || view === "methods") return;
        cam.hold();
        dispatch({ type: "open", view: "methods" });
        return;
      }
      const target =
        there !== null && keyed
          ? there.view
          : sectionOf(view) !== null
            ? view
            : "profile";
      if (target === view) {
        if (!keyed) stay(pathOf(view));
        return;
      }
      cam.hold();
      dispatch({ type: "open", view: target });
    };
    window.addEventListener("popstate", popped);
    return () => window.removeEventListener("popstate", popped);
  }, []);

  useEffect(() => {
    if (loading || state.confirming !== null) return;
    const here = window.location.pathname;
    const want =
      section !== null
        ? pathOf(state.view)
        : here.startsWith("/key/")
          ? "/"
          : here;
    if (want !== here) stay(want);
  }, [state.view]);

  useFollowFocus(camera, state.view, focusBack);
  useKeyboard(camera);

  useEffect(() => {
    if (state.view !== "released" || user === null) return;
    const timer = setTimeout(
      () => setUser(null),
      BAR.release.strike[0] + BAR.release.strike[1],
    );
    return () => clearTimeout(timer);
  }, [state.view, user]);

  const eggs = useEggs(
    (): MotionParts | null =>
      camera.current === null
        ? null
        : sceneOf(camera.current, latest.current.view, latest.current.view),
    {
      view: state.view,
      pose: () => home,
      busy: () => {
        const world =
          camera.current?.querySelector<HTMLElement>("[data-world]");
        return (
          latest.current.busy ||
          explore.exploring ||
          stepping() ||
          (world !== null && world !== undefined && moving(world))
        );
      },
      undo: () => {
        const { view, confirming } = latest.current;
        if (
          view !== "note" &&
          confirming === null &&
          BACK[view] === undefined
        ) {
          return false;
        }
        dispatch({ type: "back" });
        return true;
      },
    },
  );
  const base = useTitleBlock({ state, user, client, expiresAt });
  const titleBlock = { ...base, ...eggs.titleBlock };
  const tag = rackTag(state.view, {
    client: client?.name ?? null,
    email: state.email,
    via: state.via,
    away: state.away,
    held: state.held,
  });
  const stepHub = hubOf(
    loading ? place.view : state.view === "note" ? poseOf(state) : state.view,
    {
      slipped: state.view === "code" && state.slips > 0,
      winding: state.winding,
      held: state.held,
    },
  );
  const hub = eggs.hub?.view === state.view ? eggs.hub : stepHub;
  const sections = sectionsFor(user);
  const engaged = Boolean(user?.username);
  const owner = user?.role === "ADMIN";

  function selectTab(id: string): void {
    const to = sections.find((each) => each.view === id);
    if (to === undefined || section === null) return;
    const next = sectionOf(to.view);
    if (next === null) return;
    window.history.pushState(
      null,
      "",
      `${pathOf(to.view)}${window.location.search}${window.location.hash}`,
    );
    cam.turnTab(angleOf(poseOf(state)) / TOOTH_ANGLE, next);
    dispatch({ type: "open", view: to.view });
  }

  const turning = useRef<(step: 1 | -1) => void>(() => undefined);
  turning.current = (step) => {
    const at = sections.findIndex((each) => each.view === state.view);
    const to = sections[at + step];
    if (at >= 0 && to !== undefined) selectTab(to.view);
  };

  useEffect(() => {
    const press = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
      }
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      if (
        event.target instanceof Element &&
        event.target.closest(
          "input, textarea, select, [contenteditable], [role='tablist']",
        ) !== null
      ) {
        return;
      }
      turning.current(event.key === "ArrowRight" ? 1 : -1);
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, []);

  const [initialAngle] = useState(() => TOOTH_ANGLE * (place.section ?? 0));

  return (
    <PassContext.Provider value={pass}>
      <div
        ref={camera}
        data-camera=""
        data-exploring={explore.exploring ? "" : undefined}
        className="fixed inset-0 overflow-clip bg-paper-sunk"
      >
        <World
          issuer={PASS.issuer}
          wheelAngle={initialAngle}
          newTab
          titleBlock={titleBlock}
          revisions={revisionsOf(signIns)}
          details={
            <>
              <Detail at="A" label={cardLabel(state.view)}>
                <div className={INSIDE}>
                  {tag === null ? null : (
                    <Rack teeth={teethFor(state.view, state.via)} tag={tag} />
                  )}
                  {loading && place.framing !== "B" ? <Loading /> : null}
                  <SignInScreens />
                </div>
              </Detail>
              <Detail at="B">
                <div className={INSIDE}>
                  {state.view === "slipped" ? null : (
                    <Rack
                      teeth={[]}
                      tag={
                        state.view === "catch"
                          ? `SAFETY CATCH${state.catching === "" ? "" : ` · ${state.catching.toUpperCase()}`}`
                          : state.view === "offer"
                            ? "YOUR KEY · ONE MORE THING"
                            : engaged
                              ? `YOUR KEY · ${user!.username!.toUpperCase()}${owner ? " · OWNER" : ""}`
                              : "YOUR KEY"
                      }
                    />
                  )}
                  {engaged && sectionOf(state.view) !== null ? (
                    <Tabs
                      label="Your key"
                      tabs={sections.map((each) => ({
                        id: each.view,
                        label: each.label,
                      }))}
                      current={pathOf(state.view).slice("/key/".length)}
                      onSelect={selectTab}
                    />
                  ) : null}
                  {loading && place.framing === "B" ? <Loading /> : null}
                  <KeyScreens />
                  {backShown ? (
                    <a
                      href={backTo}
                      data-back-to-client=""
                      className="type-button min-w-0 text-ink-strong no-underline [overflow-wrap:anywhere] hover:underline"
                    >
                      {`‹ Back to ${client.name}`}
                    </a>
                  ) : null}
                </div>
              </Detail>
              <Detail at="N">
                <div className="box-border min-w-0 p-[8px] max-[700px]:p-0">
                  <NoteStep />
                </div>
              </Detail>
              <Detail at="TABLE" grow>
                <RevisionsStep />
              </Detail>
            </>
          }
        >
          <div
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: WHEEL.cx, top: WHEEL.cy }}
          >
            <HubPlate top={hub.top} bottom={hub.bottom} />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute [&>svg]:w-[55px]"
            style={PIN}
          >
            <SafetyPin className="opacity-0" />
          </div>
          <Lockout />
          <HoldTag />
          <EggRing {...eggs.ring} />
          <EggMarks {...eggs.marks} />
          {explore.exploring ? <StopLabels go={explore.go} /> : null}
        </World>
        <EggBar {...eggs.bar} />
        <ExplorePanel
          explore={explore}
          offered={offeredIn(state.view) && !state.busy}
          signedIn={sectionOf(state.view) !== null}
        />
      </div>
    </PassContext.Provider>
  );
}
