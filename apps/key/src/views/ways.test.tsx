import {
  act,
  fireEvent,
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
import { KeyPage } from "../KeyPage";
import {
  cutTooth,
  dropTag,
  emptyTooth,
  engage,
  hangTag,
  leave,
  lower,
  rackIn,
  raise,
  sign,
  slip,
  stampIn,
  tooth,
  wind,
} from "../motion";
import { OFFER_KEY } from "../offer";
import { startOtp, verifyOtpCode } from "../otp";
import { addPasskey, signInWithPasskey } from "../passkeys";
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

const gate = vi.hoisted(() => ({ ready: null as Promise<void> | null }));

const crypto = vi.hoisted(() => ({
  verifier: vi.fn(),
  credential: vi.fn(),
}));

vi.mock("@pawl/crypto", () => ({
  deriveAuthVerifier: crypto.verifier,
  createPasswordCredential: crypto.credential,
}));

vi.mock("../otp", async (actual) => ({
  ...(await actual<typeof import("../otp")>()),
  startOtp: vi.fn(),
  verifyOtpCode: vi.fn(),
}));

vi.mock("../passkeys", async (actual) => ({
  ...(await actual<typeof import("../passkeys")>()),
  addPasskey: vi.fn(),
  autofillAvailable: vi.fn(async () => false),
  passkeysAvailable: vi.fn(() => true),
  platformKeyAvailable: vi.fn(async () => false),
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
    cutTooth: vi.fn(real.cutTooth),
    dropTag: vi.fn(real.dropTag),
    emptyTooth: vi.fn(real.emptyTooth),
    engage: vi.fn(real.engage),
    hangTag: vi.fn(real.hangTag),
    leave: vi.fn(real.leave),
    lower: vi.fn(real.lower),
    rackIn: vi.fn(real.rackIn),
    raise: vi.fn(real.raise),
    sign: vi.fn(real.sign),
    slip: vi.fn(real.slip),
    stampIn: vi.fn(real.stampIn),
    tooth: vi.fn(real.tooth),
    wind: vi.fn((...args: Parameters<typeof real.wind>) => {
      const hashing = real.wind(...args);
      const stop = vi.fn(hashing.stop);
      return { ready: gate.ready ?? hashing.ready, stop };
    }),
  };
});

const RETURN_TO = "https://example.test/oauth/authorize?client_id=wiki";

const USER = {
  id: "u1",
  email: "a@b.test",
  username: "ana_01",
  role: "USER" as const,
};

interface Fake {
  id: string;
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
    finish: () => {
      for (const listener of listeners) listener();
    },
    commitStyles: () => undefined,
    cancel: () => undefined,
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

function hub(): string {
  return document.querySelector('[data-part="hub"]')!.textContent ?? "";
}

function serve(extra: Record<string, unknown> = {}): void {
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path in extra) {
      const value = extra[path];
      return typeof value === "function" ? (value as () => unknown)() : value;
    }
    if (path.startsWith("/api/client")) {
      return { name: "Wiki", host: "wiki.example.org" };
    }
    if (path === "/api/session") return { authenticated: false };
    if (path === "/api/oauth/providers") {
      return { google: true, github: true };
    }
    if (path === "/api/account") return { user: USER, providers: [] };
    if (path === "/api/sessions") return { sessions: [] };
    if (path === "/api/account/grants") return { grants: [] };
    if (path === "/api/challenge") return { ok: true, returnTo: "/" };
    if (path === "/api/login/prelogin") return { salt: "c2FsdA" };
    if (path === "/api/login") return { authenticated: true, user: USER };
    return { ok: true };
  });
}

function visible(state: "visible" | "hidden"): void {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
}

beforeEach(() => {
  runs.length = 0;
  original = Element.prototype.animate;
  Element.prototype.animate = record as unknown as typeof original;
  flags.returnTo = RETURN_TO;
  localStorage.clear();
  sessionStorage.clear();
  visible("visible");
  gate.ready = null;
  crypto.verifier.mockReset().mockResolvedValue("verifier");
  crypto.credential.mockReset().mockResolvedValue({ credential: "made" });
  vi.mocked(startOtp).mockReset().mockResolvedValue();
  vi.mocked(verifyOtpCode).mockReset();
  vi.mocked(signInWithPasskey).mockReset();
  vi.mocked(addPasskey).mockReset().mockResolvedValue();
  vi.mocked(departTo).mockReset();
  for (const motion of [
    cutTooth,
    dropTag,
    emptyTooth,
    engage,
    hangTag,
    leave,
    lower,
    rackIn,
    raise,
    sign,
    slip,
    stampIn,
    tooth,
    wind,
  ]) {
    vi.mocked(motion as () => unknown).mockClear();
  }
  vi.mocked(api).mockReset();
  serve();
});

afterEach(() => {
  Element.prototype.animate = original;
  vi.useRealTimers();
  window.history.replaceState(null, "", "/");
});

function go(): HTMLButtonElement {
  return document.querySelector<HTMLButtonElement>(
    "button[form='screen-form']",
  )!;
}

async function typePassword(): Promise<void> {
  const step = within(view("password"));
  await userEvent.type(step.getByLabelText("Email"), "a@b.test");
  await userEvent.type(step.getByLabelText("Password"), "a long passphrase");
}

function lateOn(path: string): { open: (value: unknown) => void } {
  let open: (value: unknown) => void = () => undefined;
  const held = new Promise((resolve) => {
    open = resolve;
  });
  const old = vi.mocked(api).getMockImplementation()!;
  vi.mocked(api).mockImplementation((async (
    route: string,
    body?: Record<string, unknown>,
  ) => (route === path ? held : old(route, body))) as typeof api);
  return { open };
}

describe("S6 · the password's wind", () => {
  it("starts with the hash, counts on the hub, and stops at the answer", async () => {
    let hashed: (value: string) => void = () => undefined;
    crypto.verifier.mockReturnValue(
      new Promise<string>((resolve) => {
        hashed = resolve;
      }),
    );
    const login = lateOn("/api/login");
    renderPass({ view: "password" });
    await typePassword();
    await userEvent.click(go());
    await waitFor(() => expect(crypto.verifier).toHaveBeenCalledOnce());
    expect(wind).toHaveBeenCalledOnce();
    expect(hub()).toMatch(/^HASHING×[1-9][0-9]*$/u);
    const hashing = vi.mocked(wind).mock.results[0]!.value as {
      stop: ReturnType<typeof vi.fn>;
    };
    expect(hashing.stop).not.toHaveBeenCalled();
    await act(async () => {
      hashed("verifier");
    });
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/login", expect.anything()),
    );
    expect(hashing.stop).not.toHaveBeenCalled();
    await act(async () => {
      login.open({ authenticated: true, user: USER });
    });
    await waitFor(() => expect(hashing.stop).toHaveBeenCalledOnce());
    expect(hub()).not.toContain("HASHING");
  });

  it("lets the wind start before the hash blocks the thread, and only then hashes", async () => {
    let open: () => void = () => undefined;
    gate.ready = new Promise<void>((resolve) => {
      open = resolve;
    });
    renderPass({ view: "password" });
    await typePassword();
    await userEvent.click(go());
    await waitFor(() => expect(wind).toHaveBeenCalledOnce());
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(crypto.verifier).not.toHaveBeenCalled();
    await act(async () => {
      open();
    });
    await waitFor(() => expect(crypto.verifier).toHaveBeenCalledOnce());
  });

  it("says in the panel that the password is hashed on this device", () => {
    renderPass({ view: "password" });
    expect(view("password")).toHaveTextContent("HASHING ON THIS DEVICE");
    expect(view("password")).toHaveTextContent(
      "Argon2 is running in your browser. The password itself never leaves it.",
    );
  });

  it("does not wind for the prelogin, only for the hash", async () => {
    const prelogin = lateOn("/api/login/prelogin");
    renderPass({ view: "password" });
    await typePassword();
    await userEvent.click(go());
    expect(wind).not.toHaveBeenCalled();
    await act(async () => {
      prelogin.open({ salt: "c2FsdA" });
    });
    await waitFor(() => expect(wind).toHaveBeenCalledOnce());
  });

  it("keeps the button's words, marks it busy and says Signing in", async () => {
    const login = lateOn("/api/login");
    renderPass({ view: "password" });
    await typePassword();
    const button = go();
    expect(button).not.toHaveAttribute("aria-busy");
    await userEvent.click(button);
    await waitFor(() => expect(button).toHaveAttribute("aria-busy", "true"));
    expect(within(button).getByText("Signing in…")).toBeVisible();
    expect(button).toHaveTextContent("Sign in");
    await act(async () => {
      login.open({ authenticated: true, user: USER });
    });
    await waitFor(() => expect(view("offer")).toBeVisible());
    expect(button).not.toBeInTheDocument();
  });

  it("slips both fields when the verifier is refused, and stops the wind", async () => {
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path === "/api/login/prelogin") return { salt: "c2FsdA" };
      if (path === "/api/login") {
        throw new ApiError("Wrong email or password.", 401, "invalid_login");
      }
      return { ok: true };
    });
    renderPass({ view: "password" });
    await typePassword();
    await userEvent.click(go());
    await waitFor(() => expect(slip).toHaveBeenCalledOnce());
    const [, shaken, options] = vi.mocked(slip).mock.calls[0]!;
    expect(shaken).toHaveLength(2);
    expect(options).toEqual({ fade: false });
    const hashing = vi.mocked(wind).mock.results[0]!.value as {
      stop: ReturnType<typeof vi.fn>;
    };
    expect(hashing.stop).toHaveBeenCalledOnce();
    expect(
      within(view("password")).getByText("Wrong email or password."),
    ).toBeVisible();
    expect(
      view("password").querySelector('[data-part="cloud"]'),
    ).not.toBeNull();
    expect(within(view("password")).getByLabelText("Password")).toHaveValue(
      "a long passphrase",
    );
    expect(hub()).toBe("TOOTH02/02");
  });
});

describe("S7 · off to Google or GitHub", () => {
  it("leaves the pawl up, shows where it went and navigates at 120 ms", async () => {
    renderPass(
      { view: "methods" },
      { providers: { google: true, github: false } },
    );
    await userEvent.click(
      within(view("methods")).getByRole("button", {
        name: /Continue with Google/,
      }),
    );
    expect(view("away")).toBeVisible();
    expect(
      within(view("away")).getByRole("heading", { name: "Back in a moment." }),
    ).toBeVisible();
    expect(view("away")).toHaveTextContent("Opening Google…");
    expect(hub()).toBe("TOOTHAWAY");
    expect(leave).toHaveBeenCalledOnce();
    expect(departTo).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining("/api/oauth/google"),
      120,
    );
    expect(
      document.querySelector('[data-detail="A"] [data-part="rack-tag"]'),
    ).toHaveTextContent("LEAVING FOR GOOGLE · BACK IN A MOMENT");
  });

  it("carries the request in the address it leaves for", async () => {
    renderPass(
      { view: "methods" },
      { providers: { google: false, github: true } },
    );
    await userEvent.click(
      within(view("methods")).getByRole("button", {
        name: /Continue with GitHub/,
      }),
    );
    const [url] = vi.mocked(departTo).mock.calls[0]!;
    expect(new URL(url).searchParams.get("returnTo")).toBe(RETURN_TO);
  });

  it("comes back at A with the pawl up, and drops it 80 ms later", async () => {
    sessionStorage.setItem(
      "pawl.away",
      JSON.stringify({ provider: "google", at: Date.now() }),
    );
    window.history.replaceState(null, "", "/?oauthError=oauth_cancelled");
    draw(<KeyPage siteName="Fixture" />);
    await waitFor(() => expect(view("methods")).toBeVisible());
    expect(raise).toHaveBeenCalledOnce();
    expect(lower).toHaveBeenCalledOnce();
    expect(vi.mocked(raise).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(lower).mock.invocationCallOrder[0]!,
    );
    const dropped = ran("pawl").find((each) => each.opts.delay === 80);
    expect(dropped?.opts.duration).toBe(60);
    expect(sessionStorage.getItem("pawl.away")).toBeNull();
  });

  it("says the provider did not sign the person in, and offers the ways in again", async () => {
    sessionStorage.setItem(
      "pawl.away",
      JSON.stringify({ provider: "github", at: Date.now() }),
    );
    window.history.replaceState(null, "", "/?oauthError=oauth_failed");
    draw(<KeyPage siteName="Fixture" />);
    expect(
      await within(view("methods")).findByText(
        "GitHub didn’t sign you in. Nothing changed.",
      ),
    ).toBeVisible();
    expect(
      within(view("methods")).getByRole("button", { name: /Email me a code/ }),
    ).toBeVisible();
  });

  it("does not drop a pawl nobody raised", async () => {
    draw(<KeyPage siteName="Fixture" />);
    await waitFor(() => expect(view("methods")).toBeVisible());
    expect(raise).not.toHaveBeenCalled();
    expect(lower).not.toHaveBeenCalled();
  });

  it("engages on the way back when the provider signed the person in and an app is waiting", async () => {
    sessionStorage.setItem(
      "pawl.away",
      JSON.stringify({ provider: "google", at: Date.now() }),
    );
    serve({ "/api/session": { authenticated: true, user: USER } });
    draw(<KeyPage siteName="Fixture" />);
    await waitFor(() => expect(view("engaged")).toBeVisible());
    expect(departTo).toHaveBeenCalledExactlyOnceWith(RETURN_TO, 240);
    expect(raise).toHaveBeenCalledOnce();
    expect(lower).toHaveBeenCalledOnce();
    await waitFor(() => expect(engage).toHaveBeenCalledOnce());
    expect(vi.mocked(lower).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(engage).mock.invocationCallOrder[0]!,
    );
  });

  it("does not engage a page that has been closed while the pawl was dropping", async () => {
    sessionStorage.setItem(
      "pawl.away",
      JSON.stringify({ provider: "google", at: Date.now() }),
    );
    serve({ "/api/session": { authenticated: true, user: USER } });
    const drawn = draw(<KeyPage siteName="Fixture" />);
    await waitFor(() => expect(lower).toHaveBeenCalledOnce());
    drawn.unmount();
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(engage).not.toHaveBeenCalled();
  });

  it("paints with the pawl up as soon as the page is there, before anything has been asked", async () => {
    sessionStorage.setItem(
      "pawl.away",
      JSON.stringify({ provider: "google", at: Date.now() }),
    );
    lateOn("/api/session");
    draw(<KeyPage siteName="Fixture" />);
    expect(raise).toHaveBeenCalledOnce();
    expect(lower).not.toHaveBeenCalled();
    expect(view("loading")).toBeVisible();
  });

  it("drops the pawl 80 ms after arriving when the provider signed the person in and no app waits", async () => {
    sessionStorage.setItem(
      "pawl.away",
      JSON.stringify({ provider: "github", at: Date.now() }),
    );
    flags.returnTo = null;
    serve({ "/api/session": { authenticated: true, user: USER } });
    draw(<KeyPage siteName="Fixture" />);
    await waitFor(() => expect(view("profile")).toBeVisible());
    expect(lower).toHaveBeenCalledOnce();
    expect(engage).not.toHaveBeenCalled();
  });

  it("forgets who it left for on a page restored from the cache too", () => {
    renderPass({ view: "away", away: "google" });
    sessionStorage.setItem(
      "pawl.away",
      JSON.stringify({ provider: "google", at: Date.now() }),
    );
    act(() => {
      window.dispatchEvent(
        new PageTransitionEvent("pageshow", { persisted: true }),
      );
    });
    expect(sessionStorage.getItem("pawl.away")).toBeNull();
    expect(view("methods")).toBeVisible();
  });
});

describe("S8 · the name and email", () => {
  function username(): HTMLInputElement {
    return within(view("register")).getByLabelText("Username");
  }

  function names(): string[] {
    return vi
      .mocked(api)
      .mock.calls.map(([path]) => path)
      .filter((path) => path.startsWith("/api/username"));
  }

  async function wait(ms: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  }

  it("checks the name once, 400 ms after typing stops", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    serve({ "/api/username?name=ana_01": { available: true } });
    renderPass({ view: "register" });
    for (const name of ["ana", "ana_", "ana_0", "ana_01"]) {
      fireEvent.change(username(), { target: { value: name } });
      await wait(200);
    }
    expect(names()).toEqual([]);
    await wait(199);
    expect(names()).toEqual([]);
    await wait(1);
    expect(names()).toEqual(["/api/username?name=ana_01"]);
    expect(view("register")).toHaveTextContent("✓ Free.");
  });

  it("never asks for a name the server would refuse for its shape", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    renderPass({ view: "register" });
    fireEvent.change(username(), { target: { value: "ab" } });
    await wait(1000);
    expect(names()).toEqual([]);
    fireEvent.change(username(), { target: { value: "Ana B" } });
    await wait(1000);
    expect(names()).toEqual([]);
  });

  it("draws a revision cloud and says Taken for a name that is not free", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    serve({ "/api/username?name=ana_01": { available: false } });
    renderPass({ view: "register" });
    fireEvent.change(username(), { target: { value: "ana_01" } });
    await wait(400);
    expect(view("register")).toHaveTextContent("Taken. Try ana_01_2.");
    expect(
      view("register").querySelector('[data-part="cloud"]'),
    ).not.toBeNull();
    fireEvent.change(username(), { target: { value: "ana_02" } });
    expect(view("register").querySelector('[data-part="cloud"]')).toBeNull();
  });

  it("says why a name is refused, when the server says so", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path.startsWith("/api/username")) {
        throw new ApiError("This username is reserved.", 400, "invalid_input");
      }
      return { ok: true };
    });
    renderPass({ view: "register" });
    fireEvent.change(username(), { target: { value: "admin" } });
    await wait(400);
    expect(view("register")).toHaveTextContent("This username is reserved.");
  });

  it("says neither free nor taken when the answer says neither", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    serve({ "/api/username?name=ana_01": { ok: true } });
    renderPass({ view: "register" });
    fireEvent.change(username(), { target: { value: "ana_01" } });
    await wait(400);
    expect(view("register")).not.toHaveTextContent("✓ Free.");
    expect(view("register")).not.toHaveTextContent("Taken.");
    expect(go()).not.toHaveAttribute("aria-disabled");
  });

  it("goes quiet when the check is rate limited, and keeps the rules in view", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path.startsWith("/api/username")) {
        throw new ApiError("Slow down.", 429, "rate_limited");
      }
      return { ok: true };
    });
    renderPass({ view: "register" });
    fireEvent.change(username(), { target: { value: "ana_01" } });
    await wait(400);
    expect(view("register")).not.toHaveTextContent("Slow down.");
    expect(view("register")).toHaveTextContent(
      "Letters, digits and underscores, 3 to 20.",
    );
  });

  it("keeps Next inactive, and says why when pressed, while the name is taken", async () => {
    serve({ "/api/username?name=ana_01": { available: false } });
    renderPass({ view: "register" });
    fireEvent.change(username(), { target: { value: "ana_01" } });
    fireEvent.change(within(view("register")).getByLabelText("Email"), {
      target: { value: "a@b.test" },
    });
    await waitFor(() => expect(view("register")).toHaveTextContent("Taken."), {
      timeout: 3000,
    });
    const next = go();
    expect(next).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(next);
    expect(view("register")).toBeVisible();
    expect(view("register")).toHaveTextContent(
      "That username is taken. Pick another to go on.",
    );
    fireEvent.change(username(), { target: { value: "ana_02" } });
    await waitFor(() => expect(go()).not.toHaveAttribute("aria-disabled"));
  });

  it("turns the three-tooth rack into two when the new key begins", async () => {
    renderPass({ view: "methods" });
    const teeth = () =>
      document
        .querySelector('[data-detail="A"] [data-part="rack"]')!
        .querySelectorAll('[data-part="tooth"]').length;
    expect(teeth()).toBe(3);
    await userEvent.click(
      within(view("methods")).getByRole("button", { name: "Create one" }),
    );
    expect(view("register")).toBeVisible();
    expect(teeth()).toBe(2);
    expect(tooth).toHaveBeenCalledWith(expect.anything(), { from: 1, to: 2 });
    expect(rackIn).toHaveBeenCalledOnce();
    expect(hub()).toBe("NEW KEY01/02");
  });
});

describe("S9 · a tooth for each character", () => {
  function password(): HTMLInputElement {
    return within(view("register-key")).getByLabelText("Password");
  }

  function filled(): number {
    return view("register-key").querySelectorAll(
      '[data-part="rack"] [data-part="tooth"][data-state="done"]',
    ).length;
  }

  it("fills one of twelve teeth for each character and empties the last on a delete", () => {
    renderPass({ view: "register-key" });
    expect(
      view("register-key").querySelectorAll(
        '[data-part="rack"] [data-part="tooth"]',
      ),
    ).toHaveLength(12);
    expect(filled()).toBe(0);
    fireEvent.change(password(), { target: { value: "abcdefghi" } });
    expect(filled()).toBe(9);
    expect(view("register-key")).toHaveTextContent("9 / 12");
    const cut = vi.mocked(cutTooth).mock.calls.at(-1)![0];
    expect(
      [...view("register-key").querySelectorAll('[data-part="tooth"]')].indexOf(
        cut,
      ),
    ).toBe(8);
    fireEvent.change(password(), { target: { value: "abcdefgh" } });
    expect(filled()).toBe(8);
    expect(emptyTooth).toHaveBeenCalledOnce();
  });

  it("stops at twelve teeth however long the password is, and turns the hint to a check", () => {
    renderPass({ view: "register-key" });
    fireEvent.change(password(), { target: { value: "abcdefghijk" } });
    expect(view("register-key")).not.toHaveTextContent("✓");
    fireEvent.change(password(), { target: { value: "abcdefghijkl" } });
    expect(filled()).toBe(12);
    expect(view("register-key")).toHaveTextContent("✓ Twelve or more.");
    fireEvent.change(password(), { target: { value: "abcdefghijklmnopq" } });
    expect(filled()).toBe(12);
    expect(view("register-key")).toHaveTextContent("12 / 12");
  });

  it("creates the key and waits for the link", async () => {
    renderPass({ view: "register-key" });
    fireEvent.change(password(), { target: { value: "abcdefghijkl" } });
    await userEvent.click(go());
    await waitFor(() => expect(view("waiting")).toBeVisible());
    expect(api).toHaveBeenCalledWith(
      "/api/register",
      expect.objectContaining({ credential: { credential: "made" } }),
    );
    expect(hub()).toBe("WAITINGLINK");
  });

  it("refuses a password under twelve characters before any request", async () => {
    renderPass({ view: "register-key" });
    fireEvent.change(password(), { target: { value: "short" } });
    await userEvent.click(go());
    expect(api).not.toHaveBeenCalledWith("/api/register", expect.anything());
    expect(view("register-key")).toHaveTextContent(
      "Use at least 12 characters.",
    );
  });
});

describe("S10 · open the link we sent", () => {
  async function waiting(extra: Record<string, unknown> = {}): Promise<void> {
    serve(extra);
    renderPass({ view: "waiting", email: "a@b.test", codeAt: Date.now() });
    await waitFor(() => expect(view("waiting")).toBeVisible());
  }

  function tell(): void {
    new BroadcastChannel("pawl").postMessage({ type: "verified" });
  }

  function polls(): number {
    return vi.mocked(api).mock.calls.filter(([path]) => path === "/api/session")
      .length;
  }

  it("says where the link went and that nothing needs pressing", async () => {
    await waiting();
    expect(
      within(view("waiting")).getByRole("heading", {
        name: "Open the link we sent.",
      }),
    ).toBeVisible();
    expect(view("waiting")).toHaveTextContent("Sent to a@b.test.");
    expect(view("waiting")).toHaveTextContent("LISTENING");
    expect(view("waiting")).toHaveTextContent("Send again in 1:00");
  });

  it("promises the move only for this browser, and says what to do after opening it elsewhere", async () => {
    await waiting();
    expect(view("waiting")).toHaveTextContent("in this browser");
    expect(view("waiting")).toHaveTextContent(
      "Opened it on another device? Come back and sign in.",
    );
    expect(view("waiting")).not.toHaveTextContent("phone");
    await userEvent.click(
      within(view("waiting")).getByRole("button", { name: /^Sign in/ }),
    );
    expect(view("password")).toBeVisible();
    expect(within(view("password")).getByLabelText("Email")).toHaveValue(
      "a@b.test",
    );
    expect(view("password")).not.toHaveTextContent("Link opened");
  });

  it("moves on from a message on the channel when the session is live", async () => {
    await waiting({ "/api/session": { authenticated: true, user: USER } });
    tell();
    await waitFor(() => expect(view("engaged")).toBeVisible());
    expect(engage).toHaveBeenCalledOnce();
    expect(departTo).toHaveBeenCalledExactlyOnceWith(RETURN_TO, 240);
  });

  it("goes on to the password with a tooth when the link was opened and no session came with it", async () => {
    await waiting();
    tell();
    await waitFor(() => expect(view("password")).toBeVisible());
    expect(tooth).toHaveBeenCalled();
    expect(view("password")).toHaveTextContent(
      "Link opened. Sign in to go on.",
    );
    expect(view("password")).not.toHaveTextContent(/verified/iu);
    expect(
      view("password").querySelector(
        '[data-part="banner"][data-kind="success"]',
      ),
    ).toBeNull();
    expect(within(view("password")).getByLabelText("Email")).toHaveValue(
      "a@b.test",
    );
  });

  it("keeps the signal when the session could not be asked, and goes on at the next poll", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    let asked = 0;
    serve({
      "/api/session": () => {
        asked += 1;
        if (asked === 1) throw new ApiError("No connection.", 0, "offline");
        return { authenticated: false };
      },
    });
    renderPass({ view: "waiting", email: "a@b.test", codeAt: Date.now() });
    tell();
    await waitFor(() => expect(asked).toBe(1));
    expect(view("waiting")).toBeVisible();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    await waitFor(() => expect(view("password")).toBeVisible());
    expect(view("password")).toHaveTextContent("Link opened.");
  });

  it("moves on from a polled session, every five seconds while the tab is seen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    let live = false;
    serve({
      "/api/session": () =>
        live ? { authenticated: true, user: USER } : { authenticated: false },
    });
    renderPass({ view: "waiting", email: "a@b.test", codeAt: Date.now() });
    const before = polls();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(4999);
    });
    expect(polls()).toBe(before);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(polls()).toBe(before + 1);
    expect(engage).not.toHaveBeenCalled();
    live = true;
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(polls()).toBeGreaterThanOrEqual(before + 2);
    expect(view("engaged")).toBeVisible();
    expect(engage).toHaveBeenCalledOnce();
  });

  it("stops polling while the tab is hidden, and takes it up again when it is seen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    renderPass({ view: "waiting", email: "a@b.test", codeAt: Date.now() });
    visible("hidden");
    const before = polls();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(polls()).toBe(before);
    visible("visible");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(polls()).toBeGreaterThan(before);
  });

  it("keeps its taps for the times the tab is seen", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    renderPass({ view: "waiting", email: "a@b.test", codeAt: Date.now() });
    visible("hidden");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(6000);
    });
    expect(sign).not.toHaveBeenCalled();
    visible("visible");
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });
    expect(sign).toHaveBeenCalledOnce();
  });

  it("taps the pawl every 1.2 seconds as a sign of life", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    renderPass({ view: "waiting", email: "a@b.test", codeAt: Date.now() });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(3700);
    });
    expect(sign).toHaveBeenCalledTimes(3);
  });

  it("goes back to the name and email, with the email field focused, when it was the wrong address", async () => {
    await waiting();
    await userEvent.click(
      within(view("waiting")).getByRole("button", { name: /Wrong address/ }),
    );
    expect(view("register")).toBeVisible();
    await waitFor(() =>
      expect(within(view("register")).getByLabelText("Email")).toHaveFocus(),
    );
  });

  it("offers another link once the minute is up", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: false });
    renderPass({ view: "waiting", email: "a@b.test", codeAt: Date.now() });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(61_000);
    });
    const again = within(view("waiting")).getByRole("button", {
      name: /Send again/,
    });
    vi.useRealTimers();
    await userEvent.click(again);
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/verification/resend", {
        email: "a@b.test",
      }),
    );
  });
});

describe("the verify page", () => {
  it("tells the channel once the link has verified the email", async () => {
    const heard = vi.fn();
    const listener = new BroadcastChannel("pawl");
    listener.onmessage = (event: MessageEvent) => heard(event.data);
    window.history.replaceState(null, "", `/verify?token=${"t".repeat(43)}`);
    vi.mocked(api).mockResolvedValue({ ok: true, keptPassword: true });
    renderPass({ view: "verify" });
    await userEvent.click(
      within(view("verify")).getByRole("button", { name: "Verify" }),
    );
    await waitFor(() =>
      expect(heard).toHaveBeenCalledWith({ type: "verified" }),
    );
    expect(
      within(view("verify")).getByText("Email verified. You can now sign in."),
    ).toBeVisible();
    expect(view("verify")).toHaveTextContent("You can close this tab.");
    listener.close();
  });

  it("tells nothing when the link was not good", async () => {
    const heard = vi.fn();
    const listener = new BroadcastChannel("pawl");
    listener.onmessage = (event: MessageEvent) => heard(event.data);
    window.history.replaceState(null, "", `/verify?token=${"t".repeat(43)}`);
    vi.mocked(api).mockRejectedValue(
      new ApiError("Verification link is invalid or expired.", 400),
    );
    renderPass({ view: "verify" });
    await userEvent.click(
      within(view("verify")).getByRole("button", { name: "Verify" }),
    );
    await screen.findByText("Verification link is invalid or expired.");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(heard).not.toHaveBeenCalled();
    listener.close();
  });
});

describe("S11 · the human check", () => {
  function holdTag(): Element | null {
    return document.querySelector('[data-part="lockout"][data-word="HOLD"]');
  }

  it("hangs a HOLD tag while the check is up, then runs the pending step at once and lifts the tag", async () => {
    const asked = new ApiError(
      "Confirm you are human, then try again.",
      403,
      "challenge_required",
    );
    vi.mocked(startOtp).mockRejectedValueOnce(asked).mockResolvedValue();
    const challenge = lateOn("/api/challenge");
    renderPass({ view: "email", email: "a@b.test" });
    expect(holdTag()).toBeNull();
    await userEvent.click(go());
    await waitFor(() => expect(holdTag()).not.toBeNull());
    expect(hangTag).toHaveBeenCalledWith(holdTag());
    expect(hub()).toBe("HOLDCHECK");
    expect(
      document.querySelector('[data-detail="A"] [data-part="rack-tag"]'),
    ).toHaveTextContent("HOLD ON · HUMAN CHECK");
    expect(startOtp).toHaveBeenCalledTimes(1);
    await act(async () => {
      challenge.open({ ok: true, returnTo: "/" });
    });
    await waitFor(() => expect(startOtp).toHaveBeenCalledTimes(2));
    expect(dropTag).toHaveBeenCalledOnce();
    expect(vi.mocked(dropTag).mock.calls[0]![0].getAttribute("data-word")).toBe(
      "HOLD",
    );
    await waitFor(() => expect(view("code")).toBeVisible());
    expect(hub()).not.toContain("HOLD");
  });

  it("shows no tag when no check was asked", () => {
    renderPass({ view: "methods" });
    expect(holdTag()).toBeNull();
    expect(hangTag).not.toHaveBeenCalled();
  });
});

describe("X5 · add a passkey, once", () => {
  async function signInByCode(): Promise<void> {
    vi.mocked(verifyOtpCode).mockResolvedValue({
      authenticated: true,
      user: USER,
      needsSetup: false,
    });
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
  }

  it("is offered after a code sign-in, before the hand-off, with the camera dipping to B", async () => {
    await signInByCode();
    await waitFor(() => expect(view("offer")).toBeVisible());
    expect(
      within(view("offer")).getByRole("heading", {
        name: "Make it one touch.",
      }),
    ).toBeVisible();
    expect(departTo).not.toHaveBeenCalled();
    expect(engage).not.toHaveBeenCalled();
    expect(document.documentElement.dataset.framing).toBe("B");
    expect(hub()).toBe("SECTION+KEY");
    expect(runs.find((each) => each.el.matches("[data-world]"))).toBeDefined();
  });

  it("is offered after a password sign-in", async () => {
    renderPass({ view: "password" });
    await typePassword();
    await userEvent.click(go());
    await waitFor(() => expect(view("offer")).toBeVisible());
  });

  it("remembers Not now for thirty days, then hands off", async () => {
    await signInByCode();
    await waitFor(() => expect(view("offer")).toBeVisible());
    const now = Date.now();
    await userEvent.click(
      within(view("offer")).getByRole("button", { name: /Not now/ }),
    );
    const until = Number(localStorage.getItem(OFFER_KEY));
    expect(until).toBeGreaterThanOrEqual(now + 30 * 24 * 60 * 60 * 1000);
    expect(until).toBeLessThan(now + 30 * 24 * 60 * 60 * 1000 + 60_000);
    expect(departTo).toHaveBeenCalledExactlyOnceWith(RETURN_TO, 240);
    expect(engage).toHaveBeenCalledOnce();
    expect(view("engaged")).toBeVisible();
  });

  it("is offered after a code sign-in whose answer was lost but whose session is open", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(
      new ApiError("No connection. Try again.", 0, "offline"),
    );
    serve({ "/api/session": { authenticated: true, user: USER } });
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await waitFor(() => expect(view("offer")).toBeVisible());
    expect(departTo).not.toHaveBeenCalled();
  });

  it("is not offered after a new key's username is picked", async () => {
    serve({ "/api/account/setup": { ok: true, user: USER } });
    renderPass({ view: "welcome-key" }, { user: { ...USER, username: null } });
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(view("engaged")).toBeVisible());
    expect(view("offer")).not.toBeVisible();
    expect(departTo).toHaveBeenCalledExactlyOnceWith(RETURN_TO, 240);
  });

  it.each(["google", "github"])(
    "is not offered after a %s sign-in",
    async (provider) => {
      sessionStorage.setItem(
        "pawl.away",
        JSON.stringify({ provider, at: Date.now() }),
      );
      serve({ "/api/session": { authenticated: true, user: USER } });
      draw(<KeyPage siteName="Fixture" />);
      await waitFor(() => expect(view("engaged")).toBeVisible());
      expect(view("offer")).not.toBeVisible();
      expect(departTo).toHaveBeenCalledOnce();
    },
  );

  it("is not offered when an app asked the person to sign in again", async () => {
    flags.returnTo = `${RETURN_TO}&pawl_reauth=1.mac`;
    window.history.replaceState(
      null,
      "",
      `/?returnTo=${encodeURIComponent(flags.returnTo)}&reauth=1`,
    );
    await signInByCode();
    await waitFor(() => expect(departTo).toHaveBeenCalledOnce());
    expect(view("offer")).not.toBeVisible();
    expect(localStorage.getItem(OFFER_KEY)).toBeNull();
  });

  it("is not offered within thirty days of Not now", async () => {
    localStorage.setItem(
      OFFER_KEY,
      String(Date.now() + 5 * 24 * 60 * 60 * 1000),
    );
    await signInByCode();
    await waitFor(() => expect(view("engaged")).toBeVisible());
    expect(view("offer")).not.toBeVisible();
    expect(departTo).toHaveBeenCalledExactlyOnceWith(RETURN_TO, 240);
  });

  it("is offered again once the thirty days are over", async () => {
    localStorage.setItem(OFFER_KEY, String(Date.now() - 1000));
    await signInByCode();
    await waitFor(() => expect(view("offer")).toBeVisible());
  });

  it("is not offered after a passkey sign-in, even on a device never asked", async () => {
    vi.mocked(signInWithPasskey).mockResolvedValue({
      authenticated: true,
      user: USER,
      needsSetup: false,
    });
    renderPass({ view: "methods" });
    await userEvent.click(
      within(view("methods")).getByRole("button", { name: /passkey/ }),
    );
    await waitFor(() => expect(view("engaged")).toBeVisible());
    expect(view("offer")).not.toBeVisible();
    expect(localStorage.getItem(OFFER_KEY)).toBeNull();
  });

  it("registers through the passkey API, stamps KEY CUT, then engages", async () => {
    await signInByCode();
    await waitFor(() => expect(view("offer")).toBeVisible());
    await userEvent.click(
      within(view("offer")).getByRole("button", { name: /Add a passkey/ }),
    );
    await waitFor(() => expect(addPasskey).toHaveBeenCalledOnce());
    await waitFor(() => expect(stampIn).toHaveBeenCalledOnce());
    const stamp = view("offer").querySelector('[data-kind="key-cut"]');
    expect(stamp).not.toBeNull();
    expect(stamp).toHaveTextContent("KEY CUT");
    expect(departTo).toHaveBeenCalledExactlyOnceWith(RETURN_TO, 240);
    expect(engage).not.toHaveBeenCalled();
    act(() => ran("stamp").at(-1)!.fake.finish());
    expect(engage).toHaveBeenCalledOnce();
    expect(departTo).toHaveBeenCalledOnce();
    expect(Number(localStorage.getItem(OFFER_KEY))).toBeGreaterThan(
      Date.now() + 29 * 24 * 60 * 60 * 1000,
    );
  });

  it("goes on to the hand-off even when the stamp never reports that it landed", async () => {
    await signInByCode();
    await waitFor(() => expect(view("offer")).toBeVisible());
    await userEvent.click(
      within(view("offer")).getByRole("button", { name: /Add a passkey/ }),
    );
    await waitFor(() => expect(stampIn).toHaveBeenCalledOnce());
    expect(engage).not.toHaveBeenCalled();
    await waitFor(() => expect(engage).toHaveBeenCalledOnce());
    expect(view("engaged")).toBeVisible();
    expect(departTo).toHaveBeenCalledExactlyOnceWith(RETURN_TO, 240);
  });

  it("goes to the key after the stamp when no app is waiting, and starts no navigation", async () => {
    flags.returnTo = null;
    await signInByCode();
    await waitFor(() => expect(view("offer")).toBeVisible());
    await userEvent.click(
      within(view("offer")).getByRole("button", { name: /Add a passkey/ }),
    );
    await waitFor(() => expect(stampIn).toHaveBeenCalledOnce());
    expect(view("offer")).toBeVisible();
    act(() => ran("stamp").at(-1)!.fake.finish());
    await waitFor(() => expect(view("profile")).toBeVisible());
    expect(departTo).not.toHaveBeenCalled();
  });

  it("lists the passkey it made when Security is opened afterwards", async () => {
    flags.returnTo = null;
    const held: {
      id: string;
      name: string;
      createdAt: string;
      lastUsedAt: null;
    }[] = [];
    serve({ "/api/passkeys": () => ({ passkeys: [...held] }) });
    vi.mocked(addPasskey).mockImplementation(async () => {
      held.push({
        id: "k1",
        name: "Laptop",
        createdAt: "2026-12-01T00:00:00.000Z",
        lastUsedAt: null,
      });
    });
    await signInByCode();
    await waitFor(() => expect(view("offer")).toBeVisible());
    await userEvent.click(
      within(view("offer")).getByRole("button", { name: /Add a passkey/ }),
    );
    await waitFor(() => expect(stampIn).toHaveBeenCalledOnce());
    act(() => ran("stamp").at(-1)!.fake.finish());
    await waitFor(() => expect(view("profile")).toBeVisible());
    await userEvent.click(screen.getByRole("tab", { name: "04 SECURITY" }));
    expect(
      await within(view("security")).findByText("Passkey · Laptop"),
    ).toBeVisible();
  });

  it("says what went wrong and stays when the passkey could not be made, never handing off", async () => {
    vi.mocked(addPasskey).mockRejectedValue(
      new ApiError("This passkey is already registered.", 409),
    );
    await signInByCode();
    await waitFor(() => expect(view("offer")).toBeVisible());
    await userEvent.click(
      within(view("offer")).getByRole("button", { name: /Add a passkey/ }),
    );
    expect(
      await within(view("offer")).findByText(
        "This passkey is already registered.",
      ),
    ).toBeVisible();
    expect(departTo).not.toHaveBeenCalled();
    expect(
      within(view("offer")).getByRole("button", { name: /Not now/ }),
    ).toBeVisible();
  });

  it("treats a cancelled sheet as a choice, not a fault", async () => {
    const cancelled = new Error("cancelled");
    cancelled.name = "NotAllowedError";
    vi.mocked(addPasskey).mockRejectedValue(cancelled);
    await signInByCode();
    await waitFor(() => expect(view("offer")).toBeVisible());
    await userEvent.click(
      within(view("offer")).getByRole("button", { name: /Add a passkey/ }),
    );
    await waitFor(() => expect(addPasskey).toHaveBeenCalled());
    expect(view("offer").querySelector("[data-say]")).toBeEmptyDOMElement();
    expect(departTo).not.toHaveBeenCalled();
  });

  it("without an app waiting, goes on to the key after Not now", async () => {
    flags.returnTo = null;
    await signInByCode();
    await waitFor(() => expect(view("offer")).toBeVisible());
    await userEvent.click(
      within(view("offer")).getByRole("button", { name: /Not now/ }),
    );
    await waitFor(() => expect(view("profile")).toBeVisible());
  });

  it("is never offered to a person who still has to pick a username", async () => {
    vi.mocked(verifyOtpCode).mockResolvedValue({
      authenticated: true,
      user: { ...USER, username: null },
      needsSetup: true,
    });
    renderPass({ view: "code", email: "a@b.test" });
    await userEvent.keyboard("123456");
    await waitFor(() => expect(view("welcome")).toBeVisible());
  });
});
