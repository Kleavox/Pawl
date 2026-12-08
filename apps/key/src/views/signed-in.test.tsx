import { act, screen, waitFor, within } from "@testing-library/react";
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
import { api } from "../helpers";
import { renderPass } from "../test-kit";

let animate: MockInstance<Element["animate"]>;

function finish(id: string): void {
  const running = animate.mock.results
    .map(
      (result) => result.value as unknown as { id: string; finish: () => void },
    )
    .filter((each) => each.id === id);
  act(() => {
    for (const each of running) each.finish();
  });
}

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

function device(index: number, current = false) {
  return {
    id: `s${index}`,
    device: "Chrome on Windows",
    place: null,
    createdAt: "2026-10-01T10:00:00.000Z",
    lastSeenAt: "2026-10-01T10:00:00.000Z",
    expiresAt: "2026-10-08T10:00:00.000Z",
    current,
  };
}

function served(options: {
  devices?: number;
  current?: boolean;
  apps?: number;
}): void {
  const sessions = Array.from({ length: options.devices ?? 0 }, (_, index) =>
    device(index, options.current === true && index === 0),
  );
  const grants = Array.from({ length: options.apps ?? 0 }, (_, index) => ({
    clientId: `c${index}`,
    name: `App ${index}`,
    homepage: null,
    sector: "notes.example",
    scopes: ["openid", "email"],
    createdAt: "2026-10-01T10:00:00.000Z",
  }));
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path === "/api/account") return { user: USER, providers: ["password"] };
    if (path === "/api/sessions") return { sessions };
    if (path === "/api/account/grants") return { grants };
    return { ok: true };
  });
  vi.mocked(apiFetch).mockResolvedValue({ ok: true });
}

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(apiFetch).mockReset();
  animate = vi.spyOn(Element.prototype, "animate");
});

afterEach(() => {
  animate.mockRestore();
});

function findSignOuts(): Promise<HTMLElement[]> {
  return screen.findAllByRole("button", { name: /^Sign out .*signed in/ });
}

describe("an account whose session ended", () => {
  const signInFirst = () => new ApiError("Sign in first.", 401, "unauthorized");

  it("shows that the key slipped when a section cannot be read for it", async () => {
    served({});
    const serve = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, body) => {
      if (path === "/api/sessions") throw signInFirst();
      return serve(path, body);
    });
    renderPass({ view: "devices" }, { user: USER });
    expect(
      await screen.findByRole("heading", { name: "Your session ended." }),
    ).toBeVisible();
    expect(screen.getByText(/land back on Devices/)).toBeVisible();
  });

  it("shows that the key slipped when a step is refused for it", async () => {
    served({ devices: 2 });
    vi.mocked(apiFetch).mockRejectedValue(signInFirst());
    renderPass({ view: "devices" }, { user: USER });
    await userEvent.click((await findSignOuts())[1]!);
    expect(
      await screen.findByRole("heading", { name: "Your session ended." }),
    ).toBeVisible();
  });

  it("notices when the tab comes back after the session ended elsewhere", async () => {
    served({});
    const serve = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, body) =>
      path === "/api/session" ? { authenticated: false } : serve(path, body),
    );
    renderPass({ view: "profile" }, { user: USER });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(
      await screen.findByRole("heading", { name: "Your session ended." }),
    ).toBeVisible();
  });

  it("notices when the tab comes back signed in elsewhere", async () => {
    served({});
    const serve = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(async (path, body) =>
      path === "/api/session"
        ? { authenticated: true, user: USER }
        : serve(path, body),
    );
    const { container } = renderPass({ view: "methods" }, { user: null });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() =>
      expect(
        container.querySelector("[data-view-panel='profile']"),
      ).toBeVisible(),
    );
  });
});

describe("the account", () => {
  it("opens each section from its tab", async () => {
    served({});
    renderPass({ view: "profile" }, { user: USER });
    await userEvent.click(screen.getByRole("tab", { name: "03 APPS" }));
    expect(screen.getByRole("heading", { name: "Apps." })).toBeVisible();
  });

  it("shows three devices a page with a pager that reads 1 / 3 and moves with its arrows and the keys", async () => {
    served({ devices: 7 });
    renderPass({ view: "devices" }, { user: USER });
    expect(await findSignOuts()).toHaveLength(3);
    expect(screen.getByText("1 / 3")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Next page" }));
    expect(screen.getByText("2 / 3")).toBeVisible();
    await userEvent.keyboard("{ArrowRight}");
    expect(screen.getByText("3 / 3")).toBeVisible();
    await userEvent.keyboard("{ArrowLeft}");
    expect(screen.getByText("2 / 3")).toBeVisible();
  });

  it("keeps focus on a pager step that has nowhere to go, marks it aria-disabled and pages no further", async () => {
    served({ devices: 7 });
    renderPass({ view: "devices" }, { user: USER });
    expect(await screen.findByText("1 / 3")).toBeVisible();
    const previous = screen.getByRole("button", { name: "Previous page" });
    const next = screen.getByRole("button", { name: "Next page" });
    expect(previous).toHaveAttribute("aria-disabled", "true");
    expect(previous).not.toHaveAttribute("disabled");
    expect(next).not.toHaveAttribute("aria-disabled");
    await userEvent.click(next);
    await userEvent.click(next);
    expect(screen.getByText("3 / 3")).toBeVisible();
    expect(next).toHaveAttribute("aria-disabled", "true");
    expect(next).not.toHaveAttribute("disabled");
    expect(next).toHaveFocus();
    await userEvent.click(next);
    await userEvent.keyboard("{Enter}");
    expect(screen.getByText("3 / 3")).toBeVisible();
    expect(next).toHaveFocus();
    await userEvent.click(previous);
    expect(screen.getByText("2 / 3")).toBeVisible();
    expect(next).not.toHaveAttribute("aria-disabled");
  });

  it("leaves Alt with an arrow to the browser, it does not page", async () => {
    served({ devices: 7 });
    renderPass({ view: "devices" }, { user: USER });
    expect(await screen.findByText("1 / 3")).toBeVisible();
    await userEvent.keyboard("{Alt>}{ArrowRight}{/Alt}");
    expect(screen.getByText("1 / 3")).toBeVisible();
  });

  it("draws no pager for one page", async () => {
    served({ devices: 3 });
    renderPass({ view: "devices" }, { user: USER });
    expect(await findSignOuts()).toHaveLength(3);
    expect(document.querySelector('[data-part="pager"]')).toBeNull();
  });

  it("steps back a page when the last device on the last page has folded away", async () => {
    served({ devices: 4 });
    renderPass({ view: "devices", page: 1 }, { user: USER });
    await userEvent.click((await findSignOuts())[0]!);
    await waitFor(() => expect(animate).toHaveBeenCalled());
    finish("fold");
    await waitFor(() =>
      expect(document.querySelector('[data-part="pager"]')).toBeNull(),
    );
    expect(await findSignOuts()).toHaveLength(3);
  });

  it("marks this device and gives it no Sign out of its own", async () => {
    served({ devices: 2, current: true });
    renderPass({ view: "devices" }, { user: USER });
    expect(await findSignOuts()).toHaveLength(1);
    expect(screen.getByText(/now · THIS DEVICE/)).toBeVisible();
  });

  it("says so on Devices when no device is signed in", async () => {
    served({ devices: 0 });
    renderPass({ view: "devices" }, { user: USER });
    expect(await screen.findByText("No device is signed in.")).toBeVisible();
    expect(document.querySelector('[data-part="pager"]')).toBeNull();
  });

  it("says so when no outside app is connected", async () => {
    served({ apps: 0 });
    renderPass({ view: "apps" }, { user: USER });
    expect(
      await screen.findByText("No outside app is connected yet."),
    ).toBeVisible();
  });

  it("pages the apps three at a time too", async () => {
    served({ apps: 4 });
    renderPass({ view: "apps" }, { user: USER });
    expect(
      await screen.findAllByRole("button", { name: /^Disconnect/ }),
    ).toHaveLength(3);
    expect(screen.getByText("1 / 2")).toBeVisible();
  });

  it("never sets a password shorter than twelve characters", async () => {
    served({});
    const { container } = renderPass({ view: "profile-key" }, { user: USER });
    const key = within(
      container.querySelector<HTMLElement>("[data-view-panel='profile-key']")!,
    );
    await userEvent.type(key.getByLabelText("New password"), "abc");
    await userEvent.type(key.getByLabelText("Confirm password"), "abc");
    await userEvent.click(screen.getByRole("button", { name: /^Save/ }));
    expect(key.getByRole("alert")).toHaveTextContent(
      "Use at least 12 characters.",
    );
    expect(api).not.toHaveBeenCalledWith(
      "/api/account/password",
      expect.anything(),
    );
  });

  it("says so on Devices when the devices could not be read, and reads them again on request", async () => {
    served({ devices: 2 });
    const serve = vi.mocked(api).getMockImplementation()!;
    let failing = true;
    vi.mocked(api).mockImplementation(
      async (path: string, body?: Record<string, unknown>) => {
        if (path === "/api/sessions" && failing) {
          throw new Error("The devices could not be read.");
        }
        return serve(path, body);
      },
    );
    renderPass({ view: "profile" }, { user: USER });
    await userEvent.click(screen.getByRole("tab", { name: "02 DEVICES" }));
    expect(
      await screen.findByText("The devices could not be read."),
    ).toBeVisible();
    failing = false;
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await findSignOuts()).toHaveLength(2);
  });

  it("says so on Apps when the apps could not be read", async () => {
    served({ apps: 1 });
    const serve = vi.mocked(api).getMockImplementation()!;
    vi.mocked(api).mockImplementation(
      async (path: string, body?: Record<string, unknown>) => {
        if (path === "/api/account/grants") {
          throw new Error("The apps could not be read.");
        }
        return serve(path, body);
      },
    );
    renderPass({ view: "profile" }, { user: USER });
    await userEvent.click(screen.getByRole("tab", { name: "03 APPS" }));
    expect(
      await screen.findByText("The apps could not be read."),
    ).toBeVisible();
  });

  it("names the username, the email, the password and the linked sign-ins", async () => {
    served({});
    vi.mocked(api).mockImplementation(async (path: string) => {
      if (path === "/api/account") {
        return { user: USER, providers: ["password", "google", "github"] };
      }
      return { ok: true };
    });
    renderPass({ view: "profile" }, { user: USER });
    const rows = () =>
      [
        ...document.querySelectorAll(
          "[data-view-panel='profile'] [data-part='row']",
        ),
      ].map((row) => row.textContent);
    await waitFor(() => expect(rows()[3]).toContain("Google · GitHub"));
    expect(rows()[0]).toContain("Username");
    expect(rows()[0]).toContain("ana_01");
    expect(rows()[1]).toContain("ana@b.test");
    expect(rows()[2]).toContain("Set · hashed on your device");
  });
});
