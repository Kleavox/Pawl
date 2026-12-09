import { deriveAuthVerifier } from "@pawl/crypto";
import type { Identity } from "@pawl/protocol";
import { Banner, RevisionCloud } from "@pawl/ui";
import {
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";

import { ApiError, errorMessage } from "../api";
import { angleOf } from "../flow";
import { api } from "../helpers";
import { setAngle, slip } from "../motion";
import { sceneNow } from "../motion/scene";
import { useChallenge, useHumanCheck } from "../useChallenge";
import { finish, Frame, SCREEN_FORM, usePass } from "./context";
import { whileHashing } from "./hashing";
import { Field, Form, LINK, Note, Title } from "./panel";

type Refusal = { text: string; count: number };

export function PasswordStep(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "password";
  const human = useHumanCheck(shown);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [wasShown, setWasShown] = useState(shown);
  const fields = useRef<HTMLDivElement>(null);
  if (shown !== wasShown) {
    setWasShown(shown);
    setEmail(shown ? pass.state.email : "");
    setPassword("");
    setRefusal(null);
  }

  useLayoutEffect(() => {
    if (refusal === null || refusal.count === 0) return;
    const parts = sceneNow("password");
    const boxes = [
      ...(fields.current?.querySelectorAll('[data-part="field"]') ?? []),
    ];
    if (parts === null || boxes.length === 0) return;
    const [wobble] = slip(parts, boxes, { fade: false });
    wobble?.addEventListener("finish", () =>
      setAngle(parts.wheel, angleOf("password")),
    );
  }, [refusal?.count]);

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (pass.state.busy) return;
    setRefusal(null);
    pass.dispatch({ type: "say", say: null });
    pass.dispatch({ type: "busy", busy: true });
    let response: { authenticated: true; user: Identity };
    try {
      const { salt } = await human.checked(() =>
        api<{ salt: string }>("/api/login/prelogin", { email }),
      );
      response = await whileHashing(pass, "password", async () => {
        const authVerifier = await deriveAuthVerifier(password, salt);
        return human.checked(() =>
          api<{ authenticated: true; user: Identity }>("/api/login", {
            email,
            authVerifier,
          }),
        );
      });
    } catch (cause) {
      pass.dispatch({ type: "busy", busy: false });
      const slipped = cause instanceof ApiError && cause.status === 401;
      setRefusal({
        text: errorMessage(cause),
        count: slipped ? (refusal?.count ?? 0) + 1 : 0,
      });
      return;
    }
    finish(pass, response.user, "other", true);
  }

  return (
    <Frame
      name="password"
      labelledBy="password-title"
      go="Sign in"
      going="Signing in…"
    >
      <Title id="password-title">Your password.</Title>
      {pass.state.opened ? <Note>Link opened. Sign in to go on.</Note> : null}
      <div ref={fields} className="relative w-full min-w-0">
        <Form
          id={shown ? SCREEN_FORM : undefined}
          onSubmit={(event) => void submit(event)}
        >
          <Field
            label="Email"
            id="password-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            data-autofocus
          />
          <Field
            label="Password"
            id="password-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
          />
        </Form>
        {refusal !== null && refusal.count > 0 ? (
          <RevisionCloud
            delta={refusal.count}
            width={668}
            height={208}
            className="absolute -top-[16px] -left-[14px] max-w-none max-[700px]:hidden"
          />
        ) : null}
      </div>
      {refusal === null ? null : (
        <Banner kind="error" word={refusal.count > 0 ? "SLIPPED" : "FAULT"}>
          {refusal.text}
        </Banner>
      )}
      <Banner kind="info" word="HASHING ON THIS DEVICE">
        Argon2 is running in your browser. The password itself never leaves it.
      </Banner>
      {human.widget}
      <Note tone="line" aside>
        <button
          className={LINK}
          type="button"
          onClick={() => pass.dispatch({ type: "open", view: "forgot" })}
        >
          Forgot it?
        </button>
      </Note>
    </Frame>
  );
}

export function ForgotStep(): ReactNode {
  const pass = usePass();
  const shown = pass.state.view === "forgot";
  const challenge = useChallenge({ active: shown });
  const [email, setEmail] = useState("");

  async function submit(event: FormEvent): Promise<void> {
    event.preventDefault();
    if (pass.state.busy) return;
    pass.dispatch({ type: "say", say: null });
    pass.dispatch({ type: "busy", busy: true });
    try {
      await challenge.ensure();
      const response = await api<{ message: string }>("/api/password/forgot", {
        email,
      });
      pass.dispatch({ type: "done", text: response.message });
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
    }
  }

  return (
    <Frame name="forgot" labelledBy="forgot-title" go="Send link">
      <Title id="forgot-title">Reset access</Title>
      <Note aside>We email a reset link that lasts 15 minutes.</Note>
      <Form
        id={shown ? SCREEN_FORM : undefined}
        onSubmit={(event) => void submit(event)}
      >
        <Field
          label="Email"
          id="forgot-email"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          data-autofocus
        />
      </Form>
      {shown ? challenge.widget : null}
    </Frame>
  );
}
