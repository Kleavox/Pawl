import { transformFor, type Viewport } from "@pawl/ui";
import { EASE } from "@pawl/ui/motion";
import { FIT_SCRIPT, FIT_SCRIPT_HASH } from "@pawl/ui/fit-script";
import { act, render as draw, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import headers from "../public/_headers?raw";
import indexHtml from "../index.html?raw";

import { ApiError } from "./api";
import { departTo } from "./depart";
import { initialMode } from "./flow";
import { KeyPage } from "./KeyPage";
import { api } from "./helpers";
import { pullBack, tab } from "./motion";
import { stepping } from "./motion/parts";
import { render } from "./prerender";
import { renderPass } from "./test-kit";

vi.mock("./helpers", async (actual) => ({
  ...(await actual<typeof import("./helpers")>()),
  api: vi.fn(),
}));

vi.mock("./depart", () => ({ departTo: vi.fn() }));

vi.mock("./otp", async (actual) => ({
  ...(await actual<typeof import("./otp")>()),
  startOtp: vi.fn(async () => undefined),
}));

vi.mock("./motion", async (actual) => {
  const real = await actual<typeof import("./motion")>();
  return { ...real, pullBack: vi.fn(real.pullBack), tab: vi.fn(real.tab) };
});

const USER = {
  id: "u1",
  email: "ana@b.test",
  username: "ana_01",
  role: "USER" as const,
};

function wheel(): HTMLElement {
  return document.querySelector<HTMLElement>('[data-part="wheel"]')!;
}

function visit(path: string): void {
  window.history.replaceState(null, "", path);
}

const IN_A_WEEK = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000 - 1000);

function serve(
  client?: () => Promise<unknown>,
  session: unknown = { authenticated: false },
): void {
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path.startsWith("/api/client")) {
      if (client) return client();
      throw new ApiError("Unknown client.", 404, "unknown_client");
    }
    if (path === "/api/session") return session;
    if (path === "/api/oauth/providers")
      return { google: false, github: false };
    if (path === "/api/account") return { user: USER, providers: [] };
    if (path === "/api/sessions") return { sessions: [] };
    if (path === "/api/account/grants") return { grants: [] };
    return { ok: true };
  });
}

let animate: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.mocked(api).mockReset();
  vi.mocked(tab).mockClear();
  vi.mocked(departTo).mockClear();
  animate = vi.spyOn(Element.prototype, "animate");
  delete document.documentElement.dataset.framing;
  serve();
});

afterEach(() => {
  animate.mockRestore();
  visit("/");
  window.innerWidth = VIEW.width;
  window.innerHeight = VIEW.height;
});

describe("the prerendered pages", () => {
  it("frame the sign-in at A and run the fit script first", () => {
    const page = render("/");
    expect(page.attributes).toBe('data-framing="A"');
    expect(page.head).toBe(`<script>${FIT_SCRIPT}</script>`);
    expect(page.app).toContain('data-view-panel="loading"');
    expect(page.app).not.toMatch(/<header|<footer|data-key=|data-screen/);
    expect(page.app).not.toMatch(/GMT|\d{1,2}\/\d{1,2}\/\d{4}/);
    expect(page.app).toMatch(
      /data-detail="A"[\s\S]*data-view-panel="methods"[\s\S]*data-detail="B"/,
    );
  });

  it("frame a key section at B with the wheel already on its tooth", () => {
    const page = render("/key/devices");
    expect(page.attributes).toBe('data-framing="B" data-section="2"');
    expect(page.app).toMatch(/data-part="wheel"[^>]*rotate\(30deg\)/);
  });

  it("refuse a path there is no page for", () => {
    expect(() => render("/key/nowhere")).toThrow(/no page/);
  });

  it("let the fit script run under the page's content security policy", () => {
    const policy = headers
      .split("\n")
      .find((line) => line.includes("Content-Security-Policy: "))!;
    const scripts = /script-src ([^;]*)/.exec(policy)![1]!.split(" ");
    expect(scripts).toContain("'self'");
    expect(scripts).toContain(FIT_SCRIPT_HASH);
    expect(scripts).not.toContain("'unsafe-inline'");
    const directives = policy.split(": ")[1]!.split("; ");
    expect(directives).toContain("frame-ancestors 'none'");
    expect(directives).toContain("require-trusted-types-for 'script'");
  });

  it("keep the hashed assets in the browser for good", () => {
    expect(headers).toContain(
      "/assets/*\n  Cache-Control: public, max-age=31536000, immutable",
    );
  });

  it("keep the fonts for a day only, since their names carry no hash", () => {
    expect(headers).toContain(
      "/fonts/*\n  Cache-Control: public, max-age=86400\n",
    );
  });

  it("let other sites draw the favicon and the three icons for a week, and nothing else", () => {
    const rules = headers
      .trim()
      .split(/\n\n+/u)
      .map((block) => {
        const [path, ...lines] = block.split("\n");
        return { path: path!.trim(), lines: lines.map((line) => line.trim()) };
      })
      .filter(({ lines }) =>
        lines.some((line) => /^Cross-Origin-Resource-Policy:/iu.test(line)),
      );
    expect(rules.map(({ path }) => path)).toEqual([
      "/favicon.svg",
      "/icon-120.png",
      "/icon-192.png",
      "/icon-512.png",
    ]);
    for (const { lines } of rules) {
      expect(lines).toEqual([
        "Cross-Origin-Resource-Policy: cross-origin",
        "Cache-Control: public, max-age=604800",
      ]);
    }
  });
});

describe("the page's tab icons", () => {
  it("offer the SVG at any size beside the two PNGs", () => {
    expect(indexHtml.match(/<link\s+rel="icon"[^>]*>/gu)).toEqual([
      '<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png" />',
      '<link rel="icon" type="image/png" sizes="512x512" href="/icon-512.png" />',
      '<link rel="icon" type="image/svg+xml" sizes="any" href="/favicon.svg" />',
    ]);
  });
});

describe("the key's camera", () => {
  it("paints a direct visit to /key/devices at B with the wheel at 30 degrees, and moves nothing", () => {
    visit("/key/devices");
    renderPass({ view: "devices" }, { user: USER, path: "/key/devices" });
    expect(document.documentElement.dataset.framing).toBe("B");
    expect(wheel().style.transform).toBe("rotate(30deg)");
    expect(screen.getByRole("tab", { name: "02 DEVICES" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(animate).not.toHaveBeenCalled();
  });

  it("pushes the section's path and turns the wheel when a tab is clicked", async () => {
    visit("/key/profile");
    renderPass({ view: "profile" }, { user: USER, path: "/key/profile" });
    const length = window.history.length;
    await userEvent.click(screen.getByRole("tab", { name: "02 DEVICES" }));
    expect(window.location.pathname).toBe("/key/devices");
    expect(window.history.length).toBe(length + 1);
    expect(tab).toHaveBeenCalledTimes(1);
    expect(vi.mocked(tab).mock.calls[0]![1]).toEqual({ from: 1, to: 2 });
    expect(document.querySelector("[data-view-panel='devices']")).toBeVisible();
    expect(document.documentElement.dataset.framing).toBe("B");
  });

  const moved = (): string[] =>
    animate.mock.results
      .filter(
        (_: unknown, at: number) =>
          !(animate.mock.contexts[at] as Element).matches(
            '[data-part="wheel"], [data-follows="wheel"]',
          ) || animate.mock.results[at].value.id === "wheel",
      )
      .map((made: { value: Animation }) => made.value.id);

  it("follows back and forward to the section without a move, and leaves the free wheel alone", async () => {
    visit("/key/profile");
    renderPass({ view: "profile" }, { user: USER, path: "/key/profile" });
    window.history.pushState(null, "", "/key/apps");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() =>
      expect(document.querySelector("[data-view-panel='apps']")).toBeVisible(),
    );
    expect(document.documentElement.dataset.framing).toBe("B");
    expect(moved()).toEqual([]);
    expect(tab).not.toHaveBeenCalled();
  });

  it("cuts to B on a back or forward from another framing, never glides", async () => {
    visit("/");
    renderPass({ view: "methods" }, { user: USER, path: "/" });
    window.history.pushState(null, "", "/key/apps");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() =>
      expect(document.querySelector("[data-view-panel='apps']")).toBeVisible(),
    );
    expect(document.documentElement.dataset.framing).toBe("B");
    expect(moved()).toEqual([]);
  });

  it("arrives through the session at /key/devices: B, the wheel at 30 degrees, and only the pawl rises once the session is known", async () => {
    serve(undefined, {
      authenticated: true,
      user: USER,
      expiresAt: IN_A_WEEK.toISOString(),
    });
    visit("/key/devices");
    draw(<KeyPage siteName="Fixture" />);
    expect(document.documentElement.dataset.framing).toBe("B");
    await waitFor(() =>
      expect(
        document.querySelector("[data-view-panel='devices']"),
      ).toBeVisible(),
    );
    expect(api).toHaveBeenCalledWith("/api/session");
    expect(document.documentElement.dataset.framing).toBe("B");
    const turned = Number(wheel().getAttribute("data-angle"));
    expect(turned).toBeLessThanOrEqual(30);
    expect(turned).toBeGreaterThan(25);
    expect(moved()).not.toContain("wheel");
    expect(
      document.querySelector('[data-part="pawl"]')!.getAttribute("data-angle"),
    ).toBe("24");
    expect(
      document.querySelector('[data-cell="session"] [data-value]'),
    ).toHaveTextContent("OPEN · 7 DAYS");
  });

  it("keeps the search and the hash when a tab pushes its path", async () => {
    visit("/key/profile?client_id=nope#top");
    renderPass({ view: "profile" }, { user: USER, path: "/key/profile" });
    await userEvent.click(screen.getByRole("tab", { name: "03 APPS" }));
    expect(window.location.pathname).toBe("/key/apps");
    expect(window.location.search).toBe("?client_id=nope");
    expect(window.location.hash).toBe("#top");
  });

  it("takes a back to a key page, once signed out, to the sign-in at A, and forward again", async () => {
    visit("/?returnTo=%2Foauth%2Fauthorize%3Fclient_id%3Dx");
    renderPass({ view: "email" }, { path: "/" });
    window.history.pushState(
      null,
      "",
      "/key/devices?returnTo=%2Foauth%2Fauthorize%3Fclient_id%3Dx",
    );
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() =>
      expect(
        document.querySelector("[data-view-panel='methods']"),
      ).toBeVisible(),
    );
    expect(window.location.pathname).toBe("/");
    expect(window.location.search).toBe(
      "?returnTo=%2Foauth%2Fauthorize%3Fclient_id%3Dx",
    );
    expect(document.querySelector("[data-view-panel='devices']")).toBeNull();
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(animate).not.toHaveBeenCalled();
    window.history.pushState(null, "", "/");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(document.querySelector("[data-view-panel='methods']")).toBeVisible();
    expect(window.location.pathname).toBe("/");
  });

  it("keeps a signed-in person on the key when back or forward reaches /", async () => {
    visit("/key/apps");
    renderPass({ view: "apps" }, { user: USER, path: "/key/apps" });
    window.history.pushState(null, "", "/");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    expect(document.querySelector("[data-view-panel='apps']")).toBeVisible();
    expect(window.location.pathname).toBe("/key/apps");
    expect(animate).not.toHaveBeenCalled();
  });

  it("turns the wheel to a step within A without moving the camera", async () => {
    renderPass({ view: "methods" }, { path: "/" });
    expect(document.documentElement.dataset.framing).toBe("A");
    await userEvent.click(
      screen.getByRole("button", { name: "Use a password" }),
    );
    expect(animate).not.toHaveBeenCalled();
    expect(wheel().style.transform).toBe("rotate(15deg)");
  });

  it("moves the camera when a step leaves its framing", async () => {
    renderPass({ view: "code", email: "a@b.test" });
    expect(document.documentElement.dataset.framing).toBe("A2");
    expect(animate).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole("button", { name: "‹ Email" }));
    expect(animate.mock.contexts).toContain(
      document.querySelector("[data-world]"),
    );
    expect(pullBack).toHaveBeenCalledOnce();
    expect(document.documentElement.dataset.framing).toBe("A");
  });
});

describe("the way back to an app", () => {
  it("shows nothing for a client_id the registry does not know", async () => {
    visit("/key/profile?client_id=nope");
    renderPass({ view: "profile" }, { user: USER, path: "/key/profile" });
    await waitFor(() =>
      expect(api).toHaveBeenCalledWith("/api/client?client_id=nope"),
    );
    expect(document.querySelector("[data-back-to-client]")).toBeNull();
    expect(
      document.querySelector('[data-cell="client"] [data-value]'),
    ).toHaveTextContent("—");
  });

  it("names a registered app, in the link and in the title block", async () => {
    serve(async () => ({
      name: "Wiki",
      host: "wiki.example.org",
      origin: "https://wiki.example.org",
    }));
    visit("/key/profile?client_id=wiki");
    renderPass({ view: "profile" }, { user: USER, path: "/key/profile" });
    const link = await screen.findByRole("link", { name: "‹ Back to Wiki" });
    expect(link).toHaveAttribute("href", "https://wiki.example.org/");
    expect(
      document.querySelector('[data-cell="client"] [data-value]'),
    ).toHaveTextContent("Wiki");
  });
});

describe("the way back to a local app", () => {
  it("goes to the origin the app registered, over http with its port", async () => {
    serve(async () => ({
      name: "Docs",
      host: "localhost",
      origin: "http://localhost:3000",
    }));
    visit("/key/profile?client_id=docs");
    renderPass({ view: "profile" }, { user: USER, path: "/key/profile" });
    expect(
      await screen.findByRole("link", { name: "‹ Back to Docs" }),
    ).toHaveAttribute("href", "http://localhost:3000/");
  });

  it("shows no link for an app whose address has no origin", async () => {
    serve(async () => ({ name: "Mobile", host: null, origin: null }));
    visit("/key/profile?client_id=mobile");
    renderPass({ view: "profile" }, { user: USER, path: "/key/profile" });
    await waitFor(() =>
      expect(
        document.querySelector('[data-cell="client"] [data-value]'),
      ).toHaveTextContent("Mobile"),
    );
    expect(document.querySelector("[data-back-to-client]")).toBeNull();
  });
});

describe("the registry section", () => {
  it("is never opened for a visitor: not on arrival, not on resume, not on back or forward", async () => {
    serve(undefined, { authenticated: true, user: USER });
    visit("/key/registry");
    const arrival = draw(<KeyPage siteName="Fixture" />);
    await waitFor(() =>
      expect(
        document.querySelector("[data-view-panel='profile']"),
      ).toBeVisible(),
    );
    expect(window.location.pathname).toBe("/key/profile");
    expect(screen.queryByRole("tab", { name: "05 REGISTRY" })).toBeNull();
    arrival.unmount();

    visit("/");
    const resume = renderPass({ view: "methods", resume: "registry" });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() =>
      expect(
        document.querySelector("[data-view-panel='profile']"),
      ).toBeVisible(),
    );
    expect(window.location.pathname).toBe("/key/profile");
    resume.unmount();

    visit("/key/profile");
    renderPass({ view: "profile" }, { user: USER, path: "/key/profile" });
    window.history.pushState(null, "", "/key/registry");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() => expect(window.location.pathname).toBe("/key/profile"));
    expect(document.querySelector("[data-view-panel='profile']")).toBeVisible();
    expect(screen.getByRole("tab", { name: "01 PROFILE" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });
});

describe("Esc on the key", () => {
  it("goes back to the registered app from a section, and steps back from a sub-step", async () => {
    serve(async () => ({
      name: "Wiki",
      host: "wiki.example.org",
      origin: "https://wiki.example.org",
    }));
    visit("/key/profile?client_id=wiki");
    renderPass({ view: "profile" }, { user: USER, path: "/key/profile" });
    await screen.findByRole("link", { name: "‹ Back to Wiki" });
    await userEvent.click(
      screen.getByRole("button", { name: "Change username" }),
    );
    await userEvent.keyboard("{Escape}");
    expect(document.querySelector("[data-view-panel='profile']")).toBeVisible();
    expect(departTo).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    expect(departTo).toHaveBeenCalledWith("https://wiki.example.org/");
  });
});

describe("the title block", () => {
  it("names the guest and the tooth while signing in", () => {
    renderPass({ view: "email" });
    expect(
      document.querySelector('[data-cell="holder"] [data-value]'),
    ).toHaveTextContent("GUEST");
    expect(
      document.querySelector('[data-cell="session"] [data-value]'),
    ).toHaveTextContent("TOOTH 2 OF 3");
  });

  it("names the holder once engaged", () => {
    renderPass({ view: "profile" }, { user: USER });
    expect(
      document.querySelector('[data-cell="holder"] [data-value]'),
    ).toHaveTextContent("ana_01");
    expect(
      document.querySelector('[data-cell="session"] [data-value]'),
    ).toHaveTextContent(/^OPEN · (--|\d+) DAYS$/);
  });

  it("says when codes are locked", () => {
    renderPass({ view: "email", locked: true });
    expect(
      document.querySelector('[data-cell="session"] [data-value]'),
    ).toHaveTextContent("LOCKED 15 MIN");
  });
});

const VIEW = { width: window.innerWidth, height: window.innerHeight };

function worldMoves(): { keys: Keyframe[]; run: { finish: () => void } }[] {
  const world = document.querySelector("[data-world]");
  return (animate.mock.calls as unknown[][]).flatMap((call, at) =>
    animate.mock.contexts[at] === world
      ? [
          {
            keys: call[0] as Keyframe[],
            run: animate.mock.results[at]!.value as { finish: () => void },
          },
        ]
      : [],
  );
}

async function settled(): Promise<void> {
  await waitFor(() => expect(stepping()).toBe(false));
}

describe("the easter eggs on the key", () => {
  it("opens the command line on Ctrl+9, and Esc closes it before it steps back", async () => {
    renderPass({ view: "email" });
    await settled();
    await userEvent.keyboard("{Control>}9{/Control}");
    expect(await screen.findByLabelText("Command")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(document.querySelector("[data-view-panel='email']")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    expect(document.querySelector("[data-view-panel='methods']")).toBeVisible();
  });

  it("takes UNDO as the step back, and says when there is none", async () => {
    renderPass({ view: "email" });
    await settled();
    await userEvent.keyboard("{Control>}9{/Control}");
    await screen.findByLabelText("Command");
    await userEvent.keyboard("undo{Enter}");
    expect(document.querySelector("[data-view-panel='methods']")).toBeVisible();
    expect(screen.getByText("UNDO Back one step.")).toBeInTheDocument();
    await settled();
    await userEvent.keyboard("undo{Enter}");
    expect(screen.getByText("Nothing to undo.")).toBeInTheDocument();
  });

  it("glides a step from where the camera really is after ZOOM E, and ends where the step needs", async () => {
    renderPass({ view: "code", email: "a@b.test" });
    await settled();
    (document.activeElement as HTMLElement).blur();
    await userEvent.keyboard("{Control>}9{/Control}");
    await screen.findByLabelText("Command");
    await userEvent.keyboard("z e{Enter}");
    expect(document.documentElement.dataset.framing).toBe("WHOLE");
    expect(worldMoves().at(-1)!.keys).toEqual([
      { transform: transformFor("A2", VIEW), offset: 0 },
    ]);
    expect(document.documentElement.dataset.framing).toBe("WHOLE");
    act(() => worldMoves().at(-1)!.run.finish());
    await settled();
    await userEvent.click(screen.getByRole("button", { name: "‹ Email" }));
    const moved = worldMoves().length;
    expect(worldMoves().at(-1)!.keys).toEqual([
      { transform: transformFor("WHOLE", VIEW), offset: 0 },
    ]);
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(document.documentElement.dataset.framing).toBe("A");
    await userEvent.keyboard("{Escape}");
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(worldMoves()).toHaveLength(moved);
  });

  it("brings the camera back to the view's framing when the line closes after a step that moved nothing", async () => {
    renderPass({ view: "methods" });
    await settled();
    await userEvent.keyboard("{Control>}9{/Control}");
    await screen.findByLabelText("Command");
    await userEvent.keyboard("z e{Enter}");
    expect(document.documentElement.dataset.framing).toBe("WHOLE");
    act(() => worldMoves().at(-1)!.run.finish());
    await settled();
    await userEvent.keyboard("{Escape}");
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(worldMoves().at(-1)!.keys).toEqual([
      { transform: transformFor("WHOLE", VIEW), offset: 0 },
    ]);
    expect(document.documentElement.dataset.framing).toBe("A");
  });

  it("reads the build in the title block, and keeps the sound switch on REV", () => {
    renderPass({ view: "methods" });
    const rev = document.querySelector<HTMLElement>('[data-cell="rev"]')!;
    expect(rev).toHaveTextContent("REV");
    expect(rev).toHaveTextContent("A · 3ff810f");
    expect(rev.tagName).toBe("BUTTON");
  });

  it("holds back while a request is in flight", async () => {
    renderPass({ view: "email", busy: true });
    await settled();
    await userEvent.keyboard("{Control>}9{/Control}");
    expect(screen.queryByLabelText("Command")).toBeNull();
  });

  it("prerenders the same title block the browser hydrates", () => {
    expect(render("/").app).toContain("A · 3ff810f");
  });
});

describe("initialMode", () => {
  it("opens the register view when a link asked for it", () => {
    expect(initialMode("?mode=register&returnTo=x")).toBe("register");
    expect(initialMode("?mode=forgot")).toBe("forgot");
    expect(initialMode("")).toBe("login");
    expect(initialMode("?mode=anything")).toBe("login");
  });
});

describe("on a phone", () => {
  function phone(): void {
    window.innerWidth = 390;
    window.innerHeight = 844;
  }

  function sheet(): HTMLElement {
    return document.querySelector<HTMLElement>("[data-sheet]")!;
  }

  function runsOn(el: Element): { keys: Keyframe[]; options: unknown }[] {
    return (animate.mock.calls as unknown[][]).flatMap((call, at) =>
      animate.mock.contexts[at] === el
        ? [{ keys: call[0] as Keyframe[], options: call[1] }]
        : [],
    );
  }

  const PHONE: Viewport = { width: 390, height: 844 };

  beforeEach(phone);

  afterEach(() => {
    document.documentElement.removeAttribute("data-keyboard");
    delete (window as { visualViewport?: unknown }).visualViewport;
  });

  it.each([
    ["methods", "DETAIL A · SIGN-IN"],
    ["email", "DETAIL A · SIGN-IN"],
    ["code", "DETAIL A · SCALE 4 : 1"],
    ["locked", "DETAIL A · SCALE 4 : 1"],
    ["engaged", "OPEN · HAND-OFF"],
    ["released", "CLOSED · SIGNED OUT"],
    ["gone", "CLOSED · SIGNED OUT"],
  ] as const)("labels the card of %s: %s", (view, label) => {
    renderPass({ view, email: "a@b.test" });
    expect(
      document.querySelector('[data-detail="A"] [data-part="card-label"]'),
    ).toHaveTextContent(label);
  });

  it("puts the key's card under its own label, and the note's and the table's too", () => {
    renderPass({ view: "devices" }, { user: USER, path: "/key/devices" });
    expect(
      document.querySelector('[data-detail="B"] [data-part="card-label"]'),
    ).toHaveTextContent("DETAIL B · YOUR KEY");
    expect(
      document.querySelector('[data-detail="N"] [data-part="card-label"]'),
    ).toHaveTextContent("NOTES · FROM THE DRAWING");
    expect(
      document.querySelector('[data-detail="TABLE"] [data-part="card-label"]'),
    ).toHaveTextContent("DETAIL B · REVISIONS");
  });

  it("keeps every detail but the sign-in's and the key's out of the sheet, whole in the world beside it", () => {
    renderPass({ view: "methods" });
    for (const at of ["A", "B", "N", "TABLE"]) {
      const card = document.querySelector(`[data-detail="${at}"]`)!;
      expect(card.closest("[data-sheet]"), at).toBeNull();
      expect(card.closest("[data-world]"), at).not.toBeNull();
    }
    expect(
      document.querySelector("[data-detail='A'] [data-view-panel='methods']"),
    ).toBeVisible();
  });

  it("moves the window to the next framing of the phone, and leaves the card where it is", async () => {
    renderPass({ view: "code", email: "a@b.test" });
    expect(runsOn(sheet())).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "‹ Email" }));
    const [move] = runsOn(sheet());
    expect(move!.keys).toEqual([
      { transform: transformFor("A2", PHONE), offset: 0 },
    ]);
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(runsOn(document.querySelector("[data-world]")!)).toEqual([]);
    expect(move!.options).toMatchObject({ duration: 560, easing: EASE.draft });
    expect(runsOn(document.querySelector('[data-detail="A"]')!)).toEqual([]);
  });

  it("pushes the window in on the code, under a card that stays", async () => {
    renderPass({ view: "email", email: "a@b.test" });
    await userEvent.click(screen.getByRole("button", { name: "Send code" }));
    await waitFor(() =>
      expect(document.querySelector("[data-view-panel='code']")).toBeVisible(),
    );
    const [move] = runsOn(sheet());
    expect(move!.keys).toEqual([
      { transform: transformFor("A", PHONE), offset: 0 },
    ]);
    expect(document.documentElement.dataset.framing).toBe("A2");
    expect(move!.options).toMatchObject({ duration: 640, easing: EASE.draft });
    expect(runsOn(document.querySelector('[data-detail="A"]')!)).toEqual([]);
  });

  it("shows every step from its top, however far the last one was scrolled", async () => {
    renderPass({ view: "code", email: "a@b.test" });
    const card = document.querySelector<HTMLElement>('[data-detail="A"]')!;
    Object.defineProperty(card, "scrollTop", {
      configurable: true,
      writable: true,
      value: 240,
    });
    await userEvent.click(screen.getByRole("button", { name: "‹ Email" }));
    expect(card.scrollTop).toBe(0);
  });

  describe("with the keyboard", () => {
    function keyboard(): {
      change: (height: number, scale?: number) => void;
      pan: (top: number) => void;
    } {
      const target = new EventTarget();
      const viewport = Object.assign(target, {
        width: 390,
        height: 844,
        scale: 1,
        offsetTop: 0,
      });
      Object.defineProperty(window, "visualViewport", {
        configurable: true,
        value: viewport,
      });
      return {
        change: (height, scale = 1) => {
          viewport.height = height;
          viewport.scale = scale;
          target.dispatchEvent(new Event("resize"));
        },
        pan: (top) => {
          viewport.offsetTop = top;
          target.dispatchEvent(new Event("scroll"));
        },
      };
    }

    const root = document.documentElement;
    const ends = (): string => root.style.getPropertyValue("--kb");

    it("gives the card the room over the keyboard when the visual viewport loses more than 150 px, and leaves the drawing", () => {
      const screenKeyboard = keyboard();
      renderPass({ view: "email" });
      animate.mockClear();
      screenKeyboard.change(844 - 151);
      expect(root).toHaveAttribute("data-keyboard");
      expect(ends()).toBe("151px");
      expect(root.dataset.framing).toBe("A");
      expect(runsOn(sheet())).toEqual([]);
      const card = document.querySelector('[data-detail="A"]')!;
      const [slide] = runsOn(card);
      expect(slide!.keys).toEqual([
        { transform: "translateY(174px)", offset: 0 },
      ]);
      expect(slide!.options).toMatchObject({ duration: 200, easing: EASE.out });
    });

    it("brings the field in use over the keyboard once, when it opens", () => {
      const screenKeyboard = keyboard();
      renderPass({ view: "password" });
      const field = document.querySelector<HTMLElement>("#password-password")!;
      const shown = vi.fn();
      field.scrollIntoView = shown;
      field.focus();
      screenKeyboard.change(500);
      expect(shown).toHaveBeenCalledExactlyOnceWith({ block: "nearest" });
      screenKeyboard.change(480);
      expect(shown).toHaveBeenCalledTimes(1);
    });

    it("follows a view the browser pans over the page", () => {
      const screenKeyboard = keyboard();
      renderPass({ view: "email" });
      screenKeyboard.change(500);
      screenKeyboard.pan(120);
      expect(ends()).toBe("224px");
      expect(root.style.getPropertyValue("--pan")).toBe("120px");
      screenKeyboard.pan(0);
      expect(ends()).toBe("344px");
    });

    it("leaves the window alone for a shrink of 150 px or less, and gives it back when the keyboard goes", () => {
      const screenKeyboard = keyboard();
      renderPass({ view: "email" });
      animate.mockClear();
      screenKeyboard.change(844 - 150);
      expect(document.documentElement).not.toHaveAttribute("data-keyboard");
      expect(animate).not.toHaveBeenCalled();
      screenKeyboard.change(400);
      expect(document.documentElement).toHaveAttribute("data-keyboard");
      animate.mockClear();
      screenKeyboard.change(844);
      expect(document.documentElement).not.toHaveAttribute("data-keyboard");
      expect(ends()).toBe("0px");
      expect(runsOn(sheet())).toEqual([]);
      expect(document.documentElement.dataset.framing).toBe("A");
    });

    it("takes a pinch-zoom, which also shrinks the visual viewport, for no keyboard", () => {
      const screenKeyboard = keyboard();
      renderPass({ view: "email" });
      animate.mockClear();
      screenKeyboard.change(300, 2.8);
      expect(document.documentElement).not.toHaveAttribute("data-keyboard");
      expect(animate).not.toHaveBeenCalled();
    });

    it("lets go of the visual viewport and the card's room when the page goes", () => {
      const screenKeyboard = keyboard();
      const page = renderPass({ view: "email" });
      screenKeyboard.change(400);
      expect(document.documentElement).toHaveAttribute("data-keyboard");
      page.unmount();
      expect(document.documentElement).not.toHaveAttribute("data-keyboard");
      expect(ends()).toBe("");
      animate.mockClear();
      screenKeyboard.change(844);
      screenKeyboard.change(400);
      expect(document.documentElement).not.toHaveAttribute("data-keyboard");
      expect(animate).not.toHaveBeenCalled();
    });

    it("keeps the card over the keyboard for a step taken while the keyboard is up", async () => {
      const screenKeyboard = keyboard();
      renderPass({ view: "code", email: "a@b.test" });
      screenKeyboard.change(400);
      animate.mockClear();
      await userEvent.click(screen.getByRole("button", { name: "‹ Email" }));
      expect(runsOn(sheet())[0]!.keys).toEqual([
        {
          transform: transformFor("A2", PHONE),
          offset: 0,
        },
      ]);
      expect(document.documentElement.dataset.framing).toBe("A");
      expect(ends()).toBe("444px");
    });
  });
});

describe("the camera box", () => {
  it.each([
    ["on a desktop", 1024, 768],
    ["on a phone", 390, 844],
  ])(
    "keeps its scroll at 0 when a focused control scrolls it, %s",
    (_name, w, h) => {
      window.innerWidth = w;
      window.innerHeight = h;
      renderPass({ view: "methods" });
      const box = document.querySelector<HTMLElement>("[data-camera]")!;
      Object.defineProperty(box, "scrollTop", {
        configurable: true,
        writable: true,
        value: 120,
      });
      Object.defineProperty(box, "scrollLeft", {
        configurable: true,
        writable: true,
        value: 40,
      });
      box.dispatchEvent(new Event("scroll"));
      expect(box.scrollTop).toBe(0);
      expect(box.scrollLeft).toBe(0);
    },
  );
});

describe("the camera box's own class", () => {
  it("clips, never scrolls, so a focused control off the sheet cannot displace the camera", () => {
    renderPass({ view: "methods" });
    const box = document.querySelector("[data-camera]")!;
    expect(box.className).toContain("overflow-clip");
    expect(box.className).not.toContain("overflow-hidden");
  });
});
