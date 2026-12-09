import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiFetch } from "../api";
import { api } from "../helpers";
import { renderPass } from "../test-kit";

vi.mock("@marsidev/react-turnstile", () => ({
  Turnstile: (props: { onSuccess: (token: string) => void }) => {
    useEffect(() => {
      props.onSuccess("human-token");
    }, []);
    return null;
  },
}));

vi.mock("@pawl/crypto", () => ({
  createPasswordCredential: vi.fn(async () => ({
    salt: "s".repeat(16),
    authVerifier: "v".repeat(43),
  })),
  deriveAuthVerifier: vi.fn(async () => "verifier"),
}));

vi.mock("../helpers", async (actual) => ({
  ...(await actual<typeof import("../helpers")>()),
  api: vi.fn(),
}));

vi.mock("../api", async (actual) => ({
  ...(await actual<typeof import("../api")>()),
  apiFetch: vi.fn(),
}));

const USER = {
  id: "u1",
  email: "ana@b.test",
  username: "ana_01",
  role: "USER" as const,
};

const REVOKE_ALL = "/api/sessions/revoke-all";
const ELSEWHERE = "Signed out everywhere else.";
const START = "/api/confirm/otp/start";
const VERIFY = "/api/confirm/otp/verify";

const unconfirmed = () =>
  new ApiError("Confirm it is you to go on.", 409, "confirmation_required");

let confirmed: boolean;

function go(): Promise<void> {
  return userEvent.click(
    document.querySelector<HTMLButtonElement>("button[form='screen-form']")!,
  );
}

function revoked() {
  return vi.mocked(api).mock.calls.filter(([path]) => path === REVOKE_ALL);
}

function revokes(): number {
  return revoked().length;
}

function others(path: string): unknown {
  if (path === "/api/challenge") return { ok: true, returnTo: "/" };
  if (path === "/api/account") return { user: USER, providers: ["password"] };
  if (path === "/api/sessions") return { sessions: [] };
  if (path === "/api/account/grants") return { grants: [] };
  return { ok: true };
}

function serve(verify?: () => Promise<unknown>): void {
  confirmed = false;
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path === REVOKE_ALL && !confirmed) throw unconfirmed();
    return others(path);
  });
  vi.mocked(apiFetch).mockImplementation(async (path: string) => {
    if (path === VERIFY) {
      if (verify) return verify();
      confirmed = true;
    }
    return { ok: true };
  });
}

async function codeShown(): Promise<void> {
  await waitFor(() =>
    expect(
      within(
        document.querySelector<HTMLElement>("[data-view-panel='code']")!,
      ).getByText(/Sent to/),
    ).toBeVisible(),
  );
}

async function startOver(digit: string): Promise<void> {
  await userEvent.type(
    document.querySelectorAll<HTMLInputElement>("[data-part='cell']")[5]!,
    digit,
    { initialSelectionStart: 0, initialSelectionEnd: 1 },
  );
}

async function byEmail(): Promise<void> {
  await userEvent.click(
    await screen.findByRole("button", { name: "Email me a code" }),
  );
}

async function ask(): Promise<void> {
  renderPass({ view: "devices" }, { user: USER });
  await userEvent.click(
    screen.getByRole("button", { name: "Sign out everywhere else" }),
  );
  await byEmail();
}

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(apiFetch).mockReset();
});

describe("the safety catch in the account", () => {
  it("asks for an emailed code on a 409, then repeats the action once it is right", async () => {
    serve();
    await ask();
    await codeShown();
    expect(screen.getByText("Confirm it is you")).toBeVisible();
    expect(
      [
        ...document.querySelectorAll<HTMLInputElement>("[data-part='cell']"),
      ].map((cell) => cell.value),
    ).toEqual(["", "", "", "", "", ""]);
    expect(apiFetch).toHaveBeenCalledWith(START, {
      method: "POST",
      body: "{}",
    });
    await userEvent.keyboard("123456");
    expect(await screen.findByText(ELSEWHERE)).toBeVisible();
    expect(apiFetch).toHaveBeenCalledWith(VERIFY, {
      method: "POST",
      body: JSON.stringify({ code: "123456" }),
    });
    expect(revokes()).toBe(2);
    expect(revoked()[1]).toEqual(revoked()[0]);
    expect(revoked()[0]).toEqual([REVOKE_ALL, { keepCurrent: true }]);
  });

  it("starts the cooldown dial when the code is asked for, as a sign-in does", async () => {
    const animate = vi.spyOn(Element.prototype, "animate");
    serve();
    await ask();
    await codeShown();
    const needle = document.querySelector('[data-part="needle"]');
    expect(needle).not.toBeNull();
    expect(animate.mock.contexts).toContain(needle);
    animate.mockRestore();
  });

  it("goes back to where it was, without a word or a retry, when the person cancels", async () => {
    serve();
    await ask();
    await codeShown();
    await userEvent.keyboard("{Escape}");
    expect(
      await screen.findByRole("heading", { name: "Devices." }),
    ).toBeVisible();
    expect(screen.queryByRole("alert")?.textContent ?? "").toBe("");
    expect(revokes()).toBe(1);
    expect(apiFetch).not.toHaveBeenCalledWith(VERIFY, expect.anything());
  });

  it("says how many tries are left on a wrong code and stays on the code", async () => {
    serve(async () => {
      throw new ApiError("That code is incorrect.", 401, "invalid_code", {
        attemptsLeft: 2,
        attemptsAllowed: 3,
        restSeconds: 900,
      });
    });
    await ask();
    await codeShown();
    await userEvent.keyboard("000000");
    expect(
      await screen.findByText(
        "That code did not match. Two more tries, then this address rests for 15 minutes.",
      ),
    ).toBeVisible();
    expect(revokes()).toBe(1);
  });

  it("returns with the reason, and does not retry, after three wrong codes", async () => {
    let wrong = 0;
    serve(async () => {
      wrong += 1;
      if (wrong === 3) {
        throw new ApiError(
          "Too many wrong codes. Codes for this address work again in 15 minutes.",
          429,
          "code_rested",
          { retryAfter: 900 },
        );
      }
      throw new ApiError("That code is incorrect.", 401, "invalid_code", {
        attemptsLeft: 3 - wrong,
        attemptsAllowed: 3,
      });
    });
    await ask();
    await codeShown();
    await userEvent.keyboard("000000");
    await screen.findByText(/SLIPPED · TRY 1 OF 3/);
    await startOver("1");
    await userEvent.keyboard("11111");
    await screen.findByText(/SLIPPED · TRY 2 OF 3/);
    await startOver("2");
    await userEvent.keyboard("22222");
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Too many wrong codes. Codes for this address work again in 15 minutes",
      ),
    );
    expect(screen.getByRole("heading", { name: "Devices." })).toBeVisible();
    expect(revokes()).toBe(1);
  });

  it("returns with the reason, and does not retry, when the address already rests", async () => {
    serve(async () => {
      throw new ApiError(
        "Too many wrong codes. Codes for this address work again in 9 minutes.",
        429,
        "code_rested",
        { retryAfter: 540 },
      );
    });
    await ask();
    await codeShown();
    await userEvent.keyboard("000000");
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Too many wrong codes. Codes for this address work again in 9 minutes",
      ),
    );
    expect(screen.getByRole("heading", { name: "Devices." })).toBeVisible();
    expect(
      document.querySelector('[data-cell="session"] [data-value]'),
    ).toHaveTextContent("LOCKED 9 MIN");
    expect(revokes()).toBe(1);
  });

  it("carries the rest into the title block when sending the code is refused because the address already rests", async () => {
    serve();
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === START) {
        throw new ApiError(
          "Too many wrong codes. Codes for this address work again in 9 minutes.",
          429,
          "code_rested",
          { retryAfter: 540 },
        );
      }
      return { ok: true };
    });
    await ask();
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Too many wrong codes. Codes for this address work again in 9 minutes",
      ),
    );
    expect(screen.getByRole("heading", { name: "Devices." })).toBeVisible();
    expect(
      document.querySelector('[data-cell="session"] [data-value]'),
    ).toHaveTextContent("LOCKED 9 MIN");
    expect(revokes()).toBe(1);
  });

  it("stays where it was and says why when the code could not be sent", async () => {
    serve();
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === START) {
        throw new ApiError(
          "Too many requests. Try again later.",
          429,
          "rate_limited",
        );
      }
      return { ok: true };
    });
    await ask();
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Too many requests. Try again later",
      ),
    );
    expect(screen.getByRole("heading", { name: "Devices." })).toBeVisible();
    expect(revokes()).toBe(1);
  });

  it("confirms and repeats an account deletion too", async () => {
    let deleted = 0;
    let verified = false;
    const sent: unknown[] = [];
    vi.mocked(apiFetch).mockImplementation(async (path: string, init) => {
      if (path === "/api/account") {
        sent.push([path, init]);
        deleted += 1;
        if (!verified) throw unconfirmed();
      }
      if (path === VERIFY) verified = true;
      return { ok: true };
    });
    vi.mocked(api).mockImplementation(async (path: string) => others(path));
    renderPass({ view: "delete" }, { user: USER });
    await userEvent.type(
      screen.getByLabelText("TYPE ana_01 TO CONFIRM"),
      USER.username,
    );
    await userEvent.click(
      screen.getByRole("button", { name: /^Delete for good/ }),
    );
    await byEmail();
    await codeShown();
    await userEvent.keyboard("123456");
    expect(
      await screen.findByRole("heading", { name: "This key is gone." }),
    ).toBeVisible();
    expect(deleted).toBe(2);
    expect(sent[1]).toEqual(sent[0]);
    expect(sent[0]).toEqual([
      "/api/account",
      {
        method: "DELETE",
        body: JSON.stringify({
          confirmEmail: "ana@b.test",
          confirmUsername: "ana_01",
        }),
      },
    ]);
  });

  it("shows the human check, instead of a dead end, when sending the code needs one", async () => {
    serve();
    let asked = false;
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === START && !asked) {
        asked = true;
        throw new ApiError(
          "Confirm you are human, then try again.",
          403,
          "challenge_required",
        );
      }
      if (path === VERIFY) confirmed = true;
      return { ok: true };
    });
    await ask();
    await codeShown();
    await userEvent.keyboard("123456");
    expect(await screen.findByText(ELSEWHERE)).toBeVisible();
    expect(api).toHaveBeenCalledWith("/api/challenge", {
      token: "human-token",
      scope: "basic",
      returnTo: undefined,
    });
    expect(
      vi.mocked(apiFetch).mock.calls.filter(([path]) => path === START),
    ).toHaveLength(2);
    expect(revokes()).toBe(2);
  });

  it("follows an ended session when the code is checked, instead of locking the code", async () => {
    serve(async () => {
      throw new ApiError("Sign in first.", 401, "unauthorized");
    });
    await ask();
    await codeShown();
    await userEvent.keyboard("123456");
    expect(
      await screen.findByRole("heading", { name: "Your session ended." }),
    ).toBeVisible();
    expect(screen.getByText(/land back on Devices/)).toBeVisible();
    expect(revokes()).toBe(1);
  });

  it("follows an ended session when the code could not be sent", async () => {
    serve();
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === START)
        throw new ApiError("Sign in first.", 401, "unauthorized");
      return { ok: true };
    });
    await ask();
    expect(
      await screen.findByRole("heading", { name: "Your session ended." }),
    ).toBeVisible();
    expect(revokes()).toBe(1);
  });

  it("leaves the welcome step as it was, free to try again, when the person cancels", async () => {
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path === "/api/account/setup") throw unconfirmed();
      return others(path);
    });
    vi.mocked(apiFetch).mockResolvedValue({ ok: true });
    renderPass({ view: "welcome-key" }, { user: { ...USER, username: null } });
    const key = document.querySelector<HTMLElement>(
      "[data-view-panel='welcome-key']",
    )!;
    await userEvent.type(
      key.querySelector<HTMLInputElement>("#welcome-password")!,
      "a long enough password",
    );
    await userEvent.type(
      key.querySelector<HTMLInputElement>("#welcome-confirm")!,
      "a long enough password",
    );
    await go();
    await byEmail();
    await codeShown();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(key).toBeVisible());
    expect(screen.queryByRole("alert")?.textContent ?? "").toBe("");
    expect(screen.getByRole("button", { name: "Skip" })).toBeEnabled();
  });

  it("tells the welcome step's person what is left to do in words of the account", async () => {
    serve();
    renderPass({ view: "welcome" }, { user: { ...USER, username: null } });
    expect(
      screen.getByText(/One last step before your account is ready\./),
    ).toBeVisible();
  });

  it("says the session ended, in those words, when the welcome step is refused for it", async () => {
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path === "/api/account/setup") {
        throw new ApiError("Sign in first.", 401, "unauthorized");
      }
      return others(path);
    });
    renderPass({ view: "welcome-key" }, { user: { ...USER, username: null } });
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(
      await screen.findByText("Your session ended. Sign in to go on."),
    ).toBeVisible();
  });

  it("confirms the welcome step's password when it is asked for late", async () => {
    let verified = false;
    let setups = 0;
    vi.mocked(api).mockImplementation(async (path: string, body) => {
      if (path === "/api/account/setup") {
        setups += 1;
        if (!verified) throw unconfirmed();
        return { ok: true, user: { ...USER, ...(body as object) } };
      }
      return others(path);
    });
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === VERIFY) verified = true;
      return { ok: true };
    });
    renderPass({ view: "welcome-key" }, { user: { ...USER, username: null } });
    const key = document.querySelector<HTMLElement>(
      "[data-view-panel='welcome-key']",
    )!;
    await userEvent.type(
      key.querySelector<HTMLInputElement>("#welcome-password")!,
      "a long enough password",
    );
    await userEvent.type(
      key.querySelector<HTMLInputElement>("#welcome-confirm")!,
      "a long enough password",
    );
    await go();
    await byEmail();
    await codeShown();
    await userEvent.keyboard("123456");
    await waitFor(() => expect(setups).toBe(2));
    expect(apiFetch).toHaveBeenCalledWith(VERIFY, {
      method: "POST",
      body: JSON.stringify({ code: "123456" }),
    });
  });
});
