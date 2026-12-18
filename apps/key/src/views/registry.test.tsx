import { act, cleanup, screen, waitFor } from "@testing-library/react";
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
  pkceExemptUntil: null,
  access: "everyone",
  allowedEmails: [] as string[],
  requirePasskey: false,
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

async function toReturn(): Promise<void> {
  await openNew();
  await nameIt();
  await go();
}

async function toMore(): Promise<void> {
  await toReturn();
  await go();
}

async function toAccess(): Promise<void> {
  await toMore();
  await go();
}

async function toWho(): Promise<void> {
  await toAccess();
  await go();
}

function posted(): Record<string, unknown> {
  const call = vi
    .mocked(apiFetch)
    .mock.calls.find(([path]) => path === "/api/registry/clients");
  return JSON.parse((call![1] as { body: string }).body) as Record<
    string,
    unknown
  >;
}

async function registered(): Promise<void> {
  served([]);
  vi.mocked(apiFetch).mockResolvedValue({
    client: { ...DNS },
    secret: SECRET,
  });
  renderPass({ view: "registry" }, { user: ADMIN });
  await toWho();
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

  it("lists each app with where it returns, how far it is trusted and its type, and an Edit", async () => {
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
      screen.getByText(
        "notes.example.test/auth/callback · first-party · confidential",
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        "enroll.example.test/auth/callback · outside · public + PKCE",
      ),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Edit DNS" })).toBeVisible();
  });

  it("shows no PKCE until the date in the list, while that date is ahead", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T12:00:00.000Z"));
    try {
      served([
        { ...DNS, pkceExemptUntil: "2026-12-18T23:30:00.000Z" },
        {
          ...NOTES,
          id: "lapsed",
          name: "Lapsed",
          trust: "outside",
          pkceExemptUntil: "2026-12-10T10:00:00.000Z",
        },
      ]);
      renderPass({ view: "registry" }, { user: ADMIN });
      expect(
        await screen.findByText(
          "enroll.example.test/auth/callback · outside · confidential · no PKCE until 18 Dec",
        ),
      ).toBeVisible();
      expect(
        screen.getByText(
          "notes.example.test/auth/callback · outside · confidential",
        ),
      ).toBeVisible();
      expect(everything().match(/no PKCE until/gu)).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("registering an app", () => {
  it("is seven steps, each a tooth: name, trust, return address, more, access, who, secret", async () => {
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
    expect(hub()).toHaveTextContent("SECTION01/07");
    expect(tooth).toHaveBeenLastCalledWith(expect.anything(), {
      from: 5,
      to: 6,
    });
    await nameIt();
    expect(
      screen.getByRole("heading", { name: "New app — trust." }),
    ).toBeVisible();
    expect(hub()).toHaveTextContent("SECTION02/07");
    expect(tooth).toHaveBeenLastCalledWith(expect.anything(), {
      from: 6,
      to: 7,
    });
    await go();
    expect(
      screen.getByRole("heading", { name: "New app — return." }),
    ).toBeVisible();
    expect(hub()).toHaveTextContent("SECTION03/07");
    expect(screen.getByLabelText("Return address")).toHaveValue(
      "https://enroll.example.test/auth/callback",
    );
    await go();
    expect(
      screen.getByRole("heading", { name: "New app — more." }),
    ).toBeVisible();
    expect(hub()).toHaveTextContent("SECTION04/07");
    expect(tooth).toHaveBeenLastCalledWith(expect.anything(), {
      from: 8,
      to: 9,
    });
    await go();
    expect(
      screen.getByRole("heading", { name: "New app — access." }),
    ).toBeVisible();
    expect(hub()).toHaveTextContent("SECTION05/07");
    expect(tooth).toHaveBeenLastCalledWith(expect.anything(), {
      from: 9,
      to: 10,
    });
    expect(apiFetch).not.toHaveBeenCalled();
    await go();
    expect(
      screen.getByRole("heading", { name: "New app — who." }),
    ).toBeVisible();
    expect(hub()).toHaveTextContent("SECTION06/07");
    expect(tooth).toHaveBeenLastCalledWith(expect.anything(), {
      from: 10,
      to: 11,
    });
    expect(apiFetch).not.toHaveBeenCalled();
    await go();
    expect(apiFetch).toHaveBeenCalledTimes(1);
    expect(
      await screen.findByRole("heading", { name: "New app — the secret." }),
    ).toBeVisible();
    expect(hub()).toHaveTextContent("SECTION07/07");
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
    for (const trust of ["outside", "first_party"]) {
      expect(card(trust)).not.toHaveClass("[&>li]:py-[8px]");
    }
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
    await go();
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
    await toWho();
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

describe("the more, access and who steps of a new app", () => {
  const SUITE = "Test suite client: no PKCE for 7 days";

  function begun(): void {
    served([]);
    vi.mocked(apiFetch).mockResolvedValue({
      client: { ...DNS },
      secret: SECRET,
    });
    renderPass({ view: "registry" }, { user: ADMIN });
  }

  it("asks for more after the return address and registers with today's defaults when nothing is filled", async () => {
    begun();
    await toMore();
    expect(
      screen.getByRole("heading", { name: "New app — more." }),
    ).toBeVisible();
    await go();
    expect(
      screen.getByRole("heading", { name: "New app — access." }),
    ).toBeVisible();
    expect(apiFetch).not.toHaveBeenCalled();
    await go();
    expect(
      screen.getByRole("heading", { name: "New app — who." }),
    ).toBeVisible();
    expect(apiFetch).not.toHaveBeenCalled();
    await go();
    expect(posted()).toEqual({
      name: "DNS",
      homepage: "https://enroll.example.test",
      redirectUris: ["https://enroll.example.test/auth/callback"],
      postLogoutRedirectUris: [],
      backchannelLogoutUri: null,
      confidential: true,
      trust: "outside",
      allowedScopes: ["openid", "email", "profile"],
      testSuite: false,
      access: "everyone",
      allowedEmails: [],
      requirePasskey: false,
    });
    expect(await screen.findByText(SECRET)).toBeVisible();
  });

  it("steps back through more to the return address with what was typed kept", async () => {
    begun();
    await toReturn();
    await userEvent.type(
      screen.getByLabelText("Other return addresses"),
      "https://enroll.example.test/second",
    );
    await go();
    await userEvent.type(
      screen.getByLabelText("Post-logout addresses"),
      "https://enroll.example.test/bye",
    );
    await userEvent.click(screen.getByRole("button", { name: "‹ Return" }));
    expect(
      screen.getByRole("heading", { name: "New app — return." }),
    ).toBeVisible();
    expect(screen.getByLabelText("Other return addresses")).toHaveValue(
      "https://enroll.example.test/second",
    );
    await go();
    expect(screen.getByLabelText("Post-logout addresses")).toHaveValue(
      "https://enroll.example.test/bye",
    );
    await go();
    await userEvent.click(screen.getByRole("button", { name: "‹ More" }));
    expect(
      screen.getByRole("heading", { name: "New app — more." }),
    ).toBeVisible();
  });

  it("says beside the field, not only in a placeholder, what the other return addresses are", async () => {
    begun();
    await toReturn();
    const field = screen.getByLabelText("Other return addresses");
    expect(field).not.toHaveAttribute("placeholder");
    expect(field).toHaveAccessibleDescription(
      "One a line. Same host as the return address.",
    );
    expect(
      screen.getByText("One a line. Same host as the return address."),
    ).toBeVisible();
  });

  it("sends the other return, post-logout and back-channel addresses and the scopes", async () => {
    begun();
    await toReturn();
    await userEvent.type(
      screen.getByLabelText("Other return addresses"),
      "https://enroll.example.test/second{Enter}{Enter}   https://enroll.example.test/third  {Enter}",
    );
    await go();
    await userEvent.type(
      screen.getByLabelText("Post-logout addresses"),
      "https://enroll.example.test/bye",
    );
    await userEvent.type(
      screen.getByLabelText("Back-channel logout address"),
      " https://enroll.example.test/back ",
    );
    await go();
    await userEvent.click(screen.getByRole("checkbox", { name: "profile" }));
    await go();
    await go();
    expect(posted()).toMatchObject({
      redirectUris: [
        "https://enroll.example.test/auth/callback",
        "https://enroll.example.test/second",
        "https://enroll.example.test/third",
      ],
      postLogoutRedirectUris: ["https://enroll.example.test/bye"],
      backchannelLogoutUri: "https://enroll.example.test/back",
      allowedScopes: ["openid", "email"],
    });
  });

  it("says openid is always included and offers only email and profile", async () => {
    begun();
    await toAccess();
    expect(
      screen
        .getAllByRole("checkbox")
        .map((box) => box.closest("label")?.textContent),
    ).toEqual(["email", "profile", "Require a passkey to sign in", SUITE]);
    expect(screen.getByRole("checkbox", { name: "email" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "profile" })).toBeChecked();
    expect(screen.getByText(/openid is always included/)).toBeVisible();
    await userEvent.click(screen.getByRole("checkbox", { name: "email" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "profile" }));
    await go();
    await go();
    expect(posted().allowedScopes).toEqual(["openid"]);
  });

  it("offers confidential or public and the test-suite mark only for a new app", async () => {
    begun();
    await toAccess();
    expect(card("confidential")).toHaveTextContent("✓ Chosen");
    expect(card("public")).toHaveAttribute("data-dim");
    expect(screen.getByRole("button", { name: "Choose Public" })).toBeVisible();
    expect(screen.getByRole("checkbox", { name: SUITE })).not.toBeChecked();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Public" }),
    );
    expect(card("public")).not.toHaveAttribute("data-dim");
    expect(card("confidential")).toHaveAttribute("data-dim");
    await go();
    await go();
    expect(posted()).toMatchObject({ confidential: false, testSuite: false });
  });

  it("offers the test-suite mark only for an outside, confidential app, and says it ends by itself", async () => {
    begun();
    await toAccess();
    expect(
      screen.getByText(
        "For a conformance test suite only. It ends by itself after 7 days and cannot be changed.",
      ),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Public" }),
    );
    expect(screen.queryByRole("checkbox", { name: SUITE })).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Confidential" }),
    );
    expect(screen.getByRole("checkbox", { name: SUITE })).toBeVisible();
    await userEvent.click(screen.getByRole("checkbox", { name: SUITE }));
    await go();
    await go();
    expect(posted()).toMatchObject({
      confidential: true,
      trust: "outside",
      testSuite: true,
    });
  });

  it("does not offer the test-suite mark to a first-party app", async () => {
    begun();
    await openNew();
    await nameIt();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose First-party" }),
    );
    await go();
    await go();
    await go();
    expect(
      screen.getByRole("heading", { name: "New app — access." }),
    ).toBeVisible();
    expect(screen.queryByRole("checkbox", { name: SUITE })).toBeNull();
    await go();
    await go();
    expect(posted()).toMatchObject({ trust: "first_party", testSuite: false });
  });

  it("drops a ticked test-suite mark when the app stops being outside and confidential", async () => {
    begun();
    await toAccess();
    await userEvent.click(screen.getByRole("checkbox", { name: SUITE }));
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Public" }),
    );
    await go();
    await go();
    expect(posted()).toMatchObject({ confidential: false, testSuite: false });
  });

  it("says what the API refused on the same step", async () => {
    begun();
    vi.mocked(apiFetch).mockRejectedValue(
      new ApiError(
        "Every redirect address must be on the same host.",
        400,
        "invalid_input",
      ),
    );
    await toWho();
    await go();
    expect(
      await screen.findByText(
        "Every redirect address must be on the same host.",
      ),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "New app — who." }),
    ).toBeVisible();
  });

  it("says a public app has no secret, and shows only its client id", async () => {
    served([]);
    vi.mocked(apiFetch).mockResolvedValue({
      client: { ...DNS, confidential: false },
      secret: null,
    });
    renderPass({ view: "registry" }, { user: ADMIN });
    await toAccess();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Public" }),
    );
    await go();
    await go();
    expect(await screen.findByText(DNS.id)).toBeVisible();
    expect(screen.getByText(/A public app has no secret/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Copy secret" })).toBeNull();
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
      from: 12,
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

describe("the prompt before leaving the page", () => {
  function asked(): boolean {
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }

  it("is asked for while the secret is shown, and the listener is added once", async () => {
    const add = vi.spyOn(window, "addEventListener");
    try {
      expect(asked()).toBe(false);
      await registered();
      expect(asked()).toBe(true);
      expect(
        add.mock.calls.filter(([type]) => type === "beforeunload"),
      ).toHaveLength(1);
    } finally {
      add.mockRestore();
    }
  });

  it("goes when the person leaves the card, by Done or by any other way", async () => {
    const remove = vi.spyOn(window, "removeEventListener");
    try {
      await registered();
      expect(asked()).toBe(true);
      await userEvent.click(screen.getByRole("button", { name: "Done" }));
      expect(asked()).toBe(false);
      expect(
        remove.mock.calls.filter(([type]) => type === "beforeunload"),
      ).toHaveLength(1);
    } finally {
      remove.mockRestore();
    }
    cleanup();
    expect(asked()).toBe(false);
    await registered();
    expect(asked()).toBe(true);
    await userEvent.click(screen.getByRole("tab", { name: "01 PROFILE" }));
    expect(asked()).toBe(false);
  });

  it("goes with the page's own wipe, since nothing is left to lose", async () => {
    await registered();
    expect(asked()).toBe(true);
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
    });
    expect(asked()).toBe(false);
  });

  it("is not asked for an app that has no secret to lose", async () => {
    served([]);
    vi.mocked(apiFetch).mockResolvedValue({
      client: { ...DNS, confidential: false },
      secret: null,
    });
    renderPass({ view: "registry" }, { user: ADMIN });
    await toAccess();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Public" }),
    );
    await go();
    await go();
    expect(await screen.findByText(DNS.id)).toBeVisible();
    expect(asked()).toBe(false);
  });

  it("is not asked once an edit is saved, which shows no secret", async () => {
    served();
    vi.mocked(apiFetch).mockResolvedValue({
      client: { ...DNS, name: "DNS 2" },
    });
    renderPass({ view: "registry" }, { user: ADMIN });
    await userEvent.click(
      await screen.findByRole("button", { name: "Edit DNS" }),
    );
    for (let step = 0; step < 6; step += 1) await go();
    expect(
      await screen.findByRole("heading", { name: "Edit app — saved." }),
    ).toBeVisible();
    expect(asked()).toBe(false);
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
    await toWho();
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

  it("keeps the other return addresses, the scopes and the rest while the name and the first return address change", async () => {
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
    expect(
      screen.getByRole("heading", { name: "Edit app — more." }),
    ).toBeVisible();
    await go();
    expect(
      screen.getByRole("heading", { name: "Edit app — access." }),
    ).toBeVisible();
    expect(apiFetch).not.toHaveBeenCalled();
    await go();
    expect(
      screen.getByRole("heading", { name: "Edit app — who." }),
    ).toBeVisible();
    expect(apiFetch).not.toHaveBeenCalled();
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
          postLogoutRedirectUris: [],
          backchannelLogoutUri: null,
          allowedScopes: ["openid", "email", "profile"],
          access: "everyone",
          allowedEmails: [],
          requirePasskey: false,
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

  it("edits the addresses and scopes and keeps the rest", async () => {
    const full = {
      ...DNS,
      postLogoutRedirectUris: ["https://enroll.example.test/bye"],
      backchannelLogoutUri: "https://enroll.example.test/back",
      allowedScopes: ["openid", "email"],
    };
    served([full]);
    vi.mocked(apiFetch).mockResolvedValue({ client: full });
    renderPass({ view: "registry" }, { user: ADMIN });
    await userEvent.click(
      await screen.findByRole("button", { name: "Edit DNS" }),
    );
    await go();
    await go();
    const more = screen.getByLabelText("Other return addresses");
    expect(more).toHaveValue("https://enroll.example.test/second");
    await userEvent.clear(more);
    await userEvent.type(more, "https://enroll.example.test/third");
    await go();
    expect(screen.getByLabelText("Post-logout addresses")).toHaveValue(
      "https://enroll.example.test/bye",
    );
    expect(screen.getByLabelText("Back-channel logout address")).toHaveValue(
      "https://enroll.example.test/back",
    );
    await userEvent.clear(screen.getByLabelText("Back-channel logout address"));
    await userEvent.type(
      screen.getByLabelText("Post-logout addresses"),
      "{Enter}https://enroll.example.test/later",
    );
    await go();
    expect(screen.getByRole("checkbox", { name: "email" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "profile" })).not.toBeChecked();
    await userEvent.click(screen.getByRole("checkbox", { name: "profile" }));
    await go();
    await go();
    const body = JSON.parse(
      (vi.mocked(apiFetch).mock.calls[0]![1] as { body: string }).body,
    ) as Record<string, unknown>;
    expect(body).toEqual({
      name: "DNS",
      homepage: "https://enroll.example.test",
      redirectUris: [
        "https://enroll.example.test/auth/callback",
        "https://enroll.example.test/third",
      ],
      postLogoutRedirectUris: [
        "https://enroll.example.test/bye",
        "https://enroll.example.test/later",
      ],
      backchannelLogoutUri: null,
      allowedScopes: ["openid", "email", "profile"],
      access: "everyone",
      allowedEmails: [],
      requirePasskey: false,
    });
  });

  it("shows the type and the PKCE setting but lets neither change", async () => {
    served([
      {
        ...DNS,
        pkceExemptUntil: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      },
    ]);
    renderPass({ view: "registry" }, { user: ADMIN });
    await userEvent.click(
      await screen.findByRole("button", { name: "Edit DNS" }),
    );
    await go();
    await go();
    await go();
    await go();
    expect(card("confidential")).toHaveTextContent("✓ Chosen");
    expect(card("public")).toHaveAttribute("data-dim");
    expect(screen.queryByRole("button", { name: /^Choose/ })).toBeNull();
    expect(
      screen.queryByRole("checkbox", {
        name: "Test suite client: no PKCE for 7 days",
      }),
    ).toBeNull();
    expect(
      screen.getByText(/The type and the PKCE setting cannot change/),
    ).toBeVisible();
    expect(screen.getByText(/Test suite client: no PKCE until/)).toBeVisible();
  });
});

describe("the who step", () => {
  const ROWS = [
    ["everyone", "Everyone", "Anyone with a Pawl key can sign in, as today."],
    [
      "owner",
      "Only the owner",
      "Only an ADMIN key. A promotion or a disable shows at once.",
    ],
    [
      "listed",
      "Only these people",
      "Addresses, or a whole domain such as @example.com.",
    ],
  ] as const;

  const HINT =
    "One a line: an address, or @domain for everyone at that domain (not its subdomains).";

  function begun(): void {
    served([]);
    vi.mocked(apiFetch).mockResolvedValue({
      client: { ...DNS },
      secret: SECRET,
    });
    renderPass({ view: "registry" }, { user: ADMIN });
  }

  async function edit(app: unknown): Promise<void> {
    served([app]);
    vi.mocked(apiFetch).mockResolvedValue({ client: app });
    renderPass({ view: "registry" }, { user: ADMIN });
    await userEvent.click(
      await screen.findByRole("button", { name: "Edit DNS" }),
    );
    await go();
    await go();
    await go();
    await go();
    await go();
  }

  it("offers the three rules as rows, with Everyone chosen and no list", async () => {
    begun();
    await toWho();
    expect(
      screen.getByRole("heading", { name: "New app — who." }),
    ).toBeVisible();
    for (const [value, title, meta] of ROWS) {
      expect(card(value)).toHaveTextContent(title);
      expect(card(value)).toHaveTextContent(meta);
    }
    expect(card("everyone")).toHaveTextContent("✓ Chosen");
    expect(card("everyone")).not.toHaveAttribute("data-dim");
    for (const [value] of ROWS) {
      expect(card(value), `the ${value} row`).toHaveClass("[&>li]:py-[8px]");
    }
    expect(card("owner")).toHaveAttribute("data-dim");
    expect(card("listed")).toHaveAttribute("data-dim");
    expect(
      screen.getByRole("button", { name: "Choose Only the owner" }),
    ).toBeVisible();
    expect(screen.queryByLabelText("People and domains")).toBeNull();
    expect(screen.getByRole("button", { name: "Register" })).toBeVisible();
  });

  it("registers with the owner rule and no list", async () => {
    begun();
    await toWho();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Only the owner" }),
    );
    expect(card("owner")).toHaveTextContent("✓ Chosen");
    expect(screen.queryByLabelText("People and domains")).toBeNull();
    await go();
    expect(posted()).toMatchObject({ access: "owner", allowedEmails: [] });
  });

  it("shows the list field only for the listed rule, and sends its lines trimmed", async () => {
    begun();
    await toWho();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Only these people" }),
    );
    const field = screen.getByLabelText("People and domains");
    expect(field).toBeVisible();
    expect(field).toHaveAttribute("rows", "2");
    expect(field).toHaveAccessibleDescription(HINT);
    expect(screen.getByText(HINT)).toBeVisible();
    await userEvent.type(
      field,
      "  ana@example.com  {Enter}{Enter}   @Example.org{Enter}",
    );
    await go();
    expect(posted()).toMatchObject({
      access: "listed",
      allowedEmails: ["ana@example.com", "@Example.org"],
    });
  });

  it("keeps what was typed when the rule changes away and back, and sends no list for another rule", async () => {
    begun();
    await toWho();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Only these people" }),
    );
    await userEvent.type(
      screen.getByLabelText("People and domains"),
      "ana@example.com",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Only the owner" }),
    );
    expect(screen.queryByLabelText("People and domains")).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Only these people" }),
    );
    expect(screen.getByLabelText("People and domains")).toHaveValue(
      "ana@example.com",
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Everyone" }),
    );
    await go();
    expect(posted()).toMatchObject({ access: "everyone", allowedEmails: [] });
  });

  it("steps back to access with what was chosen kept", async () => {
    begun();
    await toWho();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Only the owner" }),
    );
    await userEvent.click(screen.getByRole("button", { name: "‹ Access" }));
    expect(
      screen.getByRole("heading", { name: "New app — access." }),
    ).toBeVisible();
    await go();
    expect(card("owner")).toHaveTextContent("✓ Chosen");
  });

  it("says what the API refused about the list on the same card", async () => {
    begun();
    vi.mocked(apiFetch).mockRejectedValue(
      new ApiError(
        "nope is not an email address or an @domain.",
        400,
        "invalid_input",
      ),
    );
    await toWho();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Only these people" }),
    );
    await userEvent.type(screen.getByLabelText("People and domains"), "nope");
    await go();
    expect(
      await screen.findByText("nope is not an email address or an @domain."),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "New app — who." }),
    ).toBeVisible();
  });

  it.each(["", "   {Enter}  {Enter}"])(
    "refuses an empty list on the card, before any request or confirmation (%j)",
    async (typed) => {
      begun();
      vi.mocked(apiFetch).mockRejectedValue(
        new ApiError("Confirm first.", 403, "confirmation_required"),
      );
      await toWho();
      await userEvent.click(
        screen.getByRole("button", { name: "Choose Only these people" }),
      );
      if (typed !== "") {
        await userEvent.type(
          screen.getByLabelText("People and domains"),
          typed,
        );
      }
      await go();
      expect(
        await screen.findByText(
          "An access list needs at least one address or @domain.",
        ),
      ).toBeVisible();
      expect(
        screen.getByRole("heading", { name: "New app — who." }),
      ).toBeVisible();
      expect(apiFetch).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "Register" })).toBeEnabled();
    },
  );

  it("refuses an empty list on Save of an edit as well, and lets an everyone rule through with no list", async () => {
    await edit({
      ...DNS,
      access: "listed",
      allowedEmails: ["ana@example.com"],
    });
    await userEvent.clear(screen.getByLabelText("People and domains"));
    await go();
    expect(
      await screen.findByText(
        "An access list needs at least one address or @domain.",
      ),
    ).toBeVisible();
    expect(apiFetch).not.toHaveBeenCalled();
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Everyone" }),
    );
    await go();
    expect(apiFetch).toHaveBeenCalledTimes(1);
  });

  it("pre-selects the stored rule and its list when an app is edited, and sends them on Save", async () => {
    await edit({
      ...DNS,
      access: "listed",
      allowedEmails: ["ana@example.com", "@example.org"],
    });
    expect(
      screen.getByRole("heading", { name: "Edit app — who." }),
    ).toBeVisible();
    expect(card("listed")).toHaveTextContent("✓ Chosen");
    expect(card("everyone")).toHaveAttribute("data-dim");
    expect(screen.getByLabelText("People and domains")).toHaveValue(
      "ana@example.com\n@example.org",
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeVisible();
    await userEvent.type(
      screen.getByLabelText("People and domains"),
      "{Enter}bo@example.net",
    );
    await go();
    const body = JSON.parse(
      (vi.mocked(apiFetch).mock.calls[0]![1] as { body: string }).body,
    ) as Record<string, unknown>;
    expect(body).toMatchObject({
      access: "listed",
      allowedEmails: ["ana@example.com", "@example.org", "bo@example.net"],
    });
    expect(body).not.toHaveProperty("trust");
  });

  it("lets an edit change the rule, unlike trust and type", async () => {
    await edit({ ...DNS, access: "owner" });
    expect(card("owner")).toHaveTextContent("✓ Chosen");
    await userEvent.click(
      screen.getByRole("button", { name: "Choose Everyone" }),
    );
    await go();
    const body = JSON.parse(
      (vi.mocked(apiFetch).mock.calls[0]![1] as { body: string }).body,
    ) as Record<string, unknown>;
    expect(body).toMatchObject({ access: "everyone", allowedEmails: [] });
  });

  it("offers a passkey requirement on the access step, off by default, and sends it when ticked", async () => {
    begun();
    await toAccess();
    const tick = screen.getByRole("checkbox", {
      name: "Require a passkey to sign in",
    });
    expect(tick).not.toBeChecked();
    await userEvent.click(tick);
    await go();
    await go();
    expect(posted()).toMatchObject({ requirePasskey: true });
  });

  it("shows an app's passkey requirement when editing, and sends it turned off", async () => {
    served([{ ...DNS, requirePasskey: true }]);
    vi.mocked(apiFetch).mockResolvedValue({ client: DNS });
    renderPass({ view: "registry" }, { user: ADMIN });
    await userEvent.click(
      await screen.findByRole("button", { name: "Edit DNS" }),
    );
    await go();
    await go();
    await go();
    await go();
    const tick = screen.getByRole("checkbox", {
      name: "Require a passkey to sign in",
    });
    expect(tick).toBeChecked();
    await userEvent.click(tick);
    await go();
    await go();
    const [, init] = vi.mocked(apiFetch).mock.calls[0]!;
    expect(JSON.parse((init as { body: string }).body)).toMatchObject({
      requirePasskey: false,
    });
  });
});

describe("the rule in the list", () => {
  it("names a passkey requirement in the list", async () => {
    served([{ ...DNS, requirePasskey: true }]);
    renderPass({ view: "registry" }, { user: ADMIN });
    expect(
      await screen.findByText(
        "enroll.example.test/auth/callback · outside · confidential · passkey",
      ),
    ).toBeVisible();
  });

  it("says owner only, or how many are listed, and nothing for everyone", async () => {
    served([
      DNS,
      { ...NOTES, id: "own", name: "Mine", access: "owner" },
      {
        ...NOTES,
        id: "few",
        name: "Few",
        access: "listed",
        allowedEmails: ["a@b.test", "@c.test", "d@e.test"],
      },
    ]);
    renderPass({ view: "registry" }, { user: ADMIN });
    expect(
      await screen.findByText(
        "enroll.example.test/auth/callback · outside · confidential",
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        "notes.example.test/auth/callback · first-party · confidential · owner only",
      ),
    ).toBeVisible();
    expect(
      screen.getByText(
        "notes.example.test/auth/callback · first-party · confidential · 3 listed",
      ),
    ).toBeVisible();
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
