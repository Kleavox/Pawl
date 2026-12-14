import {
  Banner,
  Button,
  CooldownDial,
  Field,
  OtpCells,
  RevisionCloud,
} from "@pawl/ui";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { ApiError } from "../api";
import { angleOf, clock, CODE_LENGTH, COOLDOWN_SECONDS, SECOND } from "../flow";
import { api } from "../helpers";
import { backspace, digit, pasteWind, redial, setAngle, slip } from "../motion";
import { sceneOf } from "../motion/scene";
import {
  OtpVerifyError,
  startConfirmation,
  startOtp,
  verifyConfirmation,
  verifyOtpCode,
} from "../otp";
import type { SessionResponse } from "../types";
import { useHumanCheck } from "../useChallenge";
import { finish, Frame, SCREEN_FORM, useFollowEnd, usePass } from "./context";
import { Eyebrow, Form, Note, Title } from "./panel";

const TEXT_ENTRY = "input, textarea, select, [contenteditable]";
const CELLS = '[data-part="cell"]';

function screenWords(message: string): string {
  return message.replace(/[.]+$/u, "");
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message.length > 0
    ? error.message
    : "Pawl could not complete that.";
}

const WORDS = ["No", "One", "Two", "Three", "Four", "Five"] as const;

function more(left: number): string {
  return `${WORDS[left] ?? left} more ${left === 1 ? "try" : "tries"}`;
}

function restOf(error: ApiError): number | null {
  const seconds = error.details?.retryAfter;
  return error.code === "code_rested" && typeof seconds === "number"
    ? seconds
    : null;
}

function secondsLeft(since: number): number {
  const spent = Math.floor((Date.now() - since) / SECOND);
  return Math.min(COOLDOWN_SECONDS, Math.max(0, COOLDOWN_SECONDS - spent));
}

export function EmailStep(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "email";
  const human = useHumanCheck(shown);
  const [email, setEmail] = useState(pass.state.email);
  const [last, setLast] = useState(pass.state.email);
  if (pass.state.email !== last) {
    setLast(pass.state.email);
    setEmail(pass.state.email);
  }

  async function send(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (pass.state.busy) return;
    const address = email.trim();
    if (address === "") {
      pass.dispatch({
        type: "say",
        say: {
          kind: "error",
          text: "Enter the email address your code should go to.",
        },
      });
      return;
    }
    pass.dispatch({ type: "say", say: null });
    pass.dispatch({ type: "busy", busy: true });
    try {
      await human.checked(() => startOtp(address));
    } catch (error) {
      const resting = error instanceof ApiError ? restOf(error) : null;
      if (resting !== null) {
        pass.dispatch({ type: "email", email: address });
        pass.dispatch({ type: "rested", seconds: resting });
        return;
      }
      pass.dispatch({ type: "busy", busy: false });
      pass.dispatch({
        type: "say",
        say: { kind: "error", text: messageOf(error) },
      });
      return;
    }
    pass.dispatch({ type: "code-sent", email: address, at: Date.now() });
  }

  return (
    <Frame name="email" labelledBy="email-title" go="Send code">
      <Title id="email-title">Where should the code go?</Title>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => void send(event)}
      >
        <Field
          label="Email"
          type="email"
          autoComplete="email"
          placeholder="name@example.com"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          hint="We send six digits. They work for ten minutes."
          data-autofocus=""
        />
      </Form>
      {human.widget}
    </Frame>
  );
}

export function CodeStep(): ReactNode {
  const pass = usePass();
  const { state } = pass;
  const shown = state.view === "code";
  const human = useHumanCheck(shown);
  const confirming = state.confirming !== null;
  const follow = useFollowEnd();
  const latest = useRef(pass);
  latest.current = pass;
  const group = useRef<HTMLDivElement>(null);
  const seen = useRef(state.digits);
  const rewind = useRef(false);
  const restarted = useRef(false);
  const before = useRef<string | null>(state.rejected);
  const [left, setLeft] = useState(COOLDOWN_SECONDS);
  const slipped = state.attemptsLeft !== null;
  const wrong = state.rejected !== null && state.digits === state.rejected;

  function scene(): ReturnType<typeof sceneOf> | null {
    const camera = group.current?.closest("[data-camera]");
    return camera ? sceneOf(camera, "code", "code") : null;
  }

  function cells(): HTMLInputElement[] {
    return [
      ...(group.current?.querySelectorAll<HTMLInputElement>(CELLS) ?? []),
    ];
  }

  function focusCell(at: number): void {
    cells()[Math.min(Math.max(at, 0), CODE_LENGTH - 1)]?.focus({
      preventScroll: true,
    });
  }

  useEffect(() => {
    if (!shown || !confirming) return;
    let live = true;
    void human
      .checked(() => startConfirmation())
      .catch((error: unknown) => {
        if (!live || follow(error)) return;
        const resting = error instanceof ApiError ? restOf(error) : null;
        pass.dispatch({
          type: "code-locked",
          text: screenWords(messageOf(error)),
          locked: resting !== null,
          rest: resting ?? undefined,
        });
      });
    return () => {
      live = false;
    };
  }, [shown, confirming]);

  useEffect(() => {
    if (!shown) return;
    const key = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (
        event.target instanceof Element &&
        event.target.closest(TEXT_ENTRY) !== null
      ) {
        return;
      }
      if (/^\d$/u.test(event.key)) {
        event.preventDefault();
        latest.current.dispatch({ type: "digit", digit: event.key });
      } else if (event.key === "Backspace") {
        event.preventDefault();
        latest.current.dispatch({ type: "erase" });
      }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [shown]);

  useEffect(() => {
    if (shown) focusCell(latest.current.state.digits.length);
  }, [shown]);

  useEffect(() => {
    const again = restarted.current;
    restarted.current = false;
    if (!shown) return;
    if (!again && group.current?.contains(document.activeElement)) return;
    focusCell(state.digits.length);
  }, [state.digits]);

  useEffect(() => {
    if (!shown) return;
    const tick = (): void => setLeft(secondsLeft(latest.current.state.codeAt));
    tick();
    const timer = setInterval(tick, SECOND);
    return () => clearInterval(timer);
  }, [shown, state.codeAt]);

  useLayoutEffect(() => {
    const was = seen.current;
    seen.current = state.digits;
    if (!shown || state.digits === was) return;
    const parts = scene();
    if (parts === null) return;
    if (rewind.current) {
      setAngle(parts.wheel, angleOf("code"));
      rewind.current = false;
    }
    const now = state.digits.length;
    const spent = was !== "" && was === before.current;
    if (now === 1 && spent) digit(parts, 0);
    else if (now === was.length + 1) digit(parts, now - 1);
    else if (now >= was.length + 2 || (now === CODE_LENGTH && spent)) {
      pasteWind(parts);
    } else if (now === was.length - 1) backspace(parts);
  }, [state.digits]);

  useLayoutEffect(() => {
    before.current = state.rejected;
  });

  useLayoutEffect(() => {
    if (!shown || !confirming) return;
    const parts = scene();
    if (parts !== null) redial(parts);
  }, [shown, confirming]);

  useLayoutEffect(() => {
    if (!shown || state.slips === 0 || !slipped) return;
    const parts = scene();
    if (parts === null) return;
    const animations = slip(parts, cells());
    rewind.current = true;
    const typed = latest.current.state.digits;
    animations[0]?.addEventListener("finish", () => {
      if (!rewind.current) return;
      setAngle(parts.wheel, angleOf("code"));
      rewind.current = false;
    });
    animations
      .find((each) => each.id === "digits")
      ?.addEventListener("finish", () => {
        if (latest.current.state.digits !== typed) return;
        latest.current.dispatch({ type: "cleared", digits: typed });
        focusCell(0);
      });
  }, [state.slips]);

  async function settleLost(): Promise<void> {
    if (!confirming) {
      try {
        const session = await api<SessionResponse>("/api/session");
        if (session.authenticated && session.user) {
          finish(pass, session.user, "other", true);
          return;
        }
      } catch {
        pass.dispatch({ type: "busy", busy: false });
      }
    }
    pass.dispatch({ type: "busy", busy: false });
    pass.dispatch({
      type: "say",
      say: {
        kind: "error",
        text: "Pawl could not tell whether your code went through. Press Check code to try it again.",
      },
    });
  }

  async function verify(event?: FormEvent): Promise<void> {
    event?.preventDefault();
    if (state.busy || state.digits.length < CODE_LENGTH) return;
    pass.dispatch({ type: "say", say: null });
    pass.dispatch({ type: "busy", busy: true });
    let verified;
    try {
      verified = await human.checked(async () => {
        if (!confirming) return verifyOtpCode(state.email, state.digits);
        await verifyConfirmation(state.digits);
        return null;
      });
    } catch (error) {
      if (!(error instanceof ApiError) || error.status === 0) {
        await settleLost();
        return;
      }
      if (confirming && follow(error)) return;
      const tries =
        error instanceof OtpVerifyError ? error.attemptsLeft : undefined;
      if (tries !== undefined) {
        pass.dispatch({
          type: "code-rejected",
          attemptsLeft: tries,
          attemptsAllowed:
            error instanceof OtpVerifyError
              ? (error.attemptsAllowed ?? tries)
              : tries,
          restSeconds:
            error instanceof OtpVerifyError ? error.restSeconds : undefined,
        });
        return;
      }
      const resting = restOf(error);
      if (resting !== null && !confirming) {
        pass.dispatch({ type: "rested", seconds: resting });
        return;
      }
      pass.dispatch({
        type: "code-locked",
        text: screenWords(error.message),
        locked: resting !== null,
        rest: resting ?? undefined,
      });
      return;
    }
    if (verified === null) pass.endConfirmation();
    else finish(pass, verified.user, "other", true);
  }

  useEffect(() => {
    if (!shown || state.busy || state.digits.length !== CODE_LENGTH) return;
    if (state.digits === state.rejected) return;
    void verify();
  }, [state.digits, state.rejected, shown]);

  async function resend(): Promise<void> {
    if (state.busy || left > 0) return;
    pass.dispatch({ type: "say", say: null });
    pass.dispatch({ type: "busy", busy: true });
    try {
      await human.checked(() =>
        confirming ? startConfirmation() : startOtp(state.email),
      );
    } catch (error) {
      const resting = error instanceof ApiError ? restOf(error) : null;
      if (resting !== null && !confirming) {
        pass.dispatch({ type: "rested", seconds: resting });
        return;
      }
      pass.dispatch({ type: "busy", busy: false });
      if (confirming && follow(error)) return;
      pass.dispatch({
        type: "say",
        say: { kind: "error", text: messageOf(error) },
      });
      return;
    }
    pass.dispatch({ type: "resent", at: Date.now() });
    setLeft(COOLDOWN_SECONDS);
    const parts = scene();
    if (parts !== null) redial(parts);
  }

  function typedInto(next: string): void {
    if (wrong && next.length === state.digits.length) {
      const changed = [...next].filter((each, at) => each !== state.digits[at]);
      if (changed.length === 1) {
        restarted.current = true;
        pass.dispatch({ type: "digit", digit: changed[0]! });
        return;
      }
    }
    pass.dispatch({ type: "digits", digits: next });
  }

  function pastedInto(next: string): void {
    pass.dispatch(
      wrong && next === state.digits
        ? { type: "retry" }
        : { type: "digits", digits: next },
    );
  }

  function again(): void {
    pass.dispatch({ type: "cleared", digits: state.digits });
    focusCell(0);
  }

  const triesLeft = state.attemptsLeft ?? 0;
  const allowed = state.attemptsAllowed ?? triesLeft;
  const minutes =
    state.restLength === null ? null : Math.ceil(state.restLength / 60);
  const resting =
    minutes === null
      ? ""
      : ` for ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const check = state.digits.length === CODE_LENGTH && !state.busy && !slipped;

  return (
    <Frame
      name="code"
      labelledBy="code-title"
      go={check ? "Check code" : undefined}
    >
      <form
        id={shown ? SCREEN_FORM : undefined}
        className="contents"
        onSubmit={(event) => void verify(event)}
      >
        {confirming ? <Eyebrow>Confirm it is you</Eyebrow> : null}
        <Title id="code-title">
          {slipped ? "That code didn’t turn." : "Key in the six digits."}
        </Title>
        <Note aside>
          {slipped ? (
            "Check the newest email from Pawl. Older codes stop working when a new one is sent."
          ) : (
            <>
              Sent to <strong>{state.email}</strong>. Paste the whole code
              anywhere on the page.
            </>
          )}
        </Note>
        <div
          ref={group}
          className="relative min-w-0 phone:max-w-[350px]"
          onKeyDown={(event) => {
            if (event.key !== "Backspace" || state.digits !== "") return;
            event.preventDefault();
            pass.dispatch({ type: "erase" });
          }}
        >
          {shown ? (
            <OtpCells
              value={state.digits}
              onChange={typedInto}
              onPaste={pastedInto}
              error={wrong}
            />
          ) : null}
          {slipped && (wrong || state.digits === "") ? (
            <RevisionCloud
              delta={allowed - triesLeft}
              width={438}
              height={100}
              className="absolute -top-[14px] -left-[26px] phone:top-1/2 phone:-left-[8px] phone:h-auto phone:w-[calc(100%+16px)] phone:-translate-y-1/2"
            />
          ) : null}
        </div>
        {slipped ? (
          <Banner
            kind="error"
            word={`SLIPPED · TRY ${allowed - triesLeft} OF ${allowed}`}
          >
            {`That code did not match. ${more(triesLeft)}, then this address rests${resting}.`}
          </Banner>
        ) : null}
      </form>
      {slipped ? (
        <Button kind="primary" onClick={again}>
          Try again
        </Button>
      ) : null}
      <div className="flex min-w-0 items-center gap-[12px]">
        <CooldownDial angle={left === 0 ? 360 : 0} />
        {left > 0 ? (
          <p
            role="timer"
            className="type-body-s m-0 min-w-0 text-ink-muted [overflow-wrap:anywhere]"
          >
            {`A new code in ${clock(left)}`}
          </p>
        ) : (
          <Button kind="ghost" onClick={() => void resend()}>
            Send a new code
          </Button>
        )}
      </div>
      {human.widget}
    </Frame>
  );
}
