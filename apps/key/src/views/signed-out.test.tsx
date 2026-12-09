import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../api";
import { departTo } from "../depart";
import { api } from "../helpers";
import { startOtp, verifyOtpCode } from "../otp";
import { renderPass } from "../test-kit";

vi.mock("../otp", async (actual) => ({
  ...(await actual<typeof import("../otp")>()),
  startOtp: vi.fn(),
  verifyOtpCode: vi.fn(),
}));

vi.mock("../depart", async (actual) => ({
  ...(await actual<typeof import("../depart")>()),
  departTo: vi.fn(),
}));

vi.mock("../helpers", async (actual) => ({
  ...(await actual<typeof import("../helpers")>()),
  api: vi.fn(),
  returnTo: "https://example.test/auth/signin?returnTo=%2F&prompt=none",
}));

function go(): Promise<void> {
  return userEvent.click(
    document.querySelector<HTMLButtonElement>("button[form='screen-form']")!,
  );
}

function view(name: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-view-panel='${name}']`)!;
}

const USER = {
  id: "u1",
  email: "a@b.test",
  username: "ana_01",
  role: "USER" as const,
};

beforeEach(() => {
  vi.mocked(startOtp).mockReset();
  vi.mocked(verifyOtpCode).mockReset();
  vi.mocked(departTo).mockReset();
  vi.mocked(api).mockReset().mockResolvedValue({ ok: true });
});

describe("signing in", () => {
  it("offers the ways in, and the email code is one of them", async () => {
    renderPass(
      { view: "methods" },
      { providers: { google: true, github: false } },
    );
    expect(
      screen.getByRole("button", { name: /Continue with Google/ }),
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("button", { name: /Email me a code/ }),
    );
    expect(within(view("email")).getByLabelText("Email")).toBeVisible();
  });

  it("sends the code, then typed digits fill the cells and the sixth one checks them", async () => {
    vi.mocked(startOtp).mockResolvedValue();
    let accept: (
      verified: Awaited<ReturnType<typeof verifyOtpCode>>,
    ) => void = () => undefined;
    vi.mocked(verifyOtpCode).mockReturnValue(
      new Promise((resolve) => {
        accept = resolve;
      }),
    );
    renderPass({ view: "email" });
    await userEvent.type(
      within(view("email")).getByLabelText("Email"),
      "a@b.test",
    );
    await userEvent.keyboard("{Enter}");
    expect(await screen.findByText(/Key in the six digits/)).toBeVisible();
    await userEvent.keyboard("123456");
    expect(
      [...view("code").querySelectorAll("input")].map((cell) => cell.value),
    ).toEqual(["1", "2", "3", "4", "5", "6"]);
    expect(verifyOtpCode).toHaveBeenCalledExactlyOnceWith("a@b.test", "123456");
    accept({ authenticated: true, user: USER, needsSetup: false });
    await waitFor(() => expect(departTo).toHaveBeenCalledOnce());
    expect(departTo).toHaveBeenCalledWith(
      "https://example.test/auth/signin?returnTo=%2F&prompt=none",
      240,
    );
  });

  it("cannot tell whether a code went through when its answer never came", async () => {
    vi.mocked(verifyOtpCode).mockRejectedValue(
      new ApiError("No connection. Try again.", 0, "offline"),
    );
    vi.mocked(api).mockResolvedValue({ authenticated: false });
    renderPass({ view: "code", email: "a@b.test", digits: "123456" });
    expect(
      await within(view("code")).findByText(/could not tell/),
    ).toBeVisible();
    expect(
      document.querySelector("button[form='screen-form']"),
    ).toHaveTextContent("Check code");
  });

  it("says how many tries are left after a wrong code, and keeps the code in its cells until they fade", async () => {
    const { OtpVerifyError } = await import("../otp");
    const { ApiError } = await import("../api");
    vi.mocked(verifyOtpCode).mockRejectedValue(
      new OtpVerifyError(
        new ApiError("Wrong code.", 401, "invalid_code", {
          attemptsLeft: 2,
          attemptsAllowed: 3,
          restSeconds: 900,
        }),
        2,
      ),
    );
    const { container } = renderPass({
      view: "code",
      email: "a@b.test",
      digits: "123456",
    });
    expect(
      await screen.findByText(
        "That code did not match. Two more tries, then this address rests for 15 minutes.",
      ),
    ).toBeVisible();
    expect(
      [
        ...container.querySelectorAll<HTMLInputElement>("[data-part='cell']"),
      ].map((cell) => cell.value),
    ).toEqual(["1", "2", "3", "4", "5", "6"]);
  });

  it("splits registering into who you are, then your key", async () => {
    renderPass({ view: "register" });
    const first = within(view("register"));
    expect(first.getByLabelText("Username")).toBeVisible();
    expect(first.queryByLabelText("Password")).toBeNull();
    await userEvent.type(first.getByLabelText("Username"), "ana_01");
    await userEvent.type(first.getByLabelText("Email"), "ana@b.test");
    await go();
    expect(
      within(view("register-key")).getByLabelText("Password"),
    ).toBeVisible();
  });

  it("links NOTE 1 to the notes: the camera goes to N with the wheel and hub where they were, and Esc brings the password back", async () => {
    renderPass({ view: "register-key" });
    const key = within(view("register-key"));
    await userEvent.type(key.getByLabelText("Password"), "abc");
    const hub = document.querySelector("[data-part='hub']")?.textContent;
    await userEvent.click(screen.getByRole("button", { name: "NOTE 1" }));
    expect(document.documentElement.dataset.framing).toBe("N");
    expect(within(view("note")).getByText("NOTE 1")).toBeVisible();
    expect(view("note")).toHaveTextContent("hashed on this device");
    expect(document.querySelector("[data-part='hub']")?.textContent).toBe(hub);
    await userEvent.keyboard("{Escape}");
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(view("register-key")).toBeVisible();
    expect(key.getByLabelText("Password")).toHaveValue("abc");
  });

  it("never creates an account with a password shorter than twelve characters", async () => {
    renderPass({ view: "register-key" });
    const key = within(view("register-key"));
    await userEvent.type(key.getByLabelText("Password"), "abc");
    await go();
    expect(api).not.toHaveBeenCalledWith("/api/register", expect.anything());
    expect(within(view("register-key")).getByRole("alert")).toHaveTextContent(
      "Use at least 12 characters.",
    );
  });

  it("never sets an empty or short new password on reset", async () => {
    window.history.replaceState(null, "", "/reset?token=t0ken");
    renderPass({ view: "reset" });
    await go();
    await userEvent.type(
      within(view("reset")).getByLabelText("New password"),
      "short",
    );
    await go();
    expect(within(view("reset")).getByRole("alert")).toHaveTextContent(
      "Use at least 12 characters.",
    );
    expect(api).not.toHaveBeenCalledWith(
      "/api/password/reset",
      expect.anything(),
    );
    window.history.replaceState(null, "", "/");
  });

  it("takes an optional password only when it is long enough", async () => {
    vi.mocked(api).mockResolvedValue({ providers: ["google"] });
    renderPass({ view: "welcome-key" }, { user: { ...USER, username: null } });
    const key = within(view("welcome-key"));
    await userEvent.type(key.getByLabelText("Password (optional)"), "abc");
    await userEvent.type(key.getByLabelText("Confirm password"), "abc");
    await go();
    expect(within(view("welcome-key")).getByRole("alert")).toHaveTextContent(
      "Use at least 12 characters.",
    );
    expect(api).not.toHaveBeenCalledWith(
      "/api/account/setup",
      expect.anything(),
    );
  });

  it("leaves no address or password behind on the password step once it is left", async () => {
    renderPass({ view: "password" });
    const step = within(view("password"));
    await userEvent.type(step.getByLabelText("Email"), "ana@b.test");
    await userEvent.type(step.getByLabelText("Password"), "a secret phrase");
    await userEvent.click(step.getByRole("button", { name: "‹ Ways in" }));
    await userEvent.click(
      within(view("methods")).getByRole("button", { name: /Use a password/ }),
    );
    expect(within(view("password")).getByLabelText("Email")).toHaveValue("");
    expect(within(view("password")).getByLabelText("Password")).toHaveValue("");
  });

  it("walks one step back on Escape, even from the code and from inside a field", async () => {
    renderPass({ view: "code", email: "a@b.test", digits: "123" });
    await userEvent.keyboard("{Escape}");
    expect(within(view("email")).getByLabelText("Email")).toBeVisible();
    await userEvent.click(within(view("email")).getByLabelText("Email"));
    await userEvent.keyboard("{Escape}");
    expect(view("methods")).toBeVisible();
  });

  it("offers to skip the optional password after a username is picked", async () => {
    vi.mocked(api).mockResolvedValue({ ok: true, user: USER });
    renderPass({ view: "welcome-key" }, { user: { ...USER, username: null } });
    await userEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(departTo).toHaveBeenCalledOnce();
  });

  it("offers Check code only once all six digits are in, and Backspace walks the code back", async () => {
    const { container } = renderPass({
      view: "code",
      email: "a@b.test",
      digits: "12",
    });
    expect(container.querySelector("button[form='screen-form']")).toBeNull();
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}");
    expect(within(view("email")).getByLabelText("Email")).toBeVisible();
    expect(within(view("email")).getByLabelText("Email")).toHaveValue(
      "a@b.test",
    );
  });
});
