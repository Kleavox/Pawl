import { createPasswordCredential } from "@pawl/crypto";
import {
  Agreement,
  Banner,
  Field,
  Rack,
  RevisionCloud,
  type ToothState,
} from "@pawl/ui";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { ApiError, errorMessage } from "../api";
import { api } from "../helpers";
import { cutTooth, emptyTooth, freeIn, takenIn } from "../motion";
import { play } from "../sound";
import { useChallenge } from "../useChallenge";
import { Frame, refusedKey, SCREEN_FORM, usePass } from "./context";
import { whileHashing } from "./hashing";
import { Form, LINK, Note, Title } from "./panel";

const NAME = /^[a-z0-9_]{3,20}$/u;
const NAME_RULE = "Letters, digits and underscores, 3 to 20.";
const NAME_QUIET_MS = 400;
const KEY_LENGTH = 12;

type Check =
  | { is: "idle" }
  | { is: "free" }
  | { is: "taken"; name: string }
  | { is: "refused"; text: string };

const IDLE: Check = { is: "idle" };

function useNameCheck(typed: string, shown: boolean): Check {
  const [check, setCheck] = useState<Check>(IDLE);
  useEffect(() => {
    setCheck(IDLE);
    const name = typed.trim().toLowerCase();
    if (!shown || !NAME.test(name)) return;
    let live = true;
    const timer = setTimeout(() => {
      api<{ available: boolean }>(
        `/api/username?name=${encodeURIComponent(name)}`,
      ).then(
        (found) => {
          if (!live) return;
          if (found.available === true) setCheck({ is: "free" });
          else if (found.available === false) {
            setCheck({ is: "taken", name });
          }
        },
        (cause: unknown) => {
          if (live && cause instanceof ApiError && cause.status === 400) {
            setCheck({ is: "refused", text: cause.message });
          }
        },
      );
    }, NAME_QUIET_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [typed, shown]);
  return check;
}

function alternative(name: string): string {
  return name.length <= 18 ? `Taken. Try ${name}_2.` : "Taken. Try another.";
}

export function RegisterStep(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "register";
  const check = useNameCheck(pass.draft.username, shown);
  const fields = useRef<HTMLDivElement>(null);
  const email = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (shown && pass.state.wrong) email.current?.focus();
  }, [shown, pass.state.wrong]);

  useLayoutEffect(() => {
    const box = fields.current;
    if (box === null) return;
    if (check.is === "free") {
      const hint = box.querySelector('[data-part="hint"]');
      if (hint) freeIn(hint);
    } else if (check.is === "taken") {
      const cloud = box.querySelector('[data-part="cloud"]');
      if (cloud) takenIn(cloud, box.querySelector('[data-part="delta"]'));
    }
  }, [check.is]);

  function next(event: FormEvent): void {
    event.preventDefault();
    if (pass.draft.username.trim() === "" || pass.draft.email.trim() === "") {
      pass.dispatch({
        type: "say",
        say: { kind: "error", text: "Fill in a username and an email." },
      });
      return;
    }
    pass.dispatch({ type: "open", view: "register-key" });
  }

  const failedName = check.is === "taken" || check.is === "refused";
  return (
    <Frame
      name="register"
      labelledBy="register-title"
      go="Next"
      ready={!failedName}
      why={
        check.is === "refused"
          ? check.text
          : "That username is taken. Pick another to go on."
      }
    >
      <Title id="register-title">Cut a new key.</Title>
      <div ref={fields} className="relative w-full min-w-0">
        <Form id={shown ? SCREEN_FORM : undefined} onSubmit={next}>
          <Field
            label="Username"
            name="username"
            autoComplete="username"
            maxLength={20}
            required
            state={failedName ? "error" : "default"}
            hint={check.is === "free" ? `✓ Free. ${NAME_RULE}` : NAME_RULE}
            error={
              check.is === "taken"
                ? alternative(check.name)
                : check.is === "refused"
                  ? check.text
                  : undefined
            }
            value={pass.draft.username}
            onChange={(event) =>
              pass.setDraft({ ...pass.draft, username: event.target.value })
            }
            data-autofocus=""
          />
          <Field
            ref={email}
            label="Email"
            name="email"
            type="email"
            autoComplete="email"
            required
            hint="We check it with a link before the key works."
            value={pass.draft.email}
            onChange={(event) =>
              pass.setDraft({ ...pass.draft, email: event.target.value })
            }
          />
        </Form>
        {check.is === "taken" ? (
          <RevisionCloud
            delta={1}
            width={668}
            height={128}
            className="absolute -top-[14px] -left-[14px] max-w-none max-[700px]:hidden"
          />
        ) : null}
      </div>
      <Note tone="line" aside>
        Already have a key?{" "}
        <button
          className={LINK}
          type="button"
          onClick={() => pass.dispatch({ type: "open", view: "password" })}
        >
          Sign in
        </button>
      </Note>
      <Agreement />
    </Frame>
  );
}

function teethOf(length: number): ToothState[] {
  return Array.from({ length: KEY_LENGTH }, (_, at) =>
    at < length ? "done" : "todo",
  );
}

export function RegisterKeyStep(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "register-key";
  const challenge = useChallenge({ active: shown });
  const [password, setPassword] = useState("");
  const rack = useRef<HTMLDivElement>(null);
  const before = useRef(0);
  const length = password.length;

  useLayoutEffect(() => {
    const was = before.current;
    before.current = length;
    const teeth = [
      ...(rack.current?.querySelectorAll('[data-part="tooth"]') ?? []),
    ];
    if (length > was && length <= KEY_LENGTH) {
      const one = teeth[length - 1];
      if (one) cutTooth(one);
      if (length === KEY_LENGTH) play("click");
    } else if (length < was && length < KEY_LENGTH) {
      const one = teeth[length];
      if (one) emptyTooth(one);
    }
  }, [length]);

  async function create(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (pass.state.busy) return;
    if (refusedKey(pass, password)) return;
    pass.dispatch({ type: "say", say: null });
    pass.dispatch({ type: "busy", busy: true });
    try {
      await challenge.ensure();
      await whileHashing(pass, "register-key", async () =>
        api<{ message: string }>("/api/register", {
          username: pass.draft.username,
          email: pass.draft.email,
          credential: await createPasswordCredential(password),
        }),
      );
    } catch (cause) {
      pass.dispatch({ type: "busy", busy: false });
      if (cause instanceof ApiError && cause.code === "challenge_failed") {
        challenge.retry();
        pass.dispatch({
          type: "say",
          say: {
            kind: "error",
            text: "The security check expired. Submit again.",
          },
        });
        return;
      }
      pass.dispatch({
        type: "say",
        say: { kind: "error", text: errorMessage(cause) },
      });
      return;
    }
    setPassword("");
    pass.dispatch({ type: "email", email: pass.draft.email.trim() });
    pass.dispatch({ type: "waiting", at: Date.now() });
  }

  return (
    <Frame
      name="register-key"
      labelledBy="register-key-title"
      go="Cut the key"
      going="Cutting…"
    >
      <Title id="register-key-title">Choose a password.</Title>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => void create(event)}
      >
        <Field
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          hint={
            length >= KEY_LENGTH
              ? "✓ Twelve or more."
              : "Twelve or more. Each character cuts a tooth below."
          }
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          data-autofocus=""
        />
      </Form>
      <div ref={rack} className="w-full min-w-0">
        <Rack
          teeth={teethOf(length)}
          tag={`${Math.min(length, KEY_LENGTH)} / ${KEY_LENGTH}`}
        />
      </div>
      <Banner
        kind="info"
        word={
          <button
            className={LINK}
            type="button"
            onClick={() => pass.dispatch({ type: "note", number: 1 })}
          >
            NOTE 1
          </button>
        }
      >
        Hashed here, on this device. Pawl never sees the password, so nobody can
        read it back to you.
      </Banner>
      {shown ? challenge.widget : null}
    </Frame>
  );
}

export function SentStep(): ReactNode {
  const pass = usePass();
  const message =
    pass.state.view === "sent" && pass.state.say?.kind === "success"
      ? pass.state.say.text
      : "";
  return (
    <Frame name="sent" labelledBy="sent-title">
      <Title id="sent-title">Look in your inbox</Title>
      <Note>{message}</Note>
    </Frame>
  );
}
