import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../helpers";
import { renderPass } from "../test-kit";

vi.mock("../helpers", async (actual) => ({
  ...(await actual<typeof import("../helpers")>()),
  api: vi.fn(),
  returnTo: null,
}));

function panel(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-view-panel='verify']")!;
}

beforeEach(() => {
  vi.mocked(api).mockReset();
  window.history.pushState({}, "", `/verify?token=${"t".repeat(43)}`);
});

describe("following the link that verifies an email", () => {
  it("posts nothing while the page loads, and waits for a press", () => {
    renderPass({ view: "verify" });

    expect(api).not.toHaveBeenCalled();
    expect(
      within(panel()).getByRole("button", { name: "Verify" }),
    ).toBeInTheDocument();
  });

  it("posts the token once the button is pressed, and says the email is verified", async () => {
    vi.mocked(api).mockResolvedValue({ ok: true, keptPassword: true });
    renderPass({ view: "verify" });

    await userEvent.click(
      within(panel()).getByRole("button", { name: "Verify" }),
    );

    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith("/api/verify-email", {
      token: "t".repeat(43),
    });
    expect(
      await within(panel()).findByText("Email verified. You can now sign in."),
    ).toBeVisible();
  });

  it("tells the person to sign in by email code when the password was not kept", async () => {
    vi.mocked(api).mockResolvedValue({ ok: true, keptPassword: false });
    renderPass({ view: "verify" });

    await userEvent.click(
      within(panel()).getByRole("button", { name: "Verify" }),
    );

    expect(
      await within(panel()).findByText(/Sign in with an email code/),
    ).toBeVisible();
    expect(
      within(panel()).queryByText(/Email verified\. You can now/),
    ).toBeNull();
  });

  it("says why when the link is refused", async () => {
    vi.mocked(api).mockRejectedValue(
      new Error("Verification link is invalid or expired."),
    );
    renderPass({ view: "verify" });

    await userEvent.click(
      within(panel()).getByRole("button", { name: "Verify" }),
    );

    expect(
      await within(panel()).findByText(
        "Verification link is invalid or expired.",
      ),
    ).toBeVisible();
  });

  it("posts nothing when the link has no token", async () => {
    window.history.pushState({}, "", "/verify");
    renderPass({ view: "verify" });

    await userEvent.click(
      within(panel()).getByRole("button", { name: "Verify" }),
    );

    expect(api).not.toHaveBeenCalled();
    expect(
      await within(panel()).findByText("Verification token is missing."),
    ).toBeVisible();
    expect(screen.queryByText("Email verified")).toBeNull();
  });
});
