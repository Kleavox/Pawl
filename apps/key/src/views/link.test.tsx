import { within } from "@testing-library/react";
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
  return document.querySelector<HTMLElement>("[data-view-panel='link']")!;
}

beforeEach(() => {
  vi.mocked(api).mockReset();
  window.history.pushState({}, "", `/link-oauth?token=${"t".repeat(43)}`);
});

describe("following the link that attaches a provider to an account", () => {
  it("posts nothing while the page loads, and waits for a press", () => {
    renderPass({ view: "link" });

    expect(api).not.toHaveBeenCalled();
    expect(
      within(panel()).getByRole("button", { name: "Link" }),
    ).toBeInTheDocument();
  });

  it("posts the token once the button is pressed, and names the provider", async () => {
    vi.mocked(api).mockResolvedValue({ ok: true, provider: "github" });
    renderPass({ view: "link" });

    await userEvent.click(
      within(panel()).getByRole("button", { name: "Link" }),
    );

    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith("/api/oauth/link", {
      token: "t".repeat(43),
    });
    expect(await within(panel()).findByText(/GitHub linked\./)).toBeVisible();
  });

  it("says Linking… with a real ellipsis while the answer is awaited", async () => {
    vi.mocked(api).mockReturnValue(new Promise(() => undefined));
    renderPass({ view: "link" });

    await userEvent.click(
      within(panel()).getByRole("button", { name: "Link" }),
    );

    expect(
      await within(panel()).findByRole("heading", { name: "Linking…" }),
    ).toBeVisible();
  });

  it("says why when the link is refused", async () => {
    vi.mocked(api).mockRejectedValue(
      new Error("This linking request is invalid or has expired."),
    );
    renderPass({ view: "link" });

    await userEvent.click(
      within(panel()).getByRole("button", { name: "Link" }),
    );

    expect(
      await within(panel()).findByText(
        "This linking request is invalid or has expired.",
      ),
    ).toBeVisible();
  });

  it("posts nothing when the link has no token", async () => {
    window.history.pushState({}, "", "/link-oauth");
    renderPass({ view: "link" });

    await userEvent.click(
      within(panel()).getByRole("button", { name: "Link" }),
    );

    expect(api).not.toHaveBeenCalled();
    expect(
      await within(panel()).findByText("The linking token is missing."),
    ).toBeVisible();
  });
});
