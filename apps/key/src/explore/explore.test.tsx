import { transformFor } from "@pawl/ui";
import {
  act,
  renderHook,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../helpers";
import { stepping } from "../motion/parts";
import { renderPass } from "../test-kit";
import { STOPS, useExplore, type Stop } from "./useExplore";

vi.mock("../helpers", async (actual) => ({
  ...(await actual<typeof import("../helpers")>()),
  api: vi.fn(async (path: string) => {
    if (path === "/api/session") return { authenticated: false };
    if (path === "/api/oauth/providers")
      return { google: false, github: false };
    if (path === "/api/sessions") return { sessions: [] };
    if (path === "/api/account") {
      return {
        user: { id: "u1", email: "ana@b.test", username: "ana_01" },
        providers: [],
      };
    }
    if (path === "/api/account/grants") return { grants: [] };
    return { ok: true };
  }),
}));

vi.mock("../depart", () => ({ departTo: vi.fn() }));

const USER = {
  id: "u1",
  email: "ana@b.test",
  username: "ana_01",
  role: "ADMIN" as const,
};

const VIEW = { width: window.innerWidth, height: window.innerHeight };

const CONTROL = "View sheet";

const OFFERED = [
  "methods",
  "released",
  "gone",
  "locked",
  "profile",
  "devices",
  "apps",
  "security",
  "registry",
] as const;

const NOT_OFFERED = [
  "loading",
  "passkey",
  "engaged",
  "slipped",
  "away",
  "catch",
  "offer",
  "challenge",
  "email",
  "code",
  "password",
  "register",
  "welcome",
  "profile-name",
  "note",
  "revisions",
] as const;

const SECTIONS: readonly string[] = [
  "profile",
  "devices",
  "apps",
  "security",
  "registry",
];

let animate: ReturnType<typeof vi.spyOn>;
Object.defineProperty(SVGElement.prototype, "getBBox", {
  configurable: true,
  value: function getBBox(this: SVGElement) {
    const x = Number(this.getAttribute("x") ?? 0);
    const y = Number(this.getAttribute("y") ?? 0);
    return { x, y: y - 20, width: 120, height: 24 };
  },
});

beforeEach(() => {
  vi.mocked(api).mockClear();
  animate = vi.spyOn(Element.prototype, "animate");
  delete document.documentElement.dataset.framing;
});

afterEach(() => {
  animate.mockRestore();
  window.innerWidth = VIEW.width;
  window.innerHeight = VIEW.height;
  window.history.replaceState(null, "", "/");
});

function open(view: string): void {
  const signedIn = SECTIONS.includes(view) || view.startsWith("profile-");
  renderPass(
    { view: view as never, email: "a@b.test" },
    signedIn ? { user: USER, path: `/key/${view}` } : { path: "/" },
  );
}

function control(): HTMLElement | null {
  return screen.queryByRole("button", { name: CONTROL });
}

function cards(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("[data-detail]")];
}

function worldMoves(): Keyframe[][] {
  const world = document.querySelector("[data-world]");
  return (animate.mock.calls as unknown[][]).flatMap((call, at) =>
    animate.mock.contexts[at] === world ? [call[0] as Keyframe[]] : [],
  );
}

function index(): HTMLElement {
  return screen.getByRole("navigation", { name: "Views on the sheet" });
}

async function settled(): Promise<void> {
  await waitFor(() => expect(stepping()).toBe(false));
}

describe("the explore control", () => {
  it.each(OFFERED)("is offered in %s, a toggle that is not pressed", (view) => {
    open(view);
    const found = control();
    expect(found).not.toBeNull();
    expect(found).toHaveAttribute("aria-pressed", "false");
    expect(found!.closest("[data-explore]")).toHaveClass("max-[700px]:hidden");
  });

  it("is named View sheet, with the glyph drawn but not read", () => {
    open("methods");
    const found = control()!;
    expect(found).toHaveTextContent("VIEW SHEET ⤢");
    const glyph = [...found.querySelectorAll("span")].find(
      (span) => span.textContent === "⤢",
    );
    expect(glyph).toHaveAttribute("aria-hidden", "true");
  });

  it.each(NOT_OFFERED)("is absent in %s", (view) => {
    open(view);
    expect(control()).toBeNull();
  });

  it("is absent while a request is in flight", () => {
    renderPass({ view: "methods", busy: true }, { path: "/" });
    expect(control()).toBeNull();
  });

  it("is absent while a step animates, and comes back once it settles", async () => {
    open("profile");
    await userEvent.click(screen.getByRole("tab", { name: "02 DEVICES" }));
    expect(stepping()).toBe(true);
    expect(control()).toBeNull();
    await settled();
    await waitFor(() => expect(control()).not.toBeNull());
  });

  it("does nothing below 700 px, where there is no explore", async () => {
    window.innerWidth = 390;
    open("methods");
    await userEvent.click(control()!);
    expect(control()).toHaveAttribute("aria-pressed", "false");
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(worldMoves()).toEqual([]);
  });
});

describe("entering explore", () => {
  it("glides to the whole sheet and hides every card: inert, aria-hidden, by the stylesheet", async () => {
    open("methods");
    await userEvent.click(control()!);
    expect(control()).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.dataset.framing).toBe("OVERVIEW");
    expect(worldMoves().at(-1)).toEqual([
      { transform: transformFor("A", VIEW) },
      { transform: transformFor("OVERVIEW", VIEW) },
    ]);
    expect(document.querySelector("[data-camera]")).toHaveAttribute(
      "data-exploring",
    );
    expect(cards().length).toBeGreaterThanOrEqual(4);
    for (const card of cards()) {
      expect(card.inert, card.dataset.detail).toBe(true);
      expect(card).toHaveAttribute("aria-hidden", "true");
    }
  });

  it("keeps the focus out of the cards, so typing reaches no field", async () => {
    open("methods");
    const field = screen.getByLabelText("Email or passkey");
    await userEvent.clear(field);
    await userEvent.type(field, "ana@b.test");
    await userEvent.click(control()!);
    await userEvent.keyboard("xyz");
    expect(field).toHaveValue("ana@b.test");
    expect(cards().some((card) => card.contains(document.activeElement))).toBe(
      false,
    );
  });

  it("lists the ten stops, then the two other sheets as links that open apart", async () => {
    open("methods");
    await userEvent.click(control()!);
    const items = within(index()).getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual([
      "WHOLE SHEET",
      "DETAIL A",
      "DETAIL B",
      "MAIN VIEW",
      "DETAIL D",
      "VIEW X",
      "SECTION C–C",
      "NOTES",
      "PARTS LIST",
      "REVISIONS",
      "SHEET 2 · PRIVACY",
      "SHEET 3 · TERMS",
    ]);
    expect(STOPS.map((each) => each.stop)).toEqual([
      "WHOLE",
      "A",
      "B",
      "MAIN",
      "D",
      "X",
      "C",
      "N",
      "PARTS",
      "TABLE",
    ]);
    for (const [name, href] of [
      ["SHEET 2 · PRIVACY", "/privacy"],
      ["SHEET 3 · TERMS", "/terms"],
    ] as const) {
      const link = within(index()).getByRole("link", { name });
      expect(link).toHaveAttribute("href", href);
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
    expect(
      within(index()).getByRole("button", { name: "WHOLE SHEET" }),
    ).toHaveAttribute("aria-current", "true");
  });

  it("glides to the stop a chip names and marks it current", async () => {
    open("methods");
    await userEvent.click(control()!);
    for (const { stop, name } of STOPS) {
      await userEvent.click(within(index()).getByRole("button", { name }));
      expect(document.documentElement.dataset.framing).toBe(
        stop === "WHOLE" ? "OVERVIEW" : stop,
      );
      expect(within(index()).getByRole("button", { name })).toHaveAttribute(
        "aria-current",
        "true",
      );
    }
  });

  it("makes each view's label on the sheet a button for its stop, and plain text again on leaving", async () => {
    open("methods");
    const layer = document.querySelector<HTMLElement>("[data-layer]")!;
    expect(layer.querySelectorAll("[data-stop-label]")).toHaveLength(0);
    await userEvent.click(control()!);
    const labels = [
      ...layer.querySelectorAll<HTMLButtonElement>("[data-stop-label]"),
    ];
    expect(labels.map((label) => label.dataset.stopLabel).sort()).toEqual(
      ["A", "B", "C", "D", "MAIN", "N", "PARTS", "TABLE", "X"].sort(),
    );
    const d = labels.find((label) => label.dataset.stopLabel === "D")!;
    expect(d.tagName).toBe("BUTTON");
    for (const label of labels) {
      expect(label.tabIndex, label.dataset.stopLabel).toBe(-1);
      expect(label.closest("[aria-hidden='true']")).not.toBeNull();
    }
    for (const { name } of STOPS) {
      expect(screen.getAllByRole("button", { name }), name).toHaveLength(1);
    }
    await userEvent.click(d);
    expect(document.documentElement.dataset.framing).toBe("D");
    await userEvent.click(
      screen.getByRole("button", { name: "Back to sign-in" }),
    );
    expect(layer.querySelectorAll("[data-stop-label]")).toHaveLength(0);
    expect(
      [...document.querySelectorAll("[data-stop]")].every(
        (text) => text.tagName.toLowerCase() === "text",
      ),
    ).toBe(true);
  });

  it("moves along the index with the arrow keys, and never turns a tab", async () => {
    open("profile");
    await userEvent.click(control()!);
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toHaveTextContent("WHOLE SHEET");
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(document.activeElement).toHaveTextContent("DETAIL B");
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toHaveTextContent("DETAIL A");
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toHaveTextContent("DETAIL B");
    expect(
      document.querySelector("[data-view-panel='profile']"),
    ).not.toBeNull();
    expect(window.location.pathname).toBe("/key/profile");
  });

  it("goes to the whole sheet on Escape, and leaves on a second Escape, without stepping back", async () => {
    open("methods");
    await userEvent.click(control()!);
    await userEvent.click(
      within(index()).getByRole("button", { name: "NOTES" }),
    );
    await userEvent.keyboard("{Escape}");
    expect(document.documentElement.dataset.framing).toBe("OVERVIEW");
    expect(control()).toHaveAttribute("aria-pressed", "true");
    await userEvent.keyboard("{Escape}");
    expect(control()).toHaveAttribute("aria-pressed", "false");
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(document.querySelector("[data-view-panel='methods']")).toBeVisible();
  });
});

describe("leaving explore", () => {
  it("glides back to the sign-in, gives the cards back and keeps what was typed", async () => {
    open("methods");
    const field = screen.getByLabelText("Email or passkey");
    await userEvent.clear(field);
    await userEvent.type(field, "ana@b.test");
    await userEvent.click(control()!);
    await userEvent.click(
      within(index()).getByRole("button", { name: "DETAIL D" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Back to sign-in" }),
    );
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(worldMoves().at(-1)).toEqual([
      { transform: transformFor("D", VIEW) },
      { transform: transformFor("A", VIEW) },
    ]);
    expect(document.querySelector("[data-camera]")).not.toHaveAttribute(
      "data-exploring",
    );
    for (const card of cards()) {
      expect(card.inert).toBe(false);
      expect(card).not.toHaveAttribute("aria-hidden");
    }
    expect(screen.getByLabelText("Email or passkey")).toHaveValue("ana@b.test");
    expect(document.querySelector("[data-view-panel='methods']")).toBeVisible();
    expect(control()).toHaveFocus();
  });

  it("says Back to your key once signed in, and lands on B", async () => {
    open("devices");
    await userEvent.click(control()!);
    expect(
      screen.queryByRole("button", { name: "Back to sign-in" }),
    ).toBeNull();
    await userEvent.click(
      screen.getByRole("button", { name: "Back to your key" }),
    );
    expect(document.documentElement.dataset.framing).toBe("B");
    expect(document.querySelector("[data-view-panel='devices']")).toBeVisible();
  });

  it("ends first when the flow moves to another view", async () => {
    open("profile");
    await userEvent.click(control()!);
    await userEvent.click(
      within(index()).getByRole("button", { name: "DETAIL D" }),
    );
    window.history.pushState(null, "", "/key/apps");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() =>
      expect(document.querySelector("[data-view-panel='apps']")).toBeVisible(),
    );
    expect(control()).toHaveAttribute("aria-pressed", "false");
    expect(document.documentElement.dataset.framing).toBe("B");
    for (const card of cards()) expect(card.inert).toBe(false);
  });

  it("glides back to the flow's framing when the new view moves no camera", async () => {
    open("profile");
    await settled();
    await userEvent.click(control()!);
    await userEvent.click(
      within(index()).getByRole("button", { name: "PARTS LIST" }),
    );
    vi.mocked(api).mockImplementation(async () => ({ authenticated: false }));
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() =>
      expect(
        document.querySelector("[data-view-panel='slipped']"),
      ).not.toBeNull(),
    );
    expect(control()).toBeNull();
    expect(document.documentElement.dataset.framing).toBe("B");
    expect(worldMoves().at(-1)).toEqual([
      { transform: transformFor("PARTS", VIEW) },
      { transform: transformFor("B", VIEW) },
    ]);
  });

  it("starts no easter egg while exploring", async () => {
    open("methods");
    await settled();
    await userEvent.click(control()!);
    await userEvent.keyboard("{Control>}9{/Control}");
    expect(screen.queryByLabelText("Command")).toBeNull();
  });

  it("makes no request on entering, moving or leaving", async () => {
    open("methods");
    await settled();
    vi.mocked(api).mockClear();
    await userEvent.click(control()!);
    await userEvent.click(
      within(index()).getByRole("button", { name: "MAIN VIEW" }),
    );
    await userEvent.click(
      screen.getByRole("button", { name: "Back to sign-in" }),
    );
    expect(api).not.toHaveBeenCalled();
  });
});

describe("useExplore", () => {
  function hook(initial: { view: string }) {
    document.body.innerHTML = '<div id="cam"><div data-world=""></div></div>';
    return renderHook(
      ({ view }: { view: string }) => {
        const root = useRef<HTMLElement | null>(document.getElementById("cam"));
        return useExplore(root, "A", view);
      },
      { initialProps: initial },
    );
  }

  it("ends on a change of view, and on nothing else", () => {
    const { result, rerender } = hook({ view: "locked" });
    act(() => result.current.enter());
    act(() => result.current.go("X" as Stop));
    rerender({ view: "locked" });
    expect(result.current).toMatchObject({ exploring: true, stop: "X" });
    rerender({ view: "methods" });
    expect(result.current).toMatchObject({ exploring: false, stop: null });
  });
});
