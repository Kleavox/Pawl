import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "../api";
import { departTo } from "../depart";
import { api, redirectToFreshChallenge } from "../helpers";
import {
  addPasskey,
  autofillAvailable,
  passkeysAvailable,
  signInWithPasskey,
  stopPasskeyPrompt,
} from "../passkeys";
import { renderPass } from "../test-kit";

vi.mock("@marsidev/react-turnstile", () => ({
  Turnstile: (props: { onSuccess: (token: string) => void }) => {
    useEffect(() => {
      props.onSuccess("human-token");
    }, []);
    return null;
  },
}));

vi.mock("../passkeys", async (actual) => ({
  ...(await actual<typeof import("../passkeys")>()),
  addPasskey: vi.fn(),
  autofillAvailable: vi.fn(),
  passkeysAvailable: vi.fn(),
  signInWithPasskey: vi.fn(),
  stopPasskeyPrompt: vi.fn(),
}));

vi.mock("../depart", async (actual) => ({
  ...(await actual<typeof import("../depart")>()),
  departTo: vi.fn(),
}));

vi.mock("../helpers", async (actual) => ({
  ...(await actual<typeof import("../helpers")>()),
  api: vi.fn(),
  returnTo: "https://example.test/auth/signin?returnTo=%2F&prompt=none",
  redirectToFreshChallenge: vi.fn(),
}));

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

function view(name: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-view-panel='${name}']`)!;
}

function pressPasskey(): Promise<void> {
  return userEvent.click(
    within(view("methods")).getByRole("button", { name: /Use a passkey/ }),
  );
}

function named(name: string, error: boolean): Error {
  const cause = new Error(error ? "The browser said no." : "cancelled");
  cause.name = name;
  return cause;
}

beforeEach(() => {
  vi.mocked(addPasskey).mockReset();
  vi.mocked(autofillAvailable).mockReset().mockResolvedValue(false);
  vi.mocked(passkeysAvailable).mockReset().mockReturnValue(true);
  vi.mocked(signInWithPasskey).mockReset();
  vi.mocked(stopPasskeyPrompt).mockReset();
  vi.mocked(departTo).mockReset();
  vi.mocked(api).mockReset().mockResolvedValue({ ok: true, providers: [] });
  vi.mocked(redirectToFreshChallenge).mockReset();
});

describe("signing in with a passkey", () => {
  it("is the first way in", () => {
    renderPass({ view: "methods" });
    const choices = within(view("methods")).getAllByRole("button", {
      name: /Use a passkey|Email me a code|Use a password/,
    });
    expect(choices[0]).toHaveAccessibleName(/Use a passkey/);
  });

  it("signs in and moves on", async () => {
    vi.mocked(signInWithPasskey).mockResolvedValue(SIGNED_IN);
    renderPass({ view: "methods" });
    await userEvent.click(
      within(view("methods")).getByRole("button", { name: /Use a passkey/ }),
    );
    await waitFor(() => expect(departTo).toHaveBeenCalledOnce());
    expect(signInWithPasskey).toHaveBeenCalledWith(false, expect.any(Function));
  });

  it("asks a new account for its username", async () => {
    vi.mocked(signInWithPasskey).mockResolvedValue({
      ...SIGNED_IN,
      user: { ...USER, username: null },
      needsSetup: true,
    });
    renderPass({ view: "methods" });
    await pressPasskey();
    expect(
      await within(view("welcome")).findByLabelText("Username"),
    ).toBeVisible();
    expect(departTo).not.toHaveBeenCalled();
  });

  it("says so, without an error, when the person dismisses the prompt", async () => {
    vi.mocked(signInWithPasskey).mockRejectedValue(
      named("NotAllowedError", true),
    );
    renderPass({ view: "methods" });
    await pressPasskey();
    expect(await screen.findByText("No passkey used.")).toBeVisible();
    expect(departTo).not.toHaveBeenCalled();
    expect(
      within(view("passkey-off")).getByRole("button", {
        name: /Try the passkey again/,
      }),
    ).not.toHaveAttribute("aria-disabled", "true");
    expect(screen.queryByRole("alert")?.textContent ?? "").toBe("");
  });

  it("shows the server's refusal", async () => {
    vi.mocked(signInWithPasskey).mockRejectedValue(
      new ApiError(
        "That passkey could not be verified.",
        401,
        "invalid_passkey",
      ),
    );
    renderPass({ view: "methods" });
    await pressPasskey();
    expect(
      await screen.findByText("That passkey could not be verified."),
    ).toBeVisible();
    expect(departTo).not.toHaveBeenCalled();
  });

  it("goes to the human check when the guard asks for it", async () => {
    vi.mocked(signInWithPasskey).mockRejectedValue(
      new ApiError("Confirm you are human.", 403, "challenge_required"),
    );
    renderPass({ view: "methods" });
    await pressPasskey();
    await waitFor(() =>
      expect(redirectToFreshChallenge).toHaveBeenCalledOnce(),
    );
  });

  it("tells a browser without passkeys, and does not ask the server", async () => {
    vi.mocked(passkeysAvailable).mockReturnValue(false);
    renderPass({ view: "methods" });
    await pressPasskey();
    expect(
      await screen.findByText("This browser cannot use passkeys."),
    ).toBeVisible();
    expect(signInWithPasskey).not.toHaveBeenCalled();
  });
});

describe("the ways in field's passkey autofill", () => {
  it("offers autofill on the field", () => {
    renderPass({ view: "methods" });
    expect(
      within(view("methods")).getByLabelText("Email or passkey"),
    ).toHaveAttribute("autocomplete", "username webauthn");
  });

  it("starts the conditional prompt when the browser can and signs in with its answer", async () => {
    vi.mocked(autofillAvailable).mockResolvedValue(true);
    vi.mocked(signInWithPasskey).mockResolvedValue(SIGNED_IN);
    renderPass({ view: "methods" });
    await waitFor(() => expect(departTo).toHaveBeenCalledOnce());
    expect(signInWithPasskey).toHaveBeenCalledWith(
      true,
      expect.any(Function),
      expect.any(Function),
    );
  });

  it("stays quiet when the browser cannot", async () => {
    renderPass({ view: "methods" });
    await waitFor(() => expect(autofillAvailable).toHaveBeenCalled());
    expect(signInWithPasskey).not.toHaveBeenCalled();
  });

  it("stays quiet when the person cancels or the prompt is aborted", async () => {
    vi.mocked(autofillAvailable).mockResolvedValue(true);
    for (const name of ["NotAllowedError", "AbortError"]) {
      vi.mocked(signInWithPasskey).mockReset();
      vi.mocked(signInWithPasskey).mockRejectedValue(named(name, true));
      const { unmount } = renderPass({ view: "methods" });
      await waitFor(() => expect(signInWithPasskey).toHaveBeenCalled());
      await waitFor(() => expect(autofillAvailable).toHaveBeenCalled());
      expect(departTo).not.toHaveBeenCalled();
      expect(redirectToFreshChallenge).not.toHaveBeenCalled();
      expect(screen.queryByRole("alert")?.textContent ?? "").toBe("");
      unmount();
    }
  });

  it.each([
    [
      "a browser that cannot run the ceremony",
      named("NotSupportedError", true),
    ],
    [
      "options that could not be fetched",
      new ApiError("Something went wrong.", 500, "server_error"),
    ],
    [
      "no answer to the options in time",
      new ApiError("No answer in time. Try again.", 0, "timeout"),
    ],
  ])(
    "says nothing when the background prompt fails before a passkey is picked: %s",
    async (_label, refusal) => {
      vi.mocked(autofillAvailable).mockResolvedValue(true);
      vi.mocked(signInWithPasskey).mockRejectedValue(refusal);
      renderPass({ view: "methods" });
      await waitFor(() => expect(signInWithPasskey).toHaveBeenCalled());
      await waitFor(() => expect(autofillAvailable).toHaveBeenCalled());
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(screen.queryByRole("alert")?.textContent ?? "").toBe("");
      expect(view("methods")).toBeVisible();
      expect(departTo).not.toHaveBeenCalled();
      expect(redirectToFreshChallenge).not.toHaveBeenCalled();
      expect(
        within(view("methods")).getByLabelText("Email or passkey"),
      ).not.toHaveAttribute("aria-disabled", "true");
    },
  );

  it.each([
    [
      "a passkey the server will not accept",
      new ApiError(
        "That passkey could not be verified.",
        401,
        "invalid_passkey",
      ),
      "That passkey could not be verified.",
    ],
    [
      "a disabled account",
      new ApiError("This account has been disabled.", 403, "account_disabled"),
      "This account has been disabled.",
    ],
    [
      "a counter that went backwards",
      new ApiError(
        "This passkey's counter went backwards. Remove it and add it again.",
        401,
        "passkey_counter",
      ),
      "This passkey's counter went backwards. Remove it and add it again.",
    ],
    [
      "no answer to the check in time",
      new ApiError("No answer in time. Try again.", 0, "timeout"),
      "No answer in time. Try again.",
    ],
  ])(
    "says so when the server refuses a passkey the person picked: %s",
    async (_label, refusal, text) => {
      vi.mocked(autofillAvailable).mockResolvedValue(true);
      vi.mocked(signInWithPasskey).mockImplementation(
        async (_autofill, _wanted, picked) => {
          picked?.();
          throw refusal;
        },
      );
      renderPass({ view: "methods" });
      expect(await screen.findByText(text)).toBeVisible();
      expect(departTo).not.toHaveBeenCalled();
      expect(
        within(view("methods")).getByLabelText("Email or passkey"),
      ).not.toHaveAttribute("aria-disabled", "true");
    },
  );

  it("clears the human check inline when the guard asks, then asks again", async () => {
    vi.mocked(autofillAvailable).mockResolvedValue(true);
    vi.mocked(signInWithPasskey)
      .mockRejectedValueOnce(
        new ApiError("Confirm you are human.", 403, "challenge_required"),
      )
      .mockResolvedValueOnce(SIGNED_IN);
    renderPass({ view: "methods" });
    await waitFor(() => expect(departTo).toHaveBeenCalledOnce());
    expect(signInWithPasskey).toHaveBeenCalledTimes(2);
    expect(redirectToFreshChallenge).not.toHaveBeenCalled();
  });

  it("goes to the human check page when the guard still asks after that", async () => {
    vi.mocked(autofillAvailable).mockResolvedValue(true);
    vi.mocked(signInWithPasskey).mockRejectedValue(
      new ApiError("Confirm you are human.", 403, "challenge_required"),
    );
    renderPass({ view: "methods" });
    await waitFor(() =>
      expect(redirectToFreshChallenge).toHaveBeenCalledOnce(),
    );
    expect(departTo).not.toHaveBeenCalled();
  });

  it("does not start while another view is showing", async () => {
    vi.mocked(autofillAvailable).mockResolvedValue(true);
    renderPass({ view: "email" });
    await waitFor(() => expect(view("email")).toBeVisible());
    expect(signInWithPasskey).not.toHaveBeenCalled();
  });
});

describe("adding a passkey", () => {
  const signedIn = { user: USER };

  async function open(): Promise<void> {
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path === "/api/account")
        return { user: USER, providers: ["password"] };
      if (path === "/api/passkeys") return { passkeys: [] };
      return { ok: true };
    });
    renderPass({ view: "security" }, signedIn);
  }

  it("adds one and says so", async () => {
    vi.mocked(addPasskey).mockResolvedValue();
    await open();
    await userEvent.click(
      await within(view("security")).findByRole("button", {
        name: "Add a passkey",
      }),
    );
    expect(await screen.findByText("Passkey added.")).toBeVisible();
    expect(addPasskey).toHaveBeenCalledOnce();
  });

  it("says so, without an error, when the person dismisses the prompt", async () => {
    vi.mocked(addPasskey).mockRejectedValue(named("NotAllowedError", true));
    await open();
    await userEvent.click(
      await within(view("security")).findByRole("button", {
        name: "Add a passkey",
      }),
    );
    expect(await screen.findByText("No passkey was added.")).toBeVisible();
  });

  it("shows the server's refusal", async () => {
    vi.mocked(addPasskey).mockRejectedValue(
      new ApiError(
        "This passkey is already registered.",
        409,
        "passkey_exists",
      ),
    );
    await open();
    await userEvent.click(
      await within(view("security")).findByRole("button", {
        name: "Add a passkey",
      }),
    );
    expect(
      await screen.findByText("This passkey is already registered."),
    ).toBeVisible();
  });

  it("tells a browser without passkeys", async () => {
    vi.mocked(passkeysAvailable).mockReturnValue(false);
    await open();
    await userEvent.click(
      await within(view("security")).findByRole("button", {
        name: "Add a passkey",
      }),
    );
    expect(
      await screen.findByText("This browser cannot use passkeys."),
    ).toBeVisible();
    expect(addPasskey).not.toHaveBeenCalled();
  });
});
