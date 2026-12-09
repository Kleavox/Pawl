import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ApiError, apiFetch } from "../api";
import { api } from "../helpers";
import { stampIn, tab, tooth } from "../motion";
import { confirmWithPasskey } from "../passkeys";
import { renderPass } from "../test-kit";

vi.mock("../helpers", async (actual) => ({
  ...(await actual<typeof import("../helpers")>()),
  api: vi.fn(),
}));

vi.mock("../api", async (actual) => ({
  ...(await actual<typeof import("../api")>()),
  apiFetch: vi.fn(),
}));

vi.mock("../motion", async (actual) => {
  const real = await actual<typeof import("../motion")>();
  return {
    ...real,
    stampIn: vi.fn(real.stampIn),
    tab: vi.fn(real.tab),
    tooth: vi.fn(real.tooth),
  };
});

vi.mock("../passkeys", async (actual) => ({
  ...(await actual<typeof import("../passkeys")>()),
  confirmWithPasskey: vi.fn(),
  passkeysAvailable: vi.fn(() => true),
}));

const ADMIN = {
  id: "a1",
  email: "owner@b.test",
  username: "owner",
  role: "ADMIN" as const,
};

const USER = { ...ADMIN, id: "u1", username: "ana", role: "USER" as const };

const SECRET = "the-secret-shown-once";

const DNS = {
  id: "ab2cd3ef4gh5",
  name: "DNS",
  homepage: "https://enroll.example.test",
  redirectUris: [
    "https://enroll.example.test/auth/callback",
    "https://enroll.example.test/second",
  ],
  postLogoutRedirectUris: [],
  backchannelLogoutUri: null,
  confidential: true,
  trust: "outside",
  allowedScopes: ["openid", "email", "profile"],
  createdAt: "2026-10-15T10:00:00.000Z",
};

const NOTES = {
  ...DNS,
  id: "notes2notes3",
  name: "Notes",
  trust: "first_party",
  redirectUris: ["https://notes.example.test/auth/callback"],
};

function served(apps: unknown[] = [DNS], user: unknown = ADMIN): void {
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path === "/api/account") return { user, providers: ["password"] };
    if (path === "/api/sessions") return { sessions: [] };
    if (path === "/api/account/grants") return { grants: [] };
    if (path === "/api/registry/clients") return { clients: apps };
    return { ok: true };
  });
}

function reads(): number {
  return vi
    .mocked(api)
    .mock.calls.filter(([path]) => path === "/api/registry/clients").length;
}

function go(): Promise<void> {
  return userEvent.click(
    document.querySelector<HTMLButtonElement>("button[form='screen-form']")!,
  );
}

function hub(): HTMLElement {
  return document.querySelector<HTMLElement>("[data-part='hub']")!;
}

function card(trust: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-card='${trust}']`)!;
}

function everything(): string {
  return document.body.textContent ?? "";
}

async function openNew(): Promise<void> {
  await userEvent.click(
    await screen.findByRole("button", { name: "Register an app" }),
  );
}

async function nameIt(): Promise<void> {
  await userEvent.type(screen.getByLabelText("Name"), "DNS");
  await userEvent.type(
    screen.getByLabelText("Address"),
    "https://enroll.example.test",
  );
  await go();
}

async function registered(): Promise<void> {
  served([]);
  vi.mocked(apiFetch).mockResolvedValue({
    client: { ...DNS },
    secret: SECRET,
  });
  renderPass({ view: "registry" }, { user: ADMIN });
  await openNew();
  await nameIt();
  await go();
  await go();
  await screen.findByText(SECRET);
}

const writeText = vi.fn<(text: string) => Promise<void>>();

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(apiFetch).mockReset();
  vi.mocked(stampIn).mockClear();
  vi.mocked(tab).mockClear();
  vi.mocked(tooth).mockClear();
  vi.mocked(confirmWithPasskey).mockReset();
  writeText.mockReset();
  writeText.mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText },
    configurable: true,
  });
});

describe("the registry", () => {
  it("is the fifth section of an owner's key, and no one else's", async () => {
    served();
    renderPass({ view: "profile" }, { user: ADMIN });
    await userEvent.click(screen.getByRole("tab", { name: "05 REGISTRY" }));
    expect(screen.getByRole("heading", { name: "Registry." })).toBeVisible();
    expect(await screen.findByText("DNS")).toBeVisible();
  });

  it("is not offered to a visitor", async () => {
    served([DNS], USER);
    renderPass({ view: "profile" }, { user: USER });
    expect(screen.getAllByRole("tab")).toHaveLength(4);
    expect(screen.queryByRole("tab", { name: "05 REGISTRY" })).toBeNull();
    expect(document.querySelector("[data-view-panel='registry']")).toBeNull();
  });

  it("reads the registry again when it opens, so an app registered meanwhile is listed", async () => {
    served([DNS]);
    renderPass({ view: "profile" }, { user: ADMIN });
    await waitFor(() => expect(reads()).toBe(1));
    served([DNS, NOTES]);
    await userEvent.click(screen.getByRole("tab", { name: "05 REGISTRY" }));
    expect(
      await screen.findByRole("button", { name: "Edit Notes" }),
    ).toBeVisible();
    expect(reads()).toBe(2);
  });

  it("tries the registry again when it opens after a first read that failed", async () => {
    served([DNS]);
    const inner = vi.mocked(api).getMockImplementation()!;
    let refused = false;
    vi.mocked(api).mockImplementation((async (
      path: string,
      ...rest: unknown[]
    ) => {
      if (path === "/api/registry/clients" && !refused) {
        refused = true;
        throw new ApiError("No connection. Try again.", 0, "offline");
      }
      return (inner as (...args: unknown[]) => unknown)(path, ...rest);
    }) as typeof api);
    renderPass({ view: "profile" }, { user: ADMIN });
    await waitFor(() => expect(reads()).toBe(1));
    await userEvent.click(screen.getByRole("tab", { name: "05 REGISTRY" }));
    expect(
      await screen.findByRole("button", { name: "Edit DNS" }),
    ).toBeVisible();
    expect(reads()).toBe(2);
  });

  it("reads the registry once when the page opens on it", async () => {
    served([DNS]);
    renderPass({ view: "registry" }, { user: ADMIN });
    expect(
      await screen.findByRole("button", { name: "Edit DNS" }),
    ).toBeVisible();
    expect(reads()).toBe(1);
  });

  it("lists each app with where it returns and how far it is trusted, and an Edit", async () => {
    served([
      DNS,
      NOTES,
      { ...DNS, id: "pub", name: "Board", confidential: false },
    ]);
    renderPass({ view: "registry" }, { user: ADMIN });
    expect(
      await screen.findByText(
        "enroll.example.test/auth/callback · outside · confidential",
      ),
    ).toBeVisible();
    expect(
      screen.getByText("notes.example.test/auth/callback · first-party"),
    ).toBeVisible();
    expect(
      screen.getByText(
        "enroll.example.test/auth/callback · outside · public + PKCE",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Edit DNS" })).toBeVisible();
  });
});

describe("registering an app", () => {
  it("is four steps, each a tooth: name, trust, return address, secret", async () => {
    served([]);
    vi.mocked(apiFetch).mockResolvedValue({
      client: { ...DNS },
      secret: SECRET,
    });
    renderPass({ view: "registry" }, { user: ADMIN });
    await openNew();
    expect(
      screen.getByRole("heading", { name: "New app — name." }),
    ).toBeVisible();
    expect(hub()).toHaveTextContent("SECTION01/04");
    expect(tooth).toHaveBeenLastCalledWith(expect.anything(), {
      from: 5,
      to: 6,
    });
    await nameIt();
    expect(
      screen.getByRole("heading", { name: "New app — trust." }),
    ).toBeVisible();
    expect(hub()).toHaveTextContent("SECTION02/04");
    expect(tooth).toHaveBeenLastCalledWith(expect.anything(), {
      from: 6,
      to: 7,
    });
    await go();
    expect(
      screen.getByRole("heading", { name: "New app — return." }),
    ).toBeVisible();
    expect(hub()).toHaveTextContent("SECTION03/04");
    expect(screen.getByLabelText("Return address")).toHaveValue(
      "https://enroll.example.test/auth/callback",
    );
    expect(apiFetch).not.toHaveBeenCalled();
    await go();
    expect(apiFetch).toHaveBeenCalledWith("/api/registry/clients", {
      method: "POST",
      body: JSON.stringify({
        name: "DNS",
        homepage: "https://enroll.example.test",
        redirectUris: ["https://enroll.example.test/auth/callback"],
        trust: "outside",
      }),
    });
    expect(
      await screen.findByRole("heading", { name: "New app — the secret." }),
    ).toBeVisible();
    expect(hub()).toHaveTextContent("SECTION04/04");
    expect(screen.getByText(SECRET)).toBeVisible();
    expect(screen.getByText(DNS.id)).toBeVisible();
  });

  it("takes a check stamp on the card that is chosen and dims the other", async () => {
    served([]);
    vi.mocked(apiFetch).mockResolvedValue({
      client: { ...DNS },
      secret: SECRET,
    });
    renderPass({ view: "registry" }, { user: ADMIN });
    await openNew();
    await nameIt();
    expect(card("outside").querySelector("[data-part='stamp']")).not.toBeNull();
    expect(card("outside")).not.toHaveAttribute("data-dim");
    expect(card("first_party")).toHaveAttribute("data-dim");
    await userEvent.click(
      screen.getByRole("button", { name: "Choose First-party" }),
    );
    expect(
      card("first_party").querySelector("[data-part='stamp']"),
    ).not.toBeNull();
    expect(card("first_party")).not.toHaveAttribute("data-dim");
    expect(card("outside").querySelector("[data-part='stamp']")).toBeNull();
    expect(card("outside")).toHaveAttribute("data-dim");
    await go();
    await go();
    expect(apiFetch).toHaveBeenCalledWith(
      "/api/registry/clients",
      expect.objectContaining({
        body: expect.stringContaining('"trust":"first_party"'),
      }),
    );
  });

  it("thuds a stamp only when the owner chooses a trust, never when the draft is reset", async () => {
    served([DNS, NOTES]);
    renderPass({ view: "registry" }, { user: ADMIN });
    await userEvent.click(
      await screen.findByRole("button", { name: "Edit Notes" }),
    );
    expect(stampIn).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("tab", { name: "01 PROFILE" }));
    await userEvent.click(screen.getByRole("tab", { name: "05 REGISTRY" }));
    await openNew();
    expect(stampIn).not.toHaveBeenCalled();
    await nameIt();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose First-party" }),
    );
    expect(stampIn).toHaveBeenCalledTimes(1);
    expect(vi.mocked(stampIn).mock.calls[0]![0]).toBe(
      card("first_party").querySelector("[data-part='stamp']"),
    );
  });

  it("keeps its stamps out of the reading order: the words beside them say the same", async () => {
    await registered();
    const chosen = document.querySelector(
      "[data-card='outside'] [data-part='stamp']",
    );
    expect(chosen).toHaveAttribute("aria-hidden", "true");
    await userEvent.click(screen.getByRole("button", { name: "Copy secret" }));
    await screen.findByText(/^Copied to the clipboard at/);
    expect(
      document.querySelector(
        "[data-view-panel='registry-secret'] [data-part='stamp']",
      ),
    ).toHaveAttribute("aria-hidden", "true");
  });

  it("asks to sign in again when the sign-in is too old to change apps", async () => {
    served([]);
    vi.mocked(apiFetch).mockRejectedValue(
      new ApiError(
        "Sign in again to change registered apps. Your sign-in is older than 15 minutes.",
        403,
        "reauth_required",
      ),
    );
    renderPass({ view: "registry" }, { user: ADMIN });
    await openNew();
    await nameIt();
    await go();
    await go();
    expect(
      await screen.findByText("Sign in again to change registered apps."),
    ).toBeVisible();
    expect(api).toHaveBeenCalledWith("/api/logout", {});
    expect(
      screen.getByRole("heading", { name: /Sign in to Fixture/ }),
    ).toBeVisible();
  });
});

describe("the secret", () => {
  it("is select-all text, and Copy writes it to the clipboard once and says when", async () => {
    await registered();
    expect(screen.getByText(SECRET)).toHaveClass("select-all");
    expect(
      document.querySelector(
        "[data-view-panel='registry-secret'] [data-part='stamp']",
      ),
    ).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Copy secret" }));
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(SECRET);
    expect(
      await screen.findByText(/^Copied to the clipboard at \d\d:\d\d:\d\d\./),
    ).toBeVisible();
    const stamp = document.querySelector(
      "[data-view-panel='registry-secret'] [data-part='stamp']",
    );
    expect(stamp).toHaveAttribute("data-kind", "copied");
    expect(stamp).toHaveTextContent("COPIED");
  });

  it("says so, and keeps the secret to select, when the clipboard refuses", async () => {
    await registered();
    writeText.mockRejectedValue(new Error("no"));
    await userEvent.click(screen.getByRole("button", { name: "Copy secret" }));
    expect(
      await screen.findByText(
        "Copy did not work here. Select the text and copy it yourself.",
      ),
    ).toBeVisible();
    expect(screen.getByText(SECRET)).toBeVisible();
  });

  it("is gone from the page, the DOM included, before Done changes the step", async () => {
    await registered();
    let seen: boolean | null = null;
    vi.mocked(tab).mockImplementationOnce(() => {
      seen = everything().includes(SECRET);
      return [];
    });
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(seen).toBe(false);
    expect(tab).toHaveBeenLastCalledWith(expect.anything(), {
      from: 9,
      to: 5,
    });
    expect(everything()).not.toContain(SECRET);
    expect(screen.getByRole("heading", { name: "Registry." })).toBeVisible();
    expect(hub()).toHaveTextContent("SECTION05");
  });

  it("is gone from the DOM when the page is hidden, so no back-forward copy keeps it", async () => {
    await registered();
    expect(everything()).toContain(SECRET);
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(everything()).not.toContain(SECRET);
  });

  it("leaves a way out when the page comes back from the back-forward cache without it", async () => {
    await registered();
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(everything()).not.toContain(SECRET);
    expect(screen.getByText(/The secret was not kept/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Copy secret" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.getByRole("heading", { name: "Registry." })).toBeVisible();
  });

  it("is gone when the step is left any other way", async () => {
    await registered();
    await userEvent.click(screen.getByRole("tab", { name: "01 PROFILE" }));
    expect(everything()).not.toContain(SECRET);
    await userEvent.click(screen.getByRole("tab", { name: "05 REGISTRY" }));
    expect(everything()).not.toContain(SECRET);
  });
});

describe("the safety catch in the registry", () => {
  const unconfirmed = () =>
    new ApiError("Confirm it is you to go on.", 409, "confirmation_required");

  it("repeats the identical registration once the passkey confirms, and shows the secret", async () => {
    served([]);
    let confirmed = false;
    vi.mocked(confirmWithPasskey).mockImplementation(async () => {
      confirmed = true;
    });
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/api/registry/clients" && !confirmed) throw unconfirmed();
      return { client: { ...DNS }, secret: SECRET };
    });
    renderPass({ view: "registry" }, { user: ADMIN });
    await openNew();
    await nameIt();
    await go();
    await go();
    await userEvent.click(
      await screen.findByRole("button", { name: "Use a passkey" }),
    );
    expect(await screen.findByText(SECRET)).toBeVisible();
    const posts = vi
      .mocked(apiFetch)
      .mock.calls.filter(([path]) => path === "/api/registry/clients");
    expect(posts).toHaveLength(2);
    expect(posts[1]).toEqual(posts[0]);
    expect(confirmWithPasskey).toHaveBeenCalledOnce();
  });
});

describe("editing an app", () => {
  async function edit(): Promise<void> {
    served();
    vi.mocked(apiFetch).mockResolvedValue({
      client: { ...DNS, name: "DNS 2" },
    });
    renderPass({ view: "registry" }, { user: ADMIN });
    await userEvent.click(
      await screen.findByRole("button", { name: "Edit DNS" }),
    );
  }

  it("runs the same series with the values filled and trust read-only", async () => {
    await edit();
    expect(
      screen.getByRole("heading", { name: "Edit app — name." }),
    ).toBeVisible();
    expect(screen.getByLabelText("Name")).toHaveValue("DNS");
    expect(screen.getByLabelText("Address")).toHaveValue(
      "https://enroll.example.test",
    );
    await go();
    expect(
      screen.getByRole("heading", { name: "Edit app — trust." }),
    ).toBeVisible();
    expect(screen.queryByRole("button", { name: /^Choose/ })).toBeNull();
    expect(card("outside").querySelector("[data-part='stamp']")).not.toBeNull();
    expect(card("outside")).toHaveTextContent("✓ Chosen");
    expect(card("first_party")).toHaveAttribute("data-dim");
    expect(
      screen.getByText(/Trust cannot change once an app is registered/),
    ).toBeVisible();
    await userEvent.click(card("first_party"));
    expect(card("outside")).not.toHaveAttribute("data-dim");
  });

  it("saves only what the API lets change, keeping the other return addresses", async () => {
    await edit();
    await userEvent.clear(screen.getByLabelText("Name"));
    await userEvent.type(screen.getByLabelText("Name"), "DNS 2");
    await go();
    await go();
    const back = screen.getByLabelText("Return address");
    expect(back).toHaveValue("https://enroll.example.test/auth/callback");
    await userEvent.clear(back);
    await userEvent.type(back, "https://enroll.example.test/new");
    await go();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(apiFetch).toHaveBeenCalledWith(
      "/api/registry/clients/ab2cd3ef4gh5",
      {
        method: "PATCH",
        body: JSON.stringify({
          name: "DNS 2",
          homepage: "https://enroll.example.test",
          redirectUris: [
            "https://enroll.example.test/new",
            "https://enroll.example.test/second",
          ],
        }),
      },
    );
    expect(
      await screen.findByRole("heading", { name: "Edit app — saved." }),
    ).toBeVisible();
    expect(screen.getByText(DNS.id)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Copy secret" })).toBeNull();
    served([{ ...DNS, name: "DNS 2" }]);
    await userEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(await screen.findByText("DNS 2")).toBeVisible();
  });
});

describe("removing an app", () => {
  it("takes one confirmation", async () => {
    served();
    vi.mocked(apiFetch).mockResolvedValue(undefined);
    renderPass({ view: "registry" }, { user: ADMIN });
    await userEvent.click(
      await screen.findByRole("button", { name: "Remove DNS" }),
    );
    expect(screen.getByRole("heading", { name: "Remove DNS?" })).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Remove" }));
    expect(apiFetch).toHaveBeenCalledWith(
      "/api/registry/clients/ab2cd3ef4gh5",
      { method: "DELETE" },
    );
    expect(await screen.findByText("DNS removed.")).toBeVisible();
  });
});
