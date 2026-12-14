import { durationOf } from "@pawl/ui";
import { BAR } from "@pawl/ui/motion";
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from "vitest";

import { ApiError, apiFetch } from "../api";
import { api, redirectToFreshChallenge } from "../helpers";
import { catchOut, loose, tab } from "../motion";
import { restAngle, stepping, TOOTH } from "../motion/parts";
import { addPasskey, confirmWithPasskey } from "../passkeys";
import { renderPass } from "../test-kit";

vi.mock("../helpers", async (actual) => ({
  ...(await actual<typeof import("../helpers")>()),
  api: vi.fn(),
  redirectToFreshChallenge: vi.fn(),
}));

vi.mock("../api", async (actual) => ({
  ...(await actual<typeof import("../api")>()),
  apiFetch: vi.fn(),
}));

vi.mock("../motion", async (actual) => {
  const real = await actual<typeof import("../motion")>();
  return {
    ...real,
    catchOut: vi.fn(real.catchOut),
    loose: vi.fn(real.loose),
    tab: vi.fn(real.tab),
  };
});

vi.mock("../passkeys", async (actual) => ({
  ...(await actual<typeof import("../passkeys")>()),
  addPasskey: vi.fn(),
  confirmWithPasskey: vi.fn(),
  passkeysAvailable: vi.fn(() => true),
}));

const USER = {
  id: "u1",
  email: "ana@b.test",
  username: "ana_01",
  role: "USER" as const,
};

const OWNER = { ...USER, role: "ADMIN" as const };

const NOW = new Date().toISOString();

function passkey(id: string, name: string) {
  return {
    id,
    name,
    createdAt: "2026-10-12T09:00:00.000Z",
    lastUsedAt: id === "p1" ? NOW : null,
  };
}

function device(index: number, current = false) {
  return {
    id: `s${index}`,
    device: `Browser ${index}`,
    place: "Jakarta",
    createdAt: "2026-10-01T10:00:00.000Z",
    lastSeenAt: "2026-10-01T10:00:00.000Z",
    expiresAt: "2026-10-08T10:00:00.000Z",
    current,
  };
}

interface Served {
  providers?: string[];
  devices?: number;
  current?: boolean;
  apps?: number;
  passkeys?: ReturnType<typeof passkey>[];
  signIns?: { rev: string; place: string | null; method: string; at: string }[];
  session?: unknown;
}

function served(options: Served = {}): void {
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path === "/api/account") {
      return { user: USER, providers: options.providers ?? ["password"] };
    }
    if (path === "/api/sessions") {
      return {
        sessions: Array.from({ length: options.devices ?? 0 }, (_, at) =>
          device(at, options.current === true && at === 0),
        ),
      };
    }
    if (path === "/api/account/grants") {
      return {
        grants: Array.from({ length: options.apps ?? 0 }, (_, at) => ({
          clientId: `c${at}`,
          name: `App ${at}`,
          homepage: null,
          sector: "notes.example",
          scopes: ["openid", "email"],
          createdAt: "2026-10-01T10:00:00.000Z",
        })),
      };
    }
    if (path === "/api/passkeys") return { passkeys: options.passkeys ?? [] };
    if (path === "/api/account/sign-ins?page=1") {
      return { signIns: options.signIns ?? [], more: false };
    }
    if (path === "/api/session") {
      return options.session ?? { authenticated: true, user: USER };
    }
    return { ok: true };
  });
  vi.mocked(apiFetch).mockResolvedValue({ ok: true });
}

type Spy = MockInstance<Element["animate"]>;

let animate: Spy;

interface Run {
  id: string;
  finish: () => void;
}

function runs(): Run[] {
  return animate.mock.results.map((result) => result.value as unknown as Run);
}

function optionsOf(at: number): { delay: number; duration: number } {
  return animate.mock.calls[at]![1] as unknown as {
    delay: number;
    duration: number;
  };
}

function started(id: string): Run[] {
  return runs().filter((each) => each.id === id);
}

function finish(id: string): void {
  act(() => {
    for (const each of started(id)) each.finish();
  });
}

const rows = (view: string) =>
  document.querySelectorAll(`[data-view-panel='${view}'] [data-part='row']`);

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(apiFetch).mockReset();
  vi.mocked(tab).mockClear();
  vi.mocked(loose).mockClear();
  vi.mocked(catchOut).mockClear();
  vi.mocked(redirectToFreshChallenge).mockClear();
  vi.mocked(confirmWithPasskey).mockReset();
  vi.mocked(addPasskey).mockReset();
  animate = vi.spyOn(Element.prototype, "animate");
  delete document.documentElement.dataset.framing;
  window.history.replaceState(null, "", "/");
});

afterEach(() => {
  animate.mockRestore();
});

describe("the tabs", () => {
  it("has no registry tab for a visitor: the tab is absent from the page, not hidden", () => {
    served();
    renderPass({ view: "profile" }, { user: USER });
    expect(screen.getAllByRole("tab").map((each) => each.textContent)).toEqual([
      "01 PROFILE",
      "02 DEVICES",
      "03 APPS",
      "04 SECURITY",
    ]);
    expect(document.querySelector("#tab-registry")).toBeNull();
  });

  it("has a fifth tab, 05 REGISTRY, for an owner", () => {
    served();
    renderPass({ view: "profile" }, { user: OWNER });
    expect(screen.getAllByRole("tab")).toHaveLength(5);
    expect(screen.getByRole("tab", { name: "05 REGISTRY" })).toBeVisible();
  });

  it("turns to the next tab with the arrow keys, on a focused tab and with none focused", async () => {
    served();
    renderPass({ view: "profile" }, { user: USER });
    screen.getByRole("tab", { name: "01 PROFILE" }).focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(vi.mocked(tab).mock.calls.at(-1)![1]).toEqual({ from: 1, to: 2 });
    expect(document.querySelector("[data-view-panel='devices']")).toBeVisible();
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard("{ArrowRight}");
    expect(vi.mocked(tab).mock.calls.at(-1)![1]).toEqual({ from: 2, to: 3 });
    await userEvent.keyboard("{ArrowLeft}");
    expect(vi.mocked(tab).mock.calls.at(-1)![1]).toEqual({ from: 3, to: 2 });
  });

  it("leaves the arrow keys to a field, and to the pager where there is one", async () => {
    served({ devices: 5 });
    renderPass({ view: "devices" }, { user: USER });
    await screen.findByText("1 / 2");
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByText("2 / 2")).toBeVisible();
    expect(tab).not.toHaveBeenCalled();
  });
});

describe("the Konami code on the account", () => {
  it("turns neither a tab nor a page, with a tab focused or none", async () => {
    served({ devices: 5 });
    renderPass({ view: "devices" }, { user: USER });
    await screen.findByText("1 / 2");
    await waitFor(() => expect(stepping()).toBe(false));
    const code =
      "{ArrowUp}{ArrowUp}{ArrowDown}{ArrowDown}{ArrowLeft}{ArrowRight}{ArrowLeft}{ArrowRight}ba";
    screen.getByRole("tab", { name: "02 DEVICES" }).focus();
    await userEvent.keyboard(code);
    expect(screen.getByRole("tab", { name: "02 DEVICES" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.getByText("1 / 2")).toBeVisible();
    expect(tab).not.toHaveBeenCalled();
    expect(
      animate.mock.results.filter(
        (result) => (result.value as { id: string }).id === "egg-spin",
      ),
    ).toHaveLength(1);
  });

  it("turns neither with nothing focused", async () => {
    served({ devices: 5 });
    renderPass({ view: "devices" }, { user: USER });
    await screen.findByText("1 / 2");
    await waitFor(() => expect(stepping()).toBe(false));
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard(
      "{ArrowUp}{ArrowUp}{ArrowDown}{ArrowDown}{ArrowLeft}{ArrowRight}{ArrowLeft}{ArrowRight}ba",
    );
    expect(screen.getByText("1 / 2")).toBeVisible();
    expect(tab).not.toHaveBeenCalled();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByText("2 / 2")).toBeVisible();
  });
});

describe("K1 · profile", () => {
  it("signs out with the release, and shows L2 at the whole sheet", async () => {
    served();
    renderPass({ view: "profile" }, { user: USER });
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    expect(
      await screen.findByRole("heading", { name: "Signed out." }),
    ).toBeVisible();
    expect(document.documentElement.dataset.framing).toBe("WHOLE");
    expect(apiFetch).not.toHaveBeenCalled();
    expect(api).toHaveBeenCalledWith("/api/logout", {});
    const wheel = document.querySelector('[data-part="wheel"]')!;
    expect(animate.mock.contexts).toContain(wheel);
    expect(
      document.querySelector('[data-cell="session"] [data-value]'),
    ).toHaveTextContent("CLOSED");
  });

  it("strikes the holder through, then reads it as a dash", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      served();
      renderPass({ view: "profile" }, { user: USER });
      await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
      await screen.findByRole("heading", { name: "Signed out." });
      const holder = document.querySelector(
        '[data-cell="holder"] [data-value]',
      )!;
      expect(holder).toHaveTextContent("ana_01");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(300);
      });
      expect(holder).toHaveTextContent("—");
    } finally {
      vi.useRealTimers();
    }
  });

  it("goes back to the sign-in from L2 and lowers the pawl", async () => {
    served();
    renderPass({ view: "profile" }, { user: USER });
    await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
    await userEvent.click(
      await screen.findByRole("button", { name: "Sign in again" }),
    );
    expect(
      screen.getByRole("heading", { name: /Sign in to Fixture/ }),
    ).toBeVisible();
  });
});

describe("changing the password", () => {
  async function sendsTheLink(view: "profile" | "security"): Promise<void> {
    served();
    renderPass({ view }, { user: USER });
    await userEvent.click(
      await screen.findByRole("button", { name: "Change password" }),
    );
    expect(api).toHaveBeenCalledWith("/api/password/forgot", {
      email: "ana@b.test",
    });
    expect(
      await screen.findByText(
        "We sent a reset link to ana@b.test. It lasts 15 minutes.",
      ),
    ).toBeVisible();
  }

  it("sends the reset link to the account's address from the profile", async () => {
    await sendsTheLink("profile");
  });

  it("sends the reset link to the account's address from the security tab too", async () => {
    await sendsTheLink("security");
  });

  it("offers Set, not Change, when the key has no password yet", async () => {
    served();
    const serve = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, body) =>
      path === "/api/account"
        ? { user: USER, providers: ["google"] }
        : serve(path, body),
    );
    renderPass({ view: "profile" }, { user: USER });
    expect(
      await screen.findByRole("button", { name: "Set a password" }),
    ).toBeVisible();
    expect(
      screen.queryByRole("button", { name: "Change password" }),
    ).toBeNull();
  });

  it("goes to the human check when the reset link needs one, and says nothing was sent", async () => {
    served();
    const serve = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, body) => {
      if (path === "/api/password/forgot") {
        throw new ApiError(
          "Security challenge failed.",
          400,
          "challenge_failed",
        );
      }
      return serve(path, body);
    });
    renderPass({ view: "profile" }, { user: USER });
    await userEvent.click(
      await screen.findByRole("button", { name: "Change password" }),
    );
    await waitFor(() =>
      expect(redirectToFreshChallenge).toHaveBeenCalledOnce(),
    );
    expect(screen.queryByText(/We sent a reset link/)).toBeNull();
  });

  it("says why when the link could not be sent", async () => {
    served();
    const serve = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, body) => {
      if (path === "/api/password/forgot") {
        throw new ApiError(
          "Too many requests. Try again later.",
          429,
          "rate_limited",
        );
      }
      return serve(path, body);
    });
    renderPass({ view: "security" }, { user: USER });
    await userEvent.click(
      await screen.findByRole("button", { name: "Change password" }),
    );
    expect(
      await screen.findByText("Too many requests. Try again later."),
    ).toBeVisible();
  });
});

describe("K2 · devices", () => {
  it("strikes the row through and folds it before it leaves the list", async () => {
    served({ devices: 2 });
    renderPass({ view: "devices" }, { user: USER });
    const buttons = await screen.findAllByRole("button", {
      name: /^Sign out Browser/,
    });
    expect(rows("devices")).toHaveLength(2);
    await userEvent.click(buttons[0]!);
    await waitFor(() => expect(started("fold")).toHaveLength(1));
    expect(apiFetch).toHaveBeenCalledWith("/api/sessions/s0", {
      method: "DELETE",
    });
    expect(rows("devices")).toHaveLength(2);
    const order = runs().map((run) => run.id);
    expect(order.indexOf("strike")).toBeLessThan(order.indexOf("fold"));
    expect(optionsOf(order.indexOf("fold"))).toMatchObject({
      delay: 200,
      duration: 220,
    });
    finish("fold");
    expect(rows("devices")).toHaveLength(1);
    expect(await screen.findByText("Device signed out.")).toBeVisible();
  });

  it("leaves the row where it is when the sign-out is refused", async () => {
    served({ devices: 2 });
    vi.mocked(apiFetch).mockRejectedValue(
      new ApiError("Unknown session.", 404, "not_found"),
    );
    renderPass({ view: "devices" }, { user: USER });
    await userEvent.click(
      (await screen.findAllByRole("button", { name: /^Sign out Browser/ }))[0]!,
    );
    expect(await screen.findByText("Unknown session.")).toBeVisible();
    expect(started("fold")).toHaveLength(0);
    expect(rows("devices")).toHaveLength(2);
  });

  it("strikes every other row 60 ms apart for Sign out everywhere else, and keeps this device", async () => {
    served({ devices: 4, current: true });
    renderPass({ view: "devices" }, { user: USER });
    await screen.findAllByRole("button", { name: /^Sign out Browser/ });
    expect(rows("devices")).toHaveLength(3);
    await userEvent.click(
      screen.getByRole("button", { name: "Sign out everywhere else" }),
    );
    await waitFor(() => expect(started("fold")).toHaveLength(2));
    expect(api).toHaveBeenCalledWith("/api/sessions/revoke-all", {
      keepCurrent: true,
    });
    const delays = runs()
      .map((run, at) => (run.id === "strike" ? optionsOf(at).delay : null))
      .filter((delay) => delay !== null);
    expect(delays).toEqual([0, 60]);
    expect(rows("devices")).toHaveLength(3);
    expect(screen.queryByRole("heading", { name: "Signed out." })).toBeNull();
    finish("fold");
    expect(
      await screen.findByText("Signed out everywhere else."),
    ).toBeVisible();
    expect(rows("devices")).toHaveLength(1);
    expect(screen.getByText(/now · THIS DEVICE/)).toBeVisible();
    expect(screen.getByRole("heading", { name: "Devices." })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Signed out." })).toBeNull();
  });

  it("says so at once when there is no other device to fold away", async () => {
    served({ devices: 1, current: true });
    renderPass({ view: "devices" }, { user: USER });
    await screen.findByText(/now · THIS DEVICE/);
    await userEvent.click(
      screen.getByRole("button", { name: "Sign out everywhere else" }),
    );
    expect(
      await screen.findByText("Signed out everywhere else."),
    ).toBeVisible();
    expect(started("fold")).toHaveLength(0);
  });
});

describe("K3 · apps", () => {
  it("lands a DENIED stamp on the row first, then strikes it through and folds it", async () => {
    served({ apps: 2 });
    renderPass({ view: "apps" }, { user: USER });
    await userEvent.click(
      await screen.findByRole("button", { name: "Disconnect App 0" }),
    );
    await waitFor(() => expect(started("fold")).toHaveLength(1));
    expect(apiFetch).toHaveBeenCalledWith("/api/account/grants/c0", {
      method: "DELETE",
    });
    const stamp = document.querySelector(
      '[data-part="stamp"][data-kind="denied"]',
    )!;
    expect(stamp).toHaveTextContent("DENIED");
    const order = runs().map((run) => run.id);
    expect(order.indexOf("stamp")).toBeLessThan(order.indexOf("strike"));
    expect(optionsOf(order.indexOf("stamp")).duration).toBe(160);
    expect(optionsOf(order.indexOf("strike")).delay).toBe(160);
    expect(rows("apps")).toHaveLength(2);
    finish("fold");
    expect(rows("apps")).toHaveLength(1);
    expect(await screen.findByText("App 0 disconnected.")).toBeVisible();
  });

  it("links NOTE 2 to the notes: the camera goes to N and Esc brings it back", async () => {
    served({ apps: 1 });
    renderPass({ view: "apps" }, { user: USER });
    await userEvent.click(screen.getByRole("button", { name: "NOTE 2" }));
    expect(document.documentElement.dataset.framing).toBe("N");
    await userEvent.keyboard("{Escape}");
    expect(document.documentElement.dataset.framing).toBe("B");
    expect(document.querySelector("[data-view-panel='apps']")).toBeVisible();
  });
});

describe("K4 · security", () => {
  const signIns = [
    { rev: "C", place: "Jakarta", method: "passkey", at: NOW },
    { rev: "B", place: null, method: "code", at: "2026-12-01T08:00:00.000Z" },
    {
      rev: "A",
      place: "Bandung",
      method: "google",
      at: "2026-11-20T08:00:00.000Z",
    },
  ];

  it("names each passkey by what the authenticator reported, with when it was added and last used", async () => {
    served({
      passkeys: [
        passkey("p1", "iCloud Keychain"),
        passkey("p2", "Windows Hello"),
      ],
    });
    renderPass({ view: "security" }, { user: USER });
    expect(await screen.findByText("Passkey · iCloud Keychain")).toBeVisible();
    const lines = [...rows("security")].map((row) => row.textContent);
    expect(lines[0]).toContain("Added 12 Oct");
    expect(lines[0]).toContain("last used today");
    expect(lines[1]).toContain("Passkey · Windows Hello");
    expect(lines[1]).toContain("last used never");
  });

  it("puts Add a passkey first for a person with none, and says it uses the device's fingerprint, face or PIN", async () => {
    served({ passkeys: [] });
    vi.mocked(addPasskey).mockResolvedValue();
    renderPass({ view: "security" }, { user: USER });
    const panel = document.querySelector<HTMLElement>(
      "[data-view-panel='security']",
    )!;
    const call = await within(panel).findByText(/fingerprint, face or PIN/);
    expect(call).toBeVisible();
    const add = within(panel).getByRole("button", { name: "Add a passkey" });
    expect(add).toHaveAttribute("data-kind", "primary");
    const first = rows("security")[0]!;
    for (const each of [call, add]) {
      expect(
        each.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    }
    await userEvent.click(add);
    expect(await screen.findByText("Passkey added.")).toBeVisible();
    expect(addPasskey).toHaveBeenCalledOnce();
  });

  it("keeps Add a passkey below the list once the person has one", async () => {
    served({ passkeys: [passkey("p1", "iCloud Keychain")] });
    renderPass({ view: "security" }, { user: USER });
    const panel = document.querySelector<HTMLElement>(
      "[data-view-panel='security']",
    )!;
    await within(panel).findByText("Passkey · iCloud Keychain");
    expect(panel).not.toHaveTextContent(/fingerprint, face or PIN/);
    const add = within(panel).getByRole("button", { name: "Add a passkey" });
    const last = [...rows("security")].at(-1)!;
    expect(
      add.compareDocumentPosition(last) & Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();
  });

  it("offers every passkey for removal, the last one too", async () => {
    served({ passkeys: [passkey("p1", "iCloud Keychain")] });
    renderPass({ view: "security" }, { user: USER });
    const remove = await screen.findByRole("button", {
      name: "Remove passkey iCloud Keychain",
    });
    expect(remove).not.toHaveAttribute("aria-disabled");
    expect(remove).toBeEnabled();
  });

  it("fills the revision table with the recent sign-ins when Revisions moves the camera, and Esc moves back", async () => {
    served({ signIns });
    renderPass({ view: "security" }, { user: USER });
    await waitFor(() =>
      expect(
        screen.getByText("Jakarta · passkey · today", { exact: false }),
      ).toBeVisible(),
    );
    await userEvent.click(screen.getByRole("button", { name: "Revisions" }));
    expect(document.documentElement.dataset.framing).toBe("TABLE");
    const table = document.querySelector('[data-part="revisions"]')!;
    const lines = [...table.querySelectorAll("tbody tr")].map((row) =>
      [...row.querySelectorAll("td")].map((cell) => cell.textContent),
    );
    expect(lines).toHaveLength(6);
    expect(lines[0]).toEqual(["C", "Jakarta · passkey", expect.any(String)]);
    expect(lines[1]).toEqual(["B", "-- · email code", "1 Dec"]);
    expect(lines[2]).toEqual(["A", "Bandung · Google", "20 Nov"]);
    expect(lines[3]).toEqual(["", "", ""]);
    expect(
      within(
        document.querySelector("[data-view-panel='revisions']")!,
      ).getByRole("button", { name: "‹ Security" }),
    ).toBeVisible();
    await userEvent.keyboard("{Escape}");
    expect(document.documentElement.dataset.framing).toBe("B");
    expect(
      document.querySelector("[data-view-panel='security']"),
    ).toBeVisible();
  });

  it("opens the deletion from Delete…", async () => {
    served();
    renderPass({ view: "security" }, { user: USER });
    await userEvent.click(screen.getByRole("button", { name: "Delete…" }));
    expect(
      screen.getByRole("heading", { name: "Delete account." }),
    ).toBeVisible();
  });
});

describe("K5 · delete account", () => {
  async function typeName(text: string): Promise<void> {
    await userEvent.type(screen.getByLabelText("TYPE ana_01 TO CONFIRM"), text);
  }

  const deleteKey = () =>
    screen.getByRole("button", { name: "Delete for good" });

  const deletions = () =>
    vi.mocked(apiFetch).mock.calls.filter(([path]) => path === "/api/account");

  it("stays inert, and does nothing when pressed, until the typed name matches", async () => {
    served();
    renderPass({ view: "delete" }, { user: USER });
    expect(deleteKey()).toHaveAttribute("aria-disabled", "true");
    await userEvent.click(deleteKey());
    expect(deletions()).toHaveLength(0);
    await typeName("ana_0");
    expect(deleteKey()).toHaveAttribute("aria-disabled", "true");
    expect(screen.getByText("One more letter.")).toBeVisible();
    await userEvent.click(deleteKey());
    expect(deletions()).toHaveLength(0);
    await typeName("1");
    expect(deleteKey()).not.toHaveAttribute("aria-disabled");
  });

  it("says when what was typed is not the name", async () => {
    served();
    renderPass({ view: "delete" }, { user: USER });
    await typeName("bob");
    expect(screen.getByText("That is not your username.")).toBeVisible();
    expect(deleteKey()).toHaveAttribute("aria-disabled", "true");
  });

  it("grinds the cut, goes to the whole sheet and shows that the key is gone", async () => {
    served();
    renderPass({ view: "delete" }, { user: USER });
    await typeName("ana_01");
    await userEvent.click(deleteKey());
    expect(
      await screen.findByRole("heading", { name: "This key is gone." }),
    ).toBeVisible();
    expect(deletions()).toEqual([
      [
        "/api/account",
        {
          method: "DELETE",
          body: JSON.stringify({
            confirmEmail: "ana@b.test",
            confirmUsername: "ana_01",
          }),
        },
      ],
    ]);
    const chip = document.querySelector('[data-part="chip"]')!;
    expect(animate.mock.contexts).toContain(chip);
    expect(document.documentElement.dataset.framing).toBe("WHOLE");
  });
});

describe("a list is read again when its section opens", () => {
  function reads(path: string): number {
    return vi.mocked(api).mock.calls.filter(([each]) => each === path).length;
  }

  function failFirst(path: string): void {
    const inner = vi.mocked(api).getMockImplementation()!;
    let refused = false;
    vi.mocked(api).mockImplementation((async (
      each: string,
      ...rest: unknown[]
    ) => {
      if (each === path && !refused) {
        refused = true;
        throw new ApiError("No connection. Try again.", 0, "offline");
      }
      return (inner as (...args: unknown[]) => unknown)(each, ...rest);
    }) as typeof api);
  }

  it("shows the devices that signed in after this page loaded", async () => {
    served({ devices: 1, current: true });
    renderPass({ view: "profile" }, { user: USER });
    await waitFor(() => expect(reads("/api/sessions")).toBe(1));
    served({ devices: 3, current: true });
    await userEvent.click(screen.getByRole("tab", { name: "02 DEVICES" }));
    await waitFor(() => expect(rows("devices")).toHaveLength(3));
    expect(reads("/api/sessions")).toBe(2);
  });

  it("shows the apps connected after this page loaded", async () => {
    served({ apps: 0 });
    renderPass({ view: "profile" }, { user: USER });
    await waitFor(() => expect(reads("/api/account/grants")).toBe(1));
    served({ apps: 2 });
    await userEvent.click(screen.getByRole("tab", { name: "03 APPS" }));
    await waitFor(() => expect(rows("apps")).toHaveLength(2));
    expect(reads("/api/account/grants")).toBe(2);
  });

  it("shows the passkeys and the sign-ins made after this page loaded", async () => {
    served();
    renderPass({ view: "profile" }, { user: USER });
    await waitFor(() => expect(reads("/api/passkeys")).toBe(1));
    served({
      passkeys: [passkey("p1", "iCloud Keychain")],
      signIns: [{ rev: "A", place: "Jakarta", method: "passkey", at: NOW }],
    });
    await userEvent.click(screen.getByRole("tab", { name: "04 SECURITY" }));
    expect(await screen.findByText("Passkey · iCloud Keychain")).toBeVisible();
    expect(
      await within(
        document.querySelector("[data-view-panel='security']")!,
      ).findByText(/Jakarta · passkey/u),
    ).toBeVisible();
  });

  it("shows the linked sign-ins made after this page loaded", async () => {
    served({ providers: ["password"] });
    renderPass({ view: "devices" }, { user: USER });
    await waitFor(() => expect(reads("/api/account")).toBe(1));
    served({ providers: ["password", "google"] });
    await userEvent.click(screen.getByRole("tab", { name: "01 PROFILE" }));
    expect(
      await within(
        document.querySelector("[data-view-panel='profile']")!,
      ).findByText("Google"),
    ).toBeVisible();
    expect(reads("/api/account")).toBe(2);
  });

  it("tries the account again when it opens after a first read that failed", async () => {
    served({ providers: ["password", "github"] });
    failFirst("/api/account");
    renderPass({ view: "devices" }, { user: USER });
    await waitFor(() => expect(reads("/api/account")).toBe(1));
    await userEvent.click(screen.getByRole("tab", { name: "01 PROFILE" }));
    expect(
      await within(
        document.querySelector("[data-view-panel='profile']")!,
      ).findByText("GitHub"),
    ).toBeVisible();
    expect(reads("/api/account")).toBe(2);
  });

  it("tries a list again when the first read failed", async () => {
    served({ devices: 2, current: true });
    failFirst("/api/sessions");
    renderPass({ view: "profile" }, { user: USER });
    await waitFor(() => expect(reads("/api/sessions")).toBe(1));
    await userEvent.click(screen.getByRole("tab", { name: "02 DEVICES" }));
    await waitFor(() => expect(rows("devices")).toHaveLength(2));
    expect(reads("/api/sessions")).toBe(2);
  });

  it("reads a list once when the page opens on its section", async () => {
    served({ devices: 2, passkeys: [passkey("p1", "iCloud Keychain")] });
    const onDevices = renderPass({ view: "devices" }, { user: USER });
    await waitFor(() => expect(rows("devices")).toHaveLength(2));
    expect(reads("/api/sessions")).toBe(1);
    onDevices.unmount();

    vi.mocked(api).mockClear();
    const onProfile = renderPass({ view: "profile" }, { user: USER });
    expect(
      await within(
        document.querySelector("[data-view-panel='profile']")!,
      ).findByText("Set · hashed on your device"),
    ).toBeVisible();
    expect(reads("/api/account")).toBe(1);
    onProfile.unmount();

    vi.mocked(api).mockClear();
    renderPass({ view: "security" }, { user: USER });
    expect(await screen.findByText("Passkey · iCloud Keychain")).toBeVisible();
    expect(reads("/api/passkeys")).toBe(1);
  });
});

describe("X7 · the safety catch", () => {
  const unconfirmed = () =>
    new ApiError("Confirm it is you to go on.", 409, "confirmation_required");

  function refuseOnce(): void {
    let confirmed = false;
    vi.mocked(confirmWithPasskey).mockImplementation(async () => {
      confirmed = true;
    });
    vi.mocked(apiFetch).mockImplementation(async (path: string) => {
      if (path === "/api/passkeys/p1" && !confirmed) throw unconfirmed();
      return { ok: true };
    });
  }

  const removals = () =>
    vi
      .mocked(apiFetch)
      .mock.calls.filter(([path]) => path === "/api/passkeys/p1");

  async function remove(): Promise<void> {
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Remove passkey iCloud Keychain",
      }),
    );
  }

  it("opens on a 409: the pin drops in, the hub reads LOCK, and the choices are a passkey or an email code", async () => {
    served({ passkeys: [passkey("p1", "iCloud Keychain")] });
    refuseOnce();
    renderPass({ view: "security" }, { user: USER });
    await remove();
    expect(
      await screen.findByRole("heading", { name: "Confirm it’s you." }),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Use a passkey" })).toBeVisible();
    expect(
      screen.getByRole("button", { name: "Email me a code" }),
    ).toBeVisible();
    expect(document.querySelector('[data-part="hub"]')).toHaveTextContent(
      "LOCK",
    );
    expect(screen.getByText("SAFETY CATCH · REMOVE A PASSKEY")).toBeVisible();
    const pin = document.querySelector('[data-part="pin"]')!;
    expect(animate.mock.contexts).toContain(pin);
    expect(removals()).toHaveLength(1);
  });

  it("raises the camera to LOCK, holds the pin and the rod until it has got there, and lowers it to B on the way out", async () => {
    served({ passkeys: [passkey("p1", "iCloud Keychain")] });
    refuseOnce();
    renderPass({ view: "security" }, { user: USER });
    expect(document.documentElement.dataset.framing).toBe("B");
    await remove();
    await screen.findByRole("heading", { name: "Confirm it’s you." });
    expect(document.documentElement.dataset.framing).toBe("LOCK");
    const wait = durationOf("B", "LOCK");
    for (const part of ["pin", "edge-pin"]) {
      const el = document.querySelector(`[data-part="${part}"]`)!;
      const first = animate.mock.contexts.indexOf(el);
      expect(first, part).toBeGreaterThanOrEqual(0);
      expect(optionsOf(first).delay, part).toBe(wait + BAR.pin.in[0]);
      expect(optionsOf(first).duration, part).toBe(BAR.pin.in[1]);
    }
    await userEvent.click(screen.getByRole("button", { name: "‹ Security" }));
    await screen.findByRole("heading", { name: "Security." });
    expect(document.documentElement.dataset.framing).toBe("B");
  });

  const KONAMI =
    "{ArrowUp}{ArrowUp}{ArrowDown}{ArrowDown}{ArrowLeft}{ArrowRight}{ArrowLeft}{ArrowRight}ba";

  const eggs: {
    name: string;
    go: () => Promise<void> | void;
    began: () => boolean;
  }[] = [
    {
      name: "the Konami code",
      go: () => userEvent.keyboard(KONAMI),
      began: () => started("egg-spin").length > 0,
    },
    {
      name: "a wheel turned by hand",
      go: () => {
        const wheel = document.querySelector('[data-part="wheel"] path')!;
        fireEvent.pointerDown(wheel, { button: 0, clientX: 0, clientY: -100 });
        fireEvent.pointerMove(document, { clientX: 26, clientY: -97 });
        fireEvent.pointerUp(document);
      },
      began: () => {
        const turned = restAngle(
          document.querySelector('[data-part="wheel"]')!,
        );
        return turned % TOOTH !== 0;
      },
    },
    {
      name: "a tap on the pawl",
      go: () => {
        fireEvent.click(document.querySelector('[data-part="pawl"] path')!);
      },
      began: () =>
        document.documentElement.dataset.framing !== "LOCK" &&
        restAngle(document.querySelector('[data-part="pawl"]')!) === 0,
    },
    {
      name: "the command line",
      go: () => {
        fireEvent.keyDown(document, { key: "9", ctrlKey: true });
      },
      began: () => document.querySelector('[data-egg="command"]') !== null,
    },
  ];

  it.each(eggs)(
    "starts no egg while the pin is in, so nothing can lift or turn the pawl into it ($name), and starts it again once the pin is out",
    async ({ go, began }) => {
      served({ passkeys: [passkey("p1", "iCloud Keychain")] });
      refuseOnce();
      renderPass({ view: "security" }, { user: USER });
      await remove();
      await screen.findByRole("heading", { name: "Confirm it’s you." });
      finish("");
      await waitFor(() => expect(stepping()).toBe(false));
      await go();
      expect(began()).toBe(false);
      expect(restAngle(document.querySelector('[data-part="pawl"]')!)).toBe(0);
      expect(
        restAngle(document.querySelector('[data-part="wheel"]')!) % TOOTH,
      ).toBe(0);
      await userEvent.click(screen.getByRole("button", { name: "‹ Security" }));
      await screen.findByRole("heading", { name: "Security." });
      finish("");
      await waitFor(() => expect(stepping()).toBe(false));
      (document.activeElement as HTMLElement).blur();
      await go();
      expect(began()).toBe(true);
    },
  );

  it("retries the call once after the confirmation, with no extra press, and lifts the pin out", async () => {
    served({ passkeys: [passkey("p1", "iCloud Keychain")] });
    refuseOnce();
    renderPass({ view: "security" }, { user: USER });
    await remove();
    await userEvent.click(
      await screen.findByRole("button", { name: "Use a passkey" }),
    );
    await waitFor(() => expect(removals()).toHaveLength(2));
    expect(removals()[1]).toEqual(removals()[0]);
    expect(removals()[0]).toEqual(["/api/passkeys/p1", { method: "DELETE" }]);
    expect(confirmWithPasskey).toHaveBeenCalledOnce();
    await waitFor(() => expect(started("fold")).toHaveLength(1));
    expect(
      document.querySelector("[data-view-panel='security']"),
    ).toBeVisible();
    const pin = document.querySelector('[data-part="pin"]')!;
    const out = animate.mock.calls.filter(
      (call, at) =>
        animate.mock.contexts[at] === pin &&
        (call[0] as unknown as Keyframe[]).length === 1 &&
        (call[0] as unknown as Keyframe[])[0]?.opacity === 0,
    );
    expect(out).toHaveLength(1);
    const rod = document.querySelector('[data-part="edge-pin"]')!;
    expect(animate.mock.contexts.filter((each) => each === rod)).toHaveLength(
      2,
    );
    finish("fold");
    expect(rows("security")).toHaveLength(3);
    expect(await screen.findByText("Passkey removed.")).toBeVisible();
    expect(removals()).toHaveLength(2);
  });

  it("returns to the section on a cancel, and the call is not repeated", async () => {
    served({ passkeys: [passkey("p1", "iCloud Keychain")] });
    refuseOnce();
    renderPass({ view: "security" }, { user: USER });
    await remove();
    await userEvent.click(
      await screen.findByRole("button", { name: "‹ Security" }),
    );
    expect(screen.getByRole("heading", { name: "Security." })).toBeVisible();
    expect(removals()).toHaveLength(1);
    expect(confirmWithPasskey).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")?.textContent ?? "").toBe("");
  });

  it("returns to the section on Esc, and the call is not repeated", async () => {
    served({ passkeys: [passkey("p1", "iCloud Keychain")] });
    refuseOnce();
    renderPass({ view: "security" }, { user: USER });
    await remove();
    await screen.findByRole("heading", { name: "Confirm it’s you." });
    await userEvent.keyboard("{Escape}");
    expect(screen.getByRole("heading", { name: "Security." })).toBeVisible();
    expect(removals()).toHaveLength(1);
  });

  it("stays on the catch and says so when the passkey sheet is closed", async () => {
    served({ passkeys: [passkey("p1", "iCloud Keychain")] });
    refuseOnce();
    vi.mocked(confirmWithPasskey).mockRejectedValue(
      Object.assign(new Error("closed"), { name: "NotAllowedError" }),
    );
    renderPass({ view: "security" }, { user: USER });
    await remove();
    await userEvent.click(
      await screen.findByRole("button", { name: "Use a passkey" }),
    );
    expect(
      await screen.findByText("No passkey used. Nothing was sent."),
    ).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Confirm it’s you." }),
    ).toBeVisible();
    expect(removals()).toHaveLength(1);
  });

  it("offers the email code when the key has no passkey to confirm with", async () => {
    served({ passkeys: [passkey("p1", "iCloud Keychain")] });
    refuseOnce();
    vi.mocked(confirmWithPasskey).mockRejectedValue(
      new ApiError("There is no passkey to confirm with.", 409, "no_passkey"),
    );
    renderPass({ view: "security" }, { user: USER });
    await remove();
    await userEvent.click(
      await screen.findByRole("button", { name: "Use a passkey" }),
    );
    expect(
      await screen.findByText(/no passkey yet\. Email a code instead/),
    ).toBeVisible();
  });

  it("says a removal cannot be undone", async () => {
    served({ passkeys: [passkey("p1", "iCloud Keychain")] });
    refuseOnce();
    renderPass({ view: "security" }, { user: USER });
    await remove();
    expect(
      await screen.findByText(
        "This can’t be undone, so we ask again. Good for 5 minutes.",
      ),
    ).toBeVisible();
  });

  it("only asks for a fresh check when what is asked can be undone", async () => {
    served();
    vi.mocked(addPasskey).mockRejectedValue(unconfirmed());
    renderPass({ view: "security" }, { user: USER });
    await userEvent.click(
      await screen.findByRole("button", { name: "Add a passkey" }),
    );
    expect(
      await screen.findByText(
        "This one needs a fresh check. Good for 5 minutes.",
      ),
    ).toBeVisible();
    expect(screen.getByText("SAFETY CATCH · ADD A PASSKEY")).toBeVisible();
  });
});

describe("L3 · the key slipped", () => {
  async function slip(event: () => void): Promise<void> {
    await act(async () => {
      event();
    });
  }

  it("on a pageshow from the cache after the session ended elsewhere: shows L3 and leaves no list action", async () => {
    served({
      devices: 2,
      apps: 1,
      passkeys: [passkey("p1", "iCloud Keychain")],
      signIns: [
        { rev: "B", place: "Jakarta", method: "passkey", at: NOW },
        { rev: "A", place: "Bandung", method: "code", at: NOW },
      ],
      session: { authenticated: false },
    });
    renderPass({ view: "devices" }, { user: USER });
    await screen.findAllByRole("button", { name: /^Sign out Browser/ });
    expect(rows("devices")).toHaveLength(2);
    const table = () =>
      [...document.querySelectorAll("[data-part='revisions'] tbody td")].map(
        (cell) => cell.textContent,
      );
    await waitFor(() => expect(table()).toContain("Jakarta · passkey"));
    expect(table()).toHaveLength(18);
    expect(table().filter((text) => text !== "")).toHaveLength(6);
    await slip(() => {
      const event = new Event("pageshow") as PageTransitionEvent;
      Object.defineProperty(event, "persisted", { value: true });
      window.dispatchEvent(event);
    });
    expect(
      await screen.findByRole("heading", { name: "Your session ended." }),
    ).toBeVisible();
    expect(document.querySelectorAll("[data-part='row']")).toHaveLength(0);
    expect(document.querySelector("[data-view-panel='devices']")).toBeNull();
    expect(
      screen.queryByRole("button", { name: /^Sign out Browser/ }),
    ).toBeNull();
    expect(screen.queryByRole("button", { name: /^Disconnect/ })).toBeNull();
    expect(
      screen.queryByRole("button", { name: /^Remove passkey/ }),
    ).toBeNull();
    expect(document.querySelector('[data-part="hub"]')).toHaveTextContent(
      "SLIP",
    );
    expect(
      document.querySelector('[data-cell="session"] [data-value]'),
    ).toHaveTextContent("ENDED");
    expect(
      document.querySelector('[data-cell="holder"] [data-value]'),
    ).toHaveTextContent("ana_01");
    expect(table()).toHaveLength(18);
    expect(table().filter((text) => text !== "")).toEqual([]);
  });

  it("runs the slip as well as the pin's lift when the key slips while the safety catch is open", async () => {
    served({
      passkeys: [passkey("p1", "iCloud Keychain")],
      session: { authenticated: false },
    });
    vi.mocked(apiFetch).mockRejectedValue(
      new ApiError("Confirm it is you to go on.", 409, "confirmation_required"),
    );
    renderPass({ view: "security" }, { user: USER });
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Remove passkey iCloud Keychain",
      }),
    );
    await screen.findByRole("heading", { name: "Confirm it’s you." });
    vi.mocked(catchOut).mockClear();
    vi.mocked(loose).mockClear();
    await slip(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(
      await screen.findByRole("heading", { name: "Your session ended." }),
    ).toBeVisible();
    expect(catchOut).toHaveBeenCalledOnce();
    expect(loose).toHaveBeenCalledOnce();
    expect(document.querySelector('[data-part="hub"]')).toHaveTextContent(
      "SLIP",
    );
  });

  async function openCatch(): Promise<void> {
    served({
      passkeys: [passkey("p1", "iCloud Keychain")],
      session: { authenticated: false },
    });
    vi.mocked(apiFetch).mockRejectedValue(
      new ApiError("Confirm it is you to go on.", 409, "confirmation_required"),
    );
    renderPass({ view: "security" }, { user: USER });
    await userEvent.click(
      await screen.findByRole("button", {
        name: "Remove passkey iCloud Keychain",
      }),
    );
    await screen.findByRole("heading", { name: "Confirm it’s you." });
  }

  function barsOf(
    animate: MockInstance<typeof Element.prototype.animate>,
    part: string,
  ): { keys: Keyframe[]; delay: number; duration: number }[] {
    return animate.mock.calls.flatMap(([keys, options], at) => {
      const el = animate.mock.contexts[at] as Element;
      if (el.getAttribute("data-part") !== part) return [];
      const timing = options as KeyframeAnimationOptions;
      return [
        {
          keys: keys as Keyframe[],
          delay: Number(timing.delay ?? 0),
          duration: Number(timing.duration),
        },
      ];
    });
  }

  it("takes the pin and the rod out when the browser goes back out of the safety catch", async () => {
    await openCatch();
    vi.mocked(catchOut).mockClear();
    const animate = vi.spyOn(Element.prototype, "animate");
    try {
      window.history.pushState(null, "", "/key/devices");
      await act(async () => {
        window.dispatchEvent(new PopStateEvent("popstate"));
      });
      await waitFor(() =>
        expect(
          document.querySelector("[data-view-panel='devices']"),
        ).toBeVisible(),
      );
      expect(catchOut).toHaveBeenCalledOnce();
      for (const part of ["pin", "edge-pin"]) {
        const out = barsOf(animate, part).filter(
          ({ keys }) => keys.at(-1)?.opacity === 0,
        );
        expect(out, part).toHaveLength(1);
        expect(out[0]!.delay, part).toBe(0);
        expect(out[0]!.duration, part).toBe(BAR.pin.out[1]);
      }
    } finally {
      animate.mockRestore();
    }
  });

  it("starts the loose pawl's lift only once the pin and the rod are gone, when the key slips in the safety catch", async () => {
    await openCatch();
    const animate = vi.spyOn(Element.prototype, "animate");
    try {
      await slip(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(
        await screen.findByRole("heading", { name: "Your session ended." }),
      ).toBeVisible();
      const gone = BAR.pin.out[0] + BAR.pin.out[1];
      for (const part of ["pin", "edge-pin"]) {
        const out = barsOf(animate, part).filter(
          ({ keys }) => keys.at(-1)?.opacity === 0,
        );
        expect(out, part).toHaveLength(1);
        expect(out[0]!.delay + out[0]!.duration, part).toBe(gone);
      }
      const lifts = barsOf(animate, "pawl");
      expect(lifts.length).toBeGreaterThan(0);
      for (const lift of lifts) expect(lift.delay).toBeGreaterThanOrEqual(gone);
    } finally {
      animate.mockRestore();
    }
  });

  it("reads the session again when the tab becomes visible, and not while it is hidden", async () => {
    served({ session: { authenticated: false } });
    renderPass({ view: "profile" }, { user: USER });
    const reads = () =>
      vi.mocked(api).mock.calls.filter(([path]) => path === "/api/session")
        .length;
    const visible = vi.spyOn(document, "visibilityState", "get");
    try {
      await waitFor(() => expect(reads()).toBe(1));
      visible.mockReturnValue("hidden");
      await slip(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(reads()).toBe(1);
      expect(
        screen.queryByRole("heading", { name: "Your session ended." }),
      ).toBeNull();
      visible.mockReturnValue("visible");
      await slip(() => document.dispatchEvent(new Event("visibilitychange")));
      expect(
        await screen.findByRole("heading", { name: "Your session ended." }),
      ).toBeVisible();
      expect(reads()).toBe(2);
    } finally {
      visible.mockRestore();
    }
  });

  it("pans to the sign-in with the section to come back to, and comes back to it after the sign-in", async () => {
    served({ session: { authenticated: false } });
    renderPass({ view: "devices" }, { user: USER });
    await slip(() => document.dispatchEvent(new Event("visibilitychange")));
    expect(screen.getByText(/land back on Devices/)).toBeVisible();
    await userEvent.click(
      screen.getByRole("button", { name: "Sign in again" }),
    );
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(
      screen.getByRole("heading", { name: /Sign in to Fixture/ }),
    ).toBeVisible();
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path === "/api/session") return { authenticated: true, user: USER };
      if (path === "/api/account") return { user: USER, providers: [] };
      return { sessions: [], grants: [], passkeys: [], signIns: [] };
    });
    await slip(() => document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() =>
      expect(
        document.querySelector("[data-view-panel='devices']"),
      ).toBeVisible(),
    );
    expect(document.documentElement.dataset.framing).toBe("B");
  });

  it("lets go of the way back when the person leaves", async () => {
    served({ session: { authenticated: false } });
    renderPass({ view: "devices" }, { user: USER });
    await slip(() => document.dispatchEvent(new Event("visibilitychange")));
    await userEvent.click(
      await screen.findByRole("button", { name: "‹ Leave" }),
    );
    expect(
      screen.getByRole("heading", { name: /Sign in to Fixture/ }),
    ).toBeVisible();
  });

  it("follows the person back when the session is there again, without a second sign-in", async () => {
    served({ session: { authenticated: false } });
    renderPass({ view: "apps" }, { user: USER });
    await slip(() => document.dispatchEvent(new Event("visibilitychange")));
    await screen.findByRole("heading", { name: "Your session ended." });
    served({ session: { authenticated: true, user: USER } });
    await slip(() => document.dispatchEvent(new Event("visibilitychange")));
    await waitFor(() =>
      expect(document.querySelector("[data-view-panel='apps']")).toBeVisible(),
    );
  });
});
