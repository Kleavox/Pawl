import { screen, waitFor } from "@testing-library/react";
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

function revokes(): number {
  return vi.mocked(api).mock.calls.filter(([path]) => path === REVOKE_ALL)
    .length;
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
  await waitFor(() => expect(screen.getByText(/Sent to/)).toBeVisible());
}

async function ask(): Promise<void> {
  renderPass({ view: "security" }, { user: USER });
  await userEvent.click(
    screen.getByRole("button", { name: "Sign out everywhere" }),
  );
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
    expect(screen.getByText("CONFIRM CODE 0/6")).toBeVisible();
    expect(apiFetch).toHaveBeenCalledWith(START, {
      method: "POST",
      body: "{}",
    });
    await userEvent.keyboard("123456");
    await go();
    expect(
      await screen.findByRole("heading", { name: /Sign in to Fixture/ }),
    ).toBeVisible();
    expect(apiFetch).toHaveBeenCalledWith(VERIFY, {
      method: "POST",
      body: JSON.stringify({ code: "123456" }),
    });
    expect(revokes()).toBe(2);
  });

  it("goes back to where it was, without a word or a retry, when the person cancels", async () => {
    serve();
    await ask();
    await codeShown();
    await userEvent.keyboard("{Escape}");
    expect(
      await screen.findByRole("heading", { name: "Security" }),
    ).toBeVisible();
    expect(screen.queryByRole("alert")?.textContent ?? "").toBe("");
    expect(revokes()).toBe(1);
    expect(apiFetch).not.toHaveBeenCalledWith(VERIFY, expect.anything());
  });

  it("says how many tries are left on a wrong code and stays on the code", async () => {
    serve(async () => {
      throw new ApiError("That code is incorrect.", 401, "invalid_code", {
        attemptsLeft: 4,
      });
    });
    await ask();
    await codeShown();
    await userEvent.keyboard("000000");
    await go();
    expect(
      await screen.findByText("That code was not right. 4 tries left."),
    ).toBeVisible();
    expect(revokes()).toBe(1);
  });

  it("returns with the reason, and does not retry, when the code is spent", async () => {
    serve(async () => {
      throw new ApiError(
        "Too many incorrect attempts.",
        401,
        "too_many_attempts",
      );
    });
    await ask();
    await codeShown();
    await userEvent.keyboard("000000");
    await go();
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Too many incorrect attempts",
      ),
    );
    expect(screen.getByRole("heading", { name: "Security" })).toBeVisible();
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
    expect(screen.getByRole("heading", { name: "Security" })).toBeVisible();
    expect(revokes()).toBe(1);
  });

  it("confirms and repeats an account deletion too", async () => {
    let deleted = 0;
    let verified = false;
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/api/account") {
        deleted += 1;
        if (!verified) throw unconfirmed();
      }
      if (path === VERIFY) verified = true;
      return { ok: true };
    });
    vi.mocked(api).mockImplementation(async (path: string) => others(path));
    renderPass({ view: "delete" }, { user: USER });
    await userEvent.type(
      screen.getByLabelText("Email", { selector: "#confirm-delete-email" }),
      USER.email,
    );
    await go();
    await codeShown();
    await userEvent.keyboard("123456");
    await go();
    expect(
      await screen.findByRole("heading", { name: /Sign in to Fixture/ }),
    ).toBeVisible();
    expect(deleted).toBe(2);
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
    await go();
    expect(
      await screen.findByRole("heading", { name: /Sign in to Fixture/ }),
    ).toBeVisible();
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

  it("follows an ended pass when the code is checked, instead of locking the code", async () => {
    serve(async () => {
      throw new ApiError("Sign in first.", 401, "unauthorized");
    });
    await ask();
    await codeShown();
    await userEvent.keyboard("123456");
    await go();
    expect(
      await screen.findByText("Your pass ended. Sign in to go on."),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { name: /Sign in to Fixture/ }),
    ).toBeVisible();
    expect(revokes()).toBe(1);
  });

  it("follows an ended pass when the code could not be sent", async () => {
    serve();
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === START)
        throw new ApiError("Sign in first.", 401, "unauthorized");
      return { ok: true };
    });
    await ask();
    expect(
      await screen.findByText("Your pass ended. Sign in to go on."),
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
    await codeShown();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(key).toBeVisible());
    expect(screen.queryByRole("alert")?.textContent ?? "").toBe("");
    expect(screen.getByRole("button", { name: "Skip" })).toBeEnabled();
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
    await codeShown();
    await userEvent.keyboard("123456");
    await go();
    await waitFor(() => expect(setups).toBe(2));
    expect(apiFetch).toHaveBeenCalledWith(VERIFY, {
      method: "POST",
      body: JSON.stringify({ code: "123456" }),
    });
  });
});
