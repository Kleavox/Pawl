import {
  act,
  render as draw,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../api";
import { departTo } from "../depart";
import { api } from "../helpers";
import { engage, passkeyWait, pushIn, tooth } from "../motion";
import { OtpVerifyError, startOtp, verifyOtpCode } from "../otp";
import {
  autofillAvailable,
  passkeysAvailable,
  platformKeyAvailable,
  signInWithPasskey,
  stopPasskeyPrompt,
} from "../passkeys";
import { KeyPage } from "../KeyPage";
import { renderPass } from "../test-kit";

const flags = vi.hoisted(() => ({
  returnTo: "https://example.test/oauth/authorize?client_id=wiki" as
    string | null,
}));

vi.mock("@marsidev/react-turnstile", () => ({
  Turnstile: (props: { onSuccess: (token: string) => void }) => {
    useEffect(() => {
      props.onSuccess("human-token");
    }, []);
    return null;
  },
}));

vi.mock("../otp", async (actual) => ({
  ...(await actual<typeof import("../otp")>()),
  startOtp: vi.fn(),
  verifyOtpCode: vi.fn(),
}));

vi.mock("../passkeys", async (actual) => ({
  ...(await actual<typeof import("../passkeys")>()),
  autofillAvailable: vi.fn(),
  passkeysAvailable: vi.fn(),
  platformKeyAvailable: vi.fn(),
  signInWithPasskey: vi.fn(),
  stopPasskeyPrompt: vi.fn(),
}));

vi.mock("../depart", () => ({ departTo: vi.fn() }));

vi.mock("../helpers", async (actual) => ({
  ...(await actual<typeof import("../helpers")>()),
  api: vi.fn(),
  get returnTo() {
    return flags.returnTo;
  },
  redirectToFreshChallenge: vi.fn(),
}));

vi.mock("../motion", async (actual) => {
  const real = await actual<typeof import("../motion")>();
  return {
    ...real,
    engage: vi.fn(real.engage),
    passkeyWait: vi.fn(real.passkeyWait),
    pushIn: vi.fn(real.pushIn),
    tooth: vi.fn(real.tooth),
  };
});

const USER = {
  id: "u1",
  email: "a@b.test",
  username: "ana_01",
  role: "USER" as const,
};

const SIGNED_IN = {
  authenticated: true as const,
  user: USER,
  needsSetup: false,
};

const RETURN_TO = "https://example.test/oauth/authorize?client_id=wiki";

interface Fake {
  id: string;
  pose: string | undefined;
  committed: number;
  cancelled: number;
  finish: () => void;
  commitStyles: () => void;
  cancel: () => void;
  addEventListener: (type: string, listener: () => void) => void;
}

interface Run {
  el: Element;
  keys: Keyframe[];
  opts: KeyframeAnimationOptions;
  fake: Fake;
}

const runs: Run[] = [];
let original: typeof Element.prototype.animate;

function record(
  this: Element,
  keys: Keyframe[],
  opts: KeyframeAnimationOptions,
) {
  const listeners: (() => void)[] = [];
  const fake: Fake = {
    id: "",
    pose: undefined,
    committed: 0,
    cancelled: 0,
    finish: () => {
      for (const listener of listeners) listener();
    },
    commitStyles: () => {
      fake.committed += 1;
      const last = keys.at(-1);
      (this as HTMLElement).style.transform =
        fake.pose ?? String(last?.transform ?? "");
    },
    cancel: () => {
      fake.cancelled += 1;
    },
    addEventListener: (type, listener) => {
      if (type === "finish") listeners.push(listener);
    },
  };
  runs.push({ el: this, keys, opts, fake });
  return fake as unknown as Animation;
}

function ran(id: string): Run[] {
  return runs.filter((each) => each.fake.id === id);
}

function view(name: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-view-panel='${name}']`)!;
}

function wheel(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-part="wheel"]')!;
}

function cells(): HTMLInputElement[] {
  return [...document.querySelectorAll<HTMLInputElement>("[data-part='cell']")];
}

function typed(): string {
  return cells()
    .map((cell) => cell.value)
    .join("");
}

function named(name: string, message: string): Error {
  const cause = new Error(message);
  cause.name = name;
  return cause;
}

const wrong = (left: number) =>
  new OtpVerifyError(
    new ApiError("Wrong.", 401, "invalid_code", {
      attemptsLeft: left,
      attemptsAllowed: 3,
      restSeconds: 900,
    }),
    left,
  );

const rested = (seconds: number) =>
  new OtpVerifyError(
    new ApiError(
      "Too many wrong codes. Codes for this address work again in 14 minutes.",
      429,
      "code_rested",
      { retryAfter: seconds },
    ),
    undefined,
  );

function serve(): void {
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path.startsWith("/api/client")) {
      return { name: "Wiki", host: "wiki.example.org" };
    }
    if (path === "/api/session") return { authenticated: false };
    if (path === "/api/oauth/providers") {
      return { google: false, github: false };
    }
    if (path === "/api/account") return { user: USER, providers: [] };
    if (path === "/api/sessions") return { sessions: [] };
    if (path === "/api/account/grants") return { grants: [] };
    return { ok: true, providers: [] };
  });
}

beforeEach(() => {
  runs.length = 0;
  original = Element.prototype.animate;
  Element.prototype.animate = record as unknown as typeof original;
  flags.returnTo = RETURN_TO;
  vi.mocked(startOtp).mockReset().mockResolvedValue();
  vi.mocked(verifyOtpCode).mockReset();
  vi.mocked(autofillAvailable).mockReset().mockResolvedValue(false);
  vi.mocked(passkeysAvailable).mockReset().mockReturnValue(true);
  vi.mocked(platformKeyAvailable).mockReset().mockResolvedValue(false);
  vi.mocked(signInWithPasskey).mockReset();
  vi.mocked(stopPasskeyPrompt).mockReset();
  vi.mocked(departTo).mockReset();
  vi.mocked(engage).mockClear();
  vi.mocked(passkeyWait).mockClear();
  vi.mocked(pushIn).mockClear();
  vi.mocked(tooth).mockClear();
  vi.mocked(api).mockReset();
  serve();
});

afterEach(() => {
  Element.prototype.animate = original;
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

describe("X1 · the arrival", () => {
  it("puts the passkey first and full width on a device that has one, then the field and the other ways", async () => {
    vi.mocked(platformKeyAvailable).mockResolvedValue(true);
    renderPass(
      { view: "methods" },
      { providers: { google: true, github: true } },
    );
    const methods = view("methods");
    await waitFor(() =>
      expect(
        within(methods).getByRole("button", { name: "Use a passkey" }),
      ).toHaveAttribute("data-kind", "primary"),
    );
    const order = [
      ...methods.querySelectorAll<HTMLElement>("button[data-method], input"),
    ].map((each) => each.dataset.method ?? "field");
    expect(order).toEqual([
      "passkey",
      "field",
      "email",
      "google",
      "github",
      "password",
    ]);
    expect(
      within(methods).getByRole("button", { name: "Use a passkey" }),
    ).toHaveClass("w-full");
    expect(
      within(methods).getByRole("button", { name: /Use a password/ }),
    ).toHaveAttribute("data-kind", "ghost");
  });

  it("puts the passkey under the field, as another device's, when the device has none", async () => {
    renderPass({ view: "methods" });
    const methods = view("methods");
    await waitFor(() =>
      expect(
        within(methods).getByRole("button", {
          name: "Use a passkey on another device",
        }),
      ).toBeVisible(),
    );
    const order = [
      ...methods.querySelectorAll<HTMLElement>("button[data-method], input"),
    ].map((each) => each.dataset.method ?? "field");
    expect(order).toEqual(["field", "passkey", "email", "password"]);
  });

  it("asks for a passkey on the email field, in words that fit the drawing", () => {
    renderPass({ view: "methods" });
    const field = within(view("methods")).getByLabelText("Email or passkey");
    expect(field).toHaveAttribute("autocomplete", "username webauthn");
    expect(view("methods")).toHaveTextContent(
      "Your device may offer your passkey here as you type.",
    );
  });

  it("names the app that sent the person", async () => {
    renderPass({ view: "methods" });
    expect(
      await within(view("methods")).findByRole("heading", {
        name: "Sign in to Wiki.",
      }),
    ).toBeVisible();
  });

  it("fills the field from the app's login_hint", async () => {
    flags.returnTo = `${RETURN_TO}&login_hint=ana%40b.test`;
    renderPass({ view: "methods" });
    await waitFor(() =>
      expect(
        within(view("methods")).getByLabelText("Email or passkey"),
      ).toHaveValue("ana@b.test"),
    );
  });

  it("carries the address typed there to the email step, one tooth on", async () => {
    renderPass({ view: "methods" });
    await userEvent.type(
      within(view("methods")).getByLabelText("Email or passkey"),
      "ana@b.test",
    );
    await userEvent.click(
      within(view("methods")).getByRole("button", { name: /Email me a code/ }),
    );
    expect(within(view("email")).getByLabelText("Email")).toHaveValue(
      "ana@b.test",
    );
    expect(tooth).toHaveBeenCalledWith(expect.anything(), { from: 1, to: 2 });
  });
});

describe("X1 · conditional mediation", () => {
  it("starts on the field when the view is there, and is aborted on leaving it", async () => {
    vi.mocked(autofillAvailable).mockResolvedValue(true);
    vi.mocked(signInWithPasskey).mockReturnValue(new Promise(() => undefined));
    renderPass({ view: "methods" });
    await waitFor(() =>
      expect(signInWithPasskey).toHaveBeenCalledExactlyOnceWith(
        true,
        expect.any(Function),
        expect.any(Function),
      ),
    );
    expect(stopPasskeyPrompt).not.toHaveBeenCalled();
    await userEvent.click(
      within(view("methods")).getByRole("button", { name: /Email me a code/ }),
    );
    expect(stopPasskeyPrompt).toHaveBeenCalled();
  });

  it("never starts a request for a view that was left while the browser was being asked", async () => {
    let answer: (available: boolean) => void = () => undefined;
    vi.mocked(autofillAvailable).mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderPass({ view: "methods" });
    await userEvent.click(
      within(view("methods")).getByRole("button", { name: /Email me a code/ }),
    );
    await act(async () => {
      answer(true);
    });
    expect(signInWithPasskey).not.toHaveBeenCalled();
  });

  it("hands the request a guard that turns false once the view is left, so a late one cannot open a sheet over the next", async () => {
    vi.mocked(autofillAvailable).mockResolvedValue(true);
    vi.mocked(signInWithPasskey).mockReturnValue(new Promise(() => undefined));
    renderPass({ view: "methods" });
    await waitFor(() => expect(signInWithPasskey).toHaveBeenCalledOnce());
    const wanted = vi.mocked(signInWithPasskey).mock.calls[0]![1]!;
    expect(wanted()).toBe(true);
    await userEvent.click(
      within(view("methods")).getByRole("button", { name: /Use a passkey/ }),
    );
    expect(wanted()).toBe(false);
    const explicit = vi.mocked(signInWithPasskey).mock.calls[1]![1]!;
    expect(explicit()).toBe(true);
  });

  it("does not start on a view that is not the ways in", async () => {
    vi.mocked(autofillAvailable).mockResolvedValue(true);
    renderPass({ view: "email" });
    await waitFor(() => expect(autofillAvailable).not.toHaveBeenCalled());
    expect(signInWithPasskey).not.toHaveBeenCalled();
  });

  it("hands off with the passkey's three teeth when the person picks one from the field", async () => {
    vi.mocked(autofillAvailable).mockResolvedValue(true);
    vi.mocked(signInWithPasskey).mockResolvedValue(SIGNED_IN);
    renderPass({ view: "methods" });
    await waitFor(() => expect(view("engaged")).toBeVisible());
    expect(departTo).toHaveBeenCalledExactlyOnceWith(RETURN_TO, 480);
    expect(engage).toHaveBeenCalledWith(expect.anything(), { passkey: true });
  });
});

describe("X2 · X3 · the passkey's own sheet", () => {
  async function press(): Promise<void> {
    await userEvent.click(
      within(view("methods")).getByRole("button", { name: /Use a passkey/ }),
    );
  }

  it("waits for the device, taps the pawl ten times and creeps the wheel", async () => {
    vi.mocked(signInWithPasskey).mockReturnValue(new Promise(() => undefined));
    renderPass({ view: "methods" });
    await press();
    expect(view("passkey")).toBeVisible();
    expect(
      within(view("passkey")).getByRole("heading", { name: "Touch your key." }),
    ).toBeVisible();
    expect(passkeyWait).toHaveBeenCalledOnce();
    expect(ran("tap")).toHaveLength(10);
    expect(wheel().getAttribute("data-angle")).toBe("5");
    expect(document.querySelector('[data-part="hub"]')).toHaveTextContent(
      "TOOTH…",
    );
    expect(signInWithPasskey).toHaveBeenCalledWith(false, expect.any(Function));
  });

  it("gives up after sixty seconds and stops the browser's sheet", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(signInWithPasskey).mockReturnValue(new Promise(() => undefined));
    renderPass({ view: "methods" });
    await press();
    vi.mocked(stopPasskeyPrompt).mockClear();
    act(() => {
      vi.advanceTimersByTime(59_000);
    });
    expect(stopPasskeyPrompt).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(stopPasskeyPrompt).toHaveBeenCalledOnce();
  });

  it("shows X3 on a cancel: no tooth taken, no slip, no red", async () => {
    vi.mocked(signInWithPasskey).mockRejectedValue(
      named("NotAllowedError", "cancelled"),
    );
    renderPass({ view: "methods" });
    await press();
    await waitFor(() => expect(view("passkey-off")).toBeVisible());
    expect(
      within(view("passkey-off")).getByRole("heading", {
        name: "No passkey used.",
      }),
    ).toBeVisible();
    expect(view("passkey-off")).toHaveTextContent(
      "You cancelled, or your device did not answer. Nothing was sent.",
    );
    expect(wheel().getAttribute("data-angle")).toBe("0");
    expect(document.querySelector('[data-part="hub"]')).toHaveTextContent(
      "TOOTH01/03",
    );
    expect(ran("cloud")).toHaveLength(0);
    expect(ran("shake")).toHaveLength(0);
    expect(ran("banner")).toHaveLength(0);
    for (const alert of screen.queryAllByRole("alert")) {
      expect(alert).toHaveTextContent("");
    }
    expect(departTo).not.toHaveBeenCalled();
  });

  it("tries again from X3, or goes on by email", async () => {
    vi.mocked(signInWithPasskey).mockRejectedValue(
      named("NotAllowedError", "cancelled"),
    );
    renderPass({ view: "methods" });
    await press();
    await waitFor(() => expect(view("passkey-off")).toBeVisible());
    vi.mocked(signInWithPasskey).mockReturnValue(new Promise(() => undefined));
    await userEvent.click(
      within(view("passkey-off")).getByRole("button", {
        name: "Try the passkey again",
      }),
    );
    expect(view("passkey")).toBeVisible();
    await userEvent.click(
      within(view("passkey")).getByRole("button", { name: "‹ Other ways in" }),
    );
    expect(view("methods")).toBeVisible();
    expect(stopPasskeyPrompt).toHaveBeenCalled();
  });

  it("does not turn a person who walked away into a cancel", async () => {
    let reject: (cause: unknown) => void = () => undefined;
    vi.mocked(signInWithPasskey).mockReturnValue(
      new Promise((_, no) => {
        reject = no;
      }),
    );
    renderPass({ view: "methods" });
    await press();
    await userEvent.click(
      within(view("passkey")).getByRole("button", { name: "‹ Other ways in" }),
    );
    await act(async () => {
      reject(named("AbortError", "aborted"));
    });
    expect(view("methods")).toBeVisible();
    expect(view("passkey-off")).not.toBeVisible();
  });

  it("goes back to the ways in with the server's refusal, not to X3", async () => {
    vi.mocked(signInWithPasskey).mockRejectedValue(
      new ApiError(
        "That passkey could not be verified.",
        401,
        "invalid_passkey",
      ),
    );
    renderPass({ view: "methods" });
    await press();
    expect(
      await within(view("methods")).findByText(
        "That passkey could not be verified.",
      ),
    ).toBeVisible();
    expect(view("methods")).toBeVisible();
  });

  it("tells a browser without passkeys and never opens the sheet", async () => {
    vi.mocked(passkeysAvailable).mockReturnValue(false);
    renderPass({ view: "methods" });
    await press();
    expect(
      await screen.findByText("This browser cannot use passkeys."),
    ).toBeVisible();
    expect(view("methods")).toBeVisible();
    expect(signInWithPasskey).not.toHaveBeenCalled();
  });
});

describe("X4 · S12 · the hand-off", () => {
  it("sweeps three teeth for a passkey and leaves for the app at 480 ms", async () => {
    vi.mocked(signInWithPasskey).mockResolvedValue(SIGNED_IN);
    renderPass({ view: "methods" });
    await userEvent.click(
      within(view("methods")).getByRole("button", { name: /Use a passkey/ }),
    );
    await waitFor(() => expect(view("engaged")).toBeVisible());
    expect(departTo).toHaveBeenCalledExactlyOnceWith(RETURN_TO, 480);
    expect(engage).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      passkey: true,
    });
    expect(
      within(view("engaged")).getByRole("heading", { name: "Back to Wiki…" }),
    ).toBeVisible();
    expect(view("engaged")).toHaveTextContent(
      "Signed in as ana_01 with your passkey.",
    );
    expect(view("engaged")).toHaveTextContent(/SIGNED\s*PASSKEY · \d\d:\d\d/);
    expect(
      document.querySelectorAll(
        '[data-detail="A"] [data-part="tooth"][data-state="done"]',
      ),
    ).toHaveLength(3);
    expect(
      document.querySelector('[data-detail="A"] [data-part="rack-tag"]'),
    ).toHaveTextContent("PASSKEY · OPEN");
    expect(document.querySelector('[data-part="hub"]')).toHaveTextContent(
      "STATEOPEN",
    );
  });

  it("makes the last tooth for a code and leaves at 240 ms, the wheel on the tooth the digits reached", async () => {
    vi.mocked(verifyOtpCode).mockResolvedValue(SIGNED_IN);
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await waitFor(() => expect(view("engaged")).toBeVisible());
    expect(departTo).toHaveBeenCalledExactlyOnceWith(RETURN_TO, 240);
    expect(engage).toHaveBeenCalledExactlyOnceWith(expect.anything(), {
      passkey: false,
    });
    expect(wheel().getAttribute("data-angle")).toBe("45");
    expect(view("engaged")).toHaveTextContent(
      "Signed in as ana_01. Nothing else to press.",
    );
    expect(view("engaged")).toHaveTextContent(/SIGNED\s*ANA_01 · \d\d:\d\d/);
  });

  it("stays at the drawing and goes to the key when there is nowhere to go back to", async () => {
    flags.returnTo = null;
    vi.mocked(verifyOtpCode).mockResolvedValue(SIGNED_IN);
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await waitFor(() => expect(view("profile")).toBeVisible());
    expect(departTo).not.toHaveBeenCalled();
    expect(engage).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.framing).toBe("B");
  });

  it("leaves again when the page comes back from the back-forward cache", async () => {
    renderPass({ view: "engaged", via: "other" }, { user: USER });
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event("pageshow"), { persisted: true }),
      );
    });
    expect(departTo).toHaveBeenCalledExactlyOnceWith(RETURN_TO);
  });

  it("asks a new account for its username instead of leaving", async () => {
    vi.mocked(signInWithPasskey).mockResolvedValue({
      ...SIGNED_IN,
      user: { ...USER, username: null },
      needsSetup: true,
    });
    renderPass({ view: "methods" });
    await userEvent.click(
      within(view("methods")).getByRole("button", { name: /Use a passkey/ }),
    );
    expect(
      await within(view("welcome")).findByLabelText("Username"),
    ).toBeVisible();
    expect(departTo).not.toHaveBeenCalled();
    expect(engage).not.toHaveBeenCalled();
  });
});

describe("S2 · S3 · the email and the code", () => {
  it("asks where the code should go, and pushes in to the code when it is sent", async () => {
    renderPass({ view: "email" });
    const email = within(view("email"));
    expect(
      email.getByRole("heading", { name: "Where should the code go?" }),
    ).toBeVisible();
    expect(view("email")).toHaveTextContent(
      "We send six digits. They work for ten minutes.",
    );
    expect(email.getByRole("button", { name: /Send code/ })).toHaveAttribute(
      "data-kind",
      "primary",
    );
    expect(email.getByRole("button", { name: "‹ Ways in" })).toBeVisible();
    await userEvent.type(email.getByLabelText("Email"), "ana@b.test");
    await userEvent.keyboard("{Enter}");
    await waitFor(() => expect(view("code")).toBeVisible());
    expect(startOtp).toHaveBeenCalledWith("ana@b.test");
    expect(pushIn).toHaveBeenCalledOnce();
    expect(tooth).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.framing).toBe("A2");
    expect(
      within(view("code")).getByRole("heading", {
        name: "Key in the six digits.",
      }),
    ).toBeVisible();
    expect(view("code")).toHaveTextContent(
      "Sent to ana@b.test. Paste the whole code anywhere on the page.",
    );
    expect(cells()).toHaveLength(6);
    expect(
      view("code").querySelector('[data-part="needle"]'),
    ).toBeInTheDocument();
    expect(view("code")).toHaveTextContent(
      /A new code in 1:00|A new code in 0:59/,
    );
  });

  it("starts the rack and the hub on the code's tooth", async () => {
    renderPass({ view: "email", email: "ana@b.test" });
    await userEvent.click(
      within(view("email")).getByRole("button", { name: /Send code/ }),
    );
    await waitFor(() => expect(view("code")).toBeVisible());
    expect(
      document.querySelector('[data-detail="A"] [data-part="rack-tag"]'),
    ).toHaveTextContent("TOOTH 03 OF 03 · KEY IN THE CODE");
    expect(document.querySelector('[data-part="hub"]')).toHaveTextContent(
      "TOOTH03/03",
    );
  });

  it("lands a digit typed during the push-in in cell 1, and the focus mark never takes it back", async () => {
    renderPass({ view: "email", email: "ana@b.test" });
    await userEvent.click(
      within(view("email")).getByRole("button", { name: /Send code/ }),
    );
    await waitFor(() => expect(view("code")).toBeVisible());
    expect(pushIn).toHaveBeenCalledOnce();
    await userEvent.keyboard("4");
    expect(cells()[0]).toHaveValue("4");
    for (const mark of ran("focus")) mark.fake.finish();
    await userEvent.keyboard("5");
    expect(typed()).toBe("45");
    expect(cells()[0]).toHaveValue("4");
    expect(cells()[1]).toHaveValue("5");
  });

  it("finishes a step back from the pose the tooth had reached, never from where it started", async () => {
    renderPass({ view: "methods" });
    await userEvent.click(
      within(view("methods")).getByRole("button", { name: /Email me a code/ }),
    );
    expect(wheel().getAttribute("data-angle")).toBe("15");
    const first = ran("wheel").at(-1)!;
    first.fake.pose = "rotate(7deg)";
    await userEvent.click(
      within(view("email")).getByRole("button", { name: "‹ Ways in" }),
    );
    expect(first.fake.committed).toBe(1);
    expect(first.fake.cancelled).toBe(1);
    const back = ran("wheel").at(-1)!;
    expect(back).not.toBe(first);
    expect(back.keys.map((frame) => frame.transform)).toEqual([
      "rotate(7deg)",
      "rotate(0deg)",
    ]);
    expect(wheel().getAttribute("data-angle")).toBe("0");
    expect(tooth).toHaveBeenLastCalledWith(expect.anything(), {
      from: 2,
      to: 1,
    });
  });

  it("steps back to the email from the pose the digits left, and lands on the email's tooth without a snap", async () => {
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("12");
    const turning = ran("wheel").at(-1)!;
    turning.fake.pose = "rotate(36.1deg)";
    await userEvent.click(
      within(view("code")).getByRole("button", { name: "‹ Email" }),
    );
    expect(turning.fake.committed).toBe(1);
    expect(turning.fake.cancelled).toBe(1);
    const back = ran("wheel").at(-1)!;
    expect(back).not.toBe(turning);
    expect(back.keys.map((frame) => frame.transform)).toEqual([
      "rotate(36.1deg)",
      "rotate(15deg)",
    ]);
    expect(wheel().getAttribute("data-angle")).toBe("15");
  });

  it("turns the wheel 2.5 degrees a digit, and submits on the sixth", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(2));
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("12345");
    expect(wheel().getAttribute("data-angle")).toBe("42.5");
    expect(verifyOtpCode).not.toHaveBeenCalled();
    await userEvent.keyboard("6");
    await waitFor(() => expect(verifyOtpCode).toHaveBeenCalledOnce());
    expect(verifyOtpCode).toHaveBeenCalledWith("a@b.test", "123456");
  });

  it("walks the wheel back a digit at a time", async () => {
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("12");
    expect(wheel().getAttribute("data-angle")).toBe("35");
    await userEvent.keyboard("{Backspace}");
    expect(wheel().getAttribute("data-angle")).toBe("32.5");
    expect(typed()).toBe("1");
  });

  it("submits a pasted code of six digits once, winding the whole tooth", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(2));
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.click(cells()[0]!);
    await userEvent.paste("123456");
    await waitFor(() => expect(verifyOtpCode).toHaveBeenCalledOnce());
    expect(wheel().getAttribute("data-angle")).toBe("45");
    expect(typed()).toBe("123456");
  });

  it("sends a new code from the cooldown's end and runs the dial again", async () => {
    renderPass({ view: "code", email: "a@b.test" });
    await waitFor(() =>
      expect(
        within(view("code")).getByRole("button", { name: /Send a new code/ }),
      ).toBeVisible(),
    );
    await userEvent.keyboard("12");
    await userEvent.click(
      within(view("code")).getByRole("button", { name: /Send a new code/ }),
    );
    await waitFor(() => expect(startOtp).toHaveBeenCalledWith("a@b.test"));
    await waitFor(() => expect(typed()).toBe(""));
    expect(ran("dial")).toHaveLength(1);
    expect(view("code")).toHaveTextContent(
      /A new code in 1:00|A new code in 0:59/,
    );
  });
});

describe("S4 · a code that slips", () => {
  it("shakes the cells, draws the cloud and the banner, and says the tries left", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(2));
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    const banner = await within(view("code")).findByText(
      /SLIPPED · TRY 1 OF 3/,
    );
    expect(banner).toBeVisible();
    expect(view("code")).toHaveTextContent(
      "That code did not match. Two more tries, then this address rests for 15 minutes.",
    );
    expect(
      within(view("code")).getByRole("heading", {
        name: "That code didn’t turn.",
      }),
    ).toBeVisible();
    for (const cell of cells())
      expect(cell).toHaveAttribute("data-state", "error");
    expect(typed()).toBe("123456");
    expect(ran("shake")).toHaveLength(6);
    expect(ran("cloud")).toHaveLength(1);
    expect(ran("delta")).toHaveLength(1);
    expect(ran("banner")).toHaveLength(1);
    expect(document.querySelector('[data-part="hub"]')).toHaveTextContent(
      "TOOTHSLIP",
    );
    expect(view("code").querySelector('[data-part="delta"]')).toHaveTextContent(
      "1",
    );
  });

  it("clears the digits when they have faded, and brings the wheel back to its tooth", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(2));
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await within(view("code")).findByText(/SLIPPED/);
    expect(wheel().getAttribute("data-angle")).toBe("45");
    act(() => {
      ran("wheel").at(-1)!.fake.finish();
    });
    expect(wheel().getAttribute("data-angle")).toBe("30");
    expect(typed()).toBe("123456");
    act(() => {
      ran("digits")[0]!.fake.finish();
    });
    expect(typed()).toBe("");
    expect(
      view("code").querySelector('[data-part="cloud"]'),
    ).toBeInTheDocument();
  });

  it("puts the caret back in cell 1 once the digits have faded", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(2));
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await within(view("code")).findByText(/SLIPPED/);
    expect(cells()[5]).toHaveFocus();
    act(() => {
      ran("digits")[0]!.fake.finish();
    });
    expect(typed()).toBe("");
    expect(cells()[0]).toHaveFocus();
  });

  it("sends the same code again when it is typed again after it has faded", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(2));
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await within(view("code")).findByText(/SLIPPED · TRY 1 OF 3/);
    act(() => {
      ran("digits")[0]!.fake.finish();
    });
    await userEvent.keyboard("123456");
    await waitFor(() => expect(verifyOtpCode).toHaveBeenCalledTimes(2));
    expect(vi.mocked(verifyOtpCode).mock.calls[1]).toEqual([
      "a@b.test",
      "123456",
    ]);
  });

  it("sends the same code again when it is typed over the one shown", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(2));
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await within(view("code")).findByText(/SLIPPED · TRY 1 OF 3/);
    await userEvent.type(cells()[5]!, "1", {
      initialSelectionStart: 0,
      initialSelectionEnd: 1,
    });
    await userEvent.keyboard("23456");
    await waitFor(() => expect(verifyOtpCode).toHaveBeenCalledTimes(2));
    expect(typed()).toBe("123456");
  });

  it("treats a paste during the error window as a whole new code, even when it differs by one digit", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(2));
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await within(view("code")).findByText(/SLIPPED · TRY 1 OF 3/);
    await userEvent.paste("123457");
    await waitFor(() => expect(verifyOtpCode).toHaveBeenCalledTimes(2));
    expect(vi.mocked(verifyOtpCode).mock.calls[1]).toEqual([
      "a@b.test",
      "123457",
    ]);
  });

  it("sends the code again when the very same one is pasted during the error window", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(2));
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await within(view("code")).findByText(/SLIPPED · TRY 1 OF 3/);
    await userEvent.paste("123456");
    await waitFor(() => expect(verifyOtpCode).toHaveBeenCalledTimes(2));
  });

  it("keeps the cloud until the next digit, and starts a new code with it", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(2));
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await within(view("code")).findByText(/SLIPPED/);
    await userEvent.type(cells()[5]!, "7", {
      initialSelectionStart: 0,
      initialSelectionEnd: 1,
    });
    expect(typed()).toBe("7");
    expect(cells()[1]).toHaveFocus();
    expect(view("code").querySelector('[data-part="cloud"]')).toBeNull();
    for (const cell of cells())
      expect(cell).not.toHaveAttribute("data-state", "error");
  });

  it("says how long the rest is from the API, and nothing when it did not say", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValueOnce(
      new OtpVerifyError(
        new ApiError("Wrong.", 401, "invalid_code", {
          attemptsLeft: 2,
          attemptsAllowed: 3,
          restSeconds: 600,
        }),
        2,
      ),
    );
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    expect(
      await within(view("code")).findByText(
        "That code did not match. Two more tries, then this address rests for 10 minutes.",
      ),
    ).toBeVisible();
    vi.mocked(verifyOtpCode).mockRejectedValueOnce(
      new OtpVerifyError(
        new ApiError("Wrong.", 401, "invalid_code", {
          attemptsLeft: 1,
          attemptsAllowed: 3,
        }),
        1,
      ),
    );
    act(() => {
      ran("digits")[0]!.fake.finish();
    });
    await userEvent.keyboard("654321");
    expect(
      await within(view("code")).findByText(
        "That code did not match. One more try, then this address rests.",
      ),
    ).toBeVisible();
  });

  it("shows the API's count and nothing of its own", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(1));
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await within(view("code")).findByText(/SLIPPED/);
    expect(view("code")).toHaveTextContent(
      "That code did not match. One more try, then this address rests for 15 minutes.",
    );
  });

  it("clears the code and puts the caret back in cell 1 on Try again", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(2));
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await userEvent.click(
      await within(view("code")).findByRole("button", { name: /Try again/ }),
    );
    expect(typed()).toBe("");
    expect(cells()[0]).toHaveFocus();
  });
});

describe("S5 · locked out", () => {
  const REST = 840;

  async function lockOut(): Promise<void> {
    vi.mocked(verifyOtpCode).mockRejectedValue(rested(REST));
    renderPass({
      view: "code",
      email: "ana@b.test",
      slips: 2,
      attemptsLeft: 1,
      attemptsAllowed: 3,
    });
    await userEvent.keyboard("123456");
    await waitFor(() => expect(view("locked")).toBeVisible());
  }

  it("shows the lockout the API's rest asks for, and puts no cells on the screen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await lockOut();
    expect(
      within(view("locked")).getByRole("heading", {
        name: "This address rests for a bit.",
      }),
    ).toBeVisible();
    expect(view("locked")).toHaveTextContent(
      "Three wrong codes. Codes for ana@b.test work again in 14 minutes. Another way in works now.",
    );
    expect(document.querySelector('[data-part="lockout"]')).toBeInTheDocument();
    expect(
      document.querySelector('[data-part="lockout"] [data-part="countdown"]'),
    ).toHaveTextContent("14:00");
    expect(cells()).toHaveLength(0);
    expect(view("code")).not.toBeVisible();
    expect(document.querySelector('[data-part="hub"]')).toHaveTextContent(
      "TOOTHLOCKED",
    );
    expect(
      document.querySelector('[data-detail="A"] [data-part="rack-tag"]'),
    ).toHaveTextContent("LOCKED OUT · ana@b.test");
    expect(
      document.querySelector('[data-cell="session"] [data-value]'),
    ).toHaveTextContent("LOCKED 14 MIN");
    expect(document.documentElement.dataset.framing).toBe("A2");
    expect(wheel().getAttribute("data-angle")).toBe("30");
  });

  it("does not lock on its own count: three slips the API did not rest show the third slip", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(wrong(2));
    renderPass({
      view: "code",
      email: "ana@b.test",
      slips: 5,
      attemptsLeft: 2,
      attemptsAllowed: 3,
    });
    await userEvent.keyboard("123456");
    await within(view("code")).findByText(/SLIPPED · TRY 1 OF 3/);
    expect(view("code")).toBeVisible();
    expect(view("locked")).not.toBeVisible();
  });

  it("hangs the tag 160 ms in, and sets its countdown as text each second", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await lockOut();
    const countdown = (): string | null =>
      document.querySelector('[data-part="countdown"]')!.textContent;
    expect(ran("tag")).toHaveLength(0);
    act(() => {
      vi.advanceTimersByTime(160);
    });
    expect(ran("tag")).toHaveLength(1);
    expect(ran("string")).toHaveLength(1);
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(countdown()).toBe("13:59");
    act(() => {
      vi.advanceTimersByTime(59_000);
    });
    expect(countdown()).toBe("13:00");
    for (const run of runs) {
      for (const key of run.keys) {
        expect(Object.keys(key).every((name) => name !== "textContent")).toBe(
          true,
        );
      }
    }
  });

  it("drops the tag at 0:00 and goes back to the code with a fresh code button", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await lockOut();
    act(() => {
      vi.advanceTimersByTime(REST * 1000);
    });
    const drop = ran("tag").at(-1)!;
    expect(drop.keys).toEqual([{ transform: "translateY(40px)", opacity: 0 }]);
    expect(view("locked")).toBeVisible();
    act(() => {
      drop.fake.finish();
    });
    expect(view("code")).toBeVisible();
    expect(
      within(view("code")).getByRole("button", { name: /Send a new code/ }),
    ).toBeVisible();
    expect(document.querySelector('[data-part="lockout"]')).toBeNull();
  });

  it("counts down whatever time the API gave", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(verifyOtpCode).mockRejectedValue(rested(125));
    renderPass({ view: "code", email: "ana@b.test" });
    await userEvent.keyboard("123456");
    await waitFor(() => expect(view("locked")).toBeVisible());
    expect(document.querySelector('[data-part="countdown"]')).toHaveTextContent(
      "2:05",
    );
    expect(view("locked")).toHaveTextContent("work again in 3 minutes");
  });

  it("opens the lockout when a new code is refused because the address rests", async () => {
    vi.mocked(startOtp).mockRejectedValue(
      new ApiError("Too many wrong codes.", 429, "code_rested", {
        retryAfter: 300,
      }),
    );
    renderPass({ view: "email", email: "ana@b.test" });
    await userEvent.click(
      within(view("email")).getByRole("button", { name: /Send code/ }),
    );
    await waitFor(() => expect(view("locked")).toBeVisible());
    expect(document.querySelector('[data-part="countdown"]')).toHaveTextContent(
      "5:00",
    );
    expect(view("locked")).toHaveTextContent("ana@b.test");
  });

  it("opens the lockout when sending a new code from the code view is refused", async () => {
    vi.mocked(startOtp).mockRejectedValue(
      new ApiError("Too many wrong codes.", 429, "code_rested", {
        retryAfter: 200,
      }),
    );
    renderPass({ view: "code", email: "ana@b.test" });
    await userEvent.click(
      await within(view("code")).findByRole("button", {
        name: /Send a new code/,
      }),
    );
    await waitFor(() => expect(view("locked")).toBeVisible());
  });

  it("offers the providers that still work", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(rested(REST));
    renderPass(
      { view: "code", email: "ana@b.test" },
      { providers: { google: true, github: true } },
    );
    await userEvent.keyboard("123456");
    await waitFor(() => expect(view("locked")).toBeVisible());
    expect(
      within(view("locked")).getByRole("button", {
        name: /Continue with GitHub/,
      }),
    ).toBeVisible();
    await userEvent.click(
      within(view("locked")).getByRole("button", {
        name: /Continue with Google/,
      }),
    );
    expect(departTo).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("/api/oauth/google"),
      120,
    );
  });

  it("offers the ways that still work, and a way back", async () => {
    await lockOut();
    expect(
      within(view("locked")).getByRole("button", { name: /Use a password/ }),
    ).toBeVisible();
    await userEvent.click(
      within(view("locked")).getByRole("button", { name: "‹ Ways in" }),
    );
    expect(view("methods")).toBeVisible();
  });
});

describe("an app that requires a passkey", () => {
  function requirePasskey(reauth: boolean): void {
    flags.returnTo = RETURN_TO;
    window.history.replaceState(
      null,
      "",
      `/?returnTo=${encodeURIComponent(RETURN_TO)}&passkey=1${reauth ? "&reauth=1" : ""}`,
    );
  }

  it("offers the passkey alone, names the app and shows the way to add one", async () => {
    requirePasskey(false);
    renderPass(
      { view: "methods" },
      { providers: { google: true, github: true } },
    );
    const methods = view("methods");
    await waitFor(() =>
      expect(methods).toHaveTextContent(
        "Wiki lets a key in only with its passkey.",
      ),
    );
    expect(
      [...methods.querySelectorAll<HTMLElement>("button[data-method]")].map(
        (each) => each.dataset.method,
      ),
    ).toEqual(["passkey"]);
    expect(within(methods).queryByLabelText("Email or passkey")).toBeNull();
    expect(methods).not.toHaveTextContent("Create one");
    expect(
      within(methods).getByRole("link", { name: "Sign in to your key" }),
    ).toHaveAttribute("href", "/");
  });

  it("asks a signed-in person to confirm with the passkey alone", async () => {
    requirePasskey(true);
    renderPass({ view: "methods" });
    const methods = view("methods");
    expect(
      await within(methods).findByRole("heading", {
        name: "Confirm it’s you.",
      }),
    ).toBeVisible();
    expect(
      [...methods.querySelectorAll<HTMLElement>("button[data-method]")].map(
        (each) => each.dataset.method,
      ),
    ).toEqual(["passkey"]);
  });
});

describe("re-authentication", () => {
  function reauthenticate(): void {
    flags.returnTo = `${RETURN_TO}&pawl_reauth=1.mac`;
    window.history.replaceState(
      null,
      "",
      `/?returnTo=${encodeURIComponent(flags.returnTo)}&reauth=1`,
    );
  }

  it("asks the person to confirm it is them, naming the app, with the passkey and the code first", async () => {
    reauthenticate();
    renderPass(
      { view: "methods" },
      { providers: { google: true, github: false } },
    );
    const methods = view("methods");
    expect(
      await within(methods).findByRole("heading", {
        name: "Confirm it’s you.",
      }),
    ).toBeVisible();
    await waitFor(() =>
      expect(methods).toHaveTextContent("Wiki asked you to sign in again."),
    );
    const order = [
      ...methods.querySelectorAll<HTMLElement>("button[data-method]"),
    ].map((each) => each.dataset.method);
    expect(order.slice(0, 2)).toEqual(["passkey", "email"]);
    expect(methods).not.toHaveTextContent("Create one");
  });

  it("does not send a person who is already signed in straight back to the app", async () => {
    reauthenticate();
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path === "/api/session") {
        return { authenticated: true, user: USER, expiresAt: "2999-01-01" };
      }
      if (path === "/api/oauth/providers") {
        return { google: false, github: false };
      }
      if (path.startsWith("/api/client")) return { name: "Wiki", host: null };
      return { ok: true };
    });
    draw(<KeyPage siteName="Pawl" />);
    await waitFor(() => expect(view("methods")).toBeVisible());
    expect(departTo).not.toHaveBeenCalled();
    expect(
      document.querySelector('[data-cell="holder"] [data-value]'),
    ).toHaveTextContent("GUEST");
  });

  it("follows the returnTo, marker and all, once the person has signed in again", async () => {
    reauthenticate();
    vi.mocked(verifyOtpCode).mockResolvedValue(SIGNED_IN);
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await waitFor(() => expect(departTo).toHaveBeenCalledOnce());
    expect(departTo).toHaveBeenCalledWith(
      `${RETURN_TO}&pawl_reauth=1.mac`,
      240,
    );
  });
});
