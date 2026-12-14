import { STOP_REGIONS, transformFor } from "@pawl/ui";
import { act, renderHook, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { api } from "../helpers";
import { stepping } from "../motion/parts";
import { renderPass } from "../test-kit";
import { REGIONS, useExplore, type Stop } from "./useExplore";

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

const CONTROL = "Zoom out";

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

function regions(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>("[data-region]")];
}

function region(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

function exploring(): boolean {
  return (
    screen.queryByRole("button", { name: /^Back to (sign-in|your key)$/u }) !==
    null
  );
}

function worldMoves(): Keyframe[][] {
  const world = document.querySelector("[data-world]");
  return (animate.mock.calls as unknown[][]).flatMap((call, at) =>
    animate.mock.contexts[at] === world ? [call[0] as Keyframe[]] : [],
  );
}

async function settled(): Promise<void> {
  await waitFor(() => expect(stepping()).toBe(false));
}

const TAB_ORDER = [
  "See sheet 2: privacy",
  "See sheet 3: terms of use",
  "cell proj",
  "cell privacy",
  "cell terms",
  "cell rev",
  "A",
  "B",
  "MAIN",
  "D",
  "X",
  "C",
  "N",
  "PARTS",
  "TABLE",
  "Zoom out",
  "Back to your key",
];

const NAMES = [
  "Detail A",
  "Detail B",
  "Main view",
  "Detail D",
  "View X",
  "Section C–C",
  "Notes",
  "Parts list",
  "Revisions",
] as const;

describe("the zoom out control", () => {
  it.each(OFFERED)("is offered in %s, desktop only", (view) => {
    open(view);
    const found = control();
    expect(found).not.toBeNull();
    expect(found).not.toHaveAttribute("aria-pressed");
    expect(found!.closest("[data-explore]")).toHaveClass("phone:hidden");
    expect(exploring()).toBe(false);
  });

  it("is named Zoom out, reads ZOOM OUT, and draws its glyph without reading it", () => {
    open("methods");
    const found = control()!;
    expect(found).toHaveTextContent("ZOOM OUT ⤢");
    const glyph = [...found.querySelectorAll("span")].find(
      (span) => span.textContent === "⤢",
    );
    expect(glyph).toHaveAttribute("aria-hidden", "true");
    expect(screen.queryByRole("button", { name: /view sheet/iu })).toBeNull();
    expect(screen.queryByText(/view sheet/iu)).toBeNull();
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
    expect(exploring()).toBe(false);
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(worldMoves()).toEqual([]);
  });
});

describe("zooming out", () => {
  it("glides to the whole sheet and leaves every card drawn, inert and aria-hidden", async () => {
    open("methods");
    await userEvent.click(control()!);
    expect(document.documentElement.dataset.framing).toBe("OVERVIEW");
    expect(worldMoves().at(-1)).toEqual([
      { transform: transformFor("A", VIEW), offset: 0 },
    ]);
    expect(document.documentElement.dataset.framing).toBe("OVERVIEW");
    expect(cards().length).toBeGreaterThanOrEqual(4);
    for (const card of cards()) {
      expect(card.inert, card.dataset.detail).toBe(true);
      expect(card).toHaveAttribute("aria-hidden", "true");
      expect(card.style.opacity, card.dataset.detail).toBe("");
      expect(card.style.transform, card.dataset.detail).toBe("");
      expect(card.style.visibility, card.dataset.detail).toBe("");
      expect(card.style.display, card.dataset.detail).toBe("");
    }
    expect(document.querySelector("[data-camera]")).not.toHaveAttribute(
      "data-exploring",
    );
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

  it("has no index of the views and no control named View sheet", async () => {
    open("methods");
    await userEvent.click(control()!);
    expect(
      screen.queryByRole("navigation", { name: "Views on the sheet" }),
    ).toBeNull();
    expect(screen.queryByRole("list")).toBeNull();
    expect(document.querySelector("[data-stop-label]")).toBeNull();
    expect(screen.queryByRole("link", { name: /^SHEET [23]/u })).toBeNull();
  });

  it("makes one real button per view of the sheet, named by the view, in reading order", async () => {
    open("methods");
    expect(regions()).toHaveLength(0);
    await userEvent.click(control()!);
    expect(regions().map((each) => each.tagName)).toEqual(
      NAMES.map(() => "BUTTON"),
    );
    expect(regions().map((each) => each.getAttribute("aria-label"))).toEqual(
      NAMES,
    );
    expect(REGIONS.map((each) => each.name)).toEqual(NAMES);
    expect(regions().map((each) => each.dataset.region)).toEqual([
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
    for (const each of regions()) {
      expect(each, each.dataset.region).not.toHaveAttribute("tabindex");
      expect(each, each.dataset.region).not.toBeDisabled();
      expect(each.closest("[aria-hidden='true']")).toBeNull();
      expect(each.closest("[data-detail]")).toBeNull();
    }
    for (const name of NAMES) {
      expect(screen.getAllByRole("button", { name })).toHaveLength(1);
    }
  });

  it("puts each button where its view lies on the sheet, from the table of regions", async () => {
    open("methods");
    await userEvent.click(control()!);
    for (const each of regions()) {
      const { x, y, w, h } =
        STOP_REGIONS[each.dataset.region as keyof typeof STOP_REGIONS];
      expect(each.style.left, each.dataset.region).toBe(`${x}px`);
      expect(each.style.top, each.dataset.region).toBe(`${y}px`);
      expect(each.style.width, each.dataset.region).toBe(`${w}px`);
      expect(each.style.height, each.dataset.region).toBe(`${h}px`);
    }
  });

  it("names the way in the tag of each button, which the reader does not hear", async () => {
    open("methods");
    await userEvent.click(control()!);
    const tags = Object.fromEntries(
      regions().map((each) => {
        const tag = each.querySelector("[data-tag]")!;
        expect(tag).toHaveAttribute("aria-hidden", "true");
        return [each.dataset.region, tag.textContent];
      }),
    );
    expect(tags).toEqual({
      A: "BACK TO SIGN-IN ←",
      B: "GO TO DETAIL B →",
      MAIN: "GO TO MAIN VIEW →",
      D: "GO TO DETAIL D →",
      X: "GO TO VIEW X →",
      C: "GO TO SECTION C–C →",
      N: "GO TO NOTES →",
      PARTS: "GO TO PARTS LIST →",
      TABLE: "GO TO REVISIONS →",
    });
  });

  it("marks the card's own region and says in words that it returns to the card, and no other", async () => {
    open("methods");
    await userEvent.click(control()!);
    expect(
      regions()
        .filter((each) => each.hasAttribute("data-own"))
        .map((each) => each.dataset.region),
    ).toEqual(["A"]);
    expect(region("Detail A")).toHaveAccessibleDescription(
      "Returns to the sign-in",
    );
    for (const each of regions().filter((one) => one.dataset.region !== "A")) {
      expect(each, each.dataset.region).not.toHaveAttribute("aria-description");
    }
  });

  it("marks Detail B as its own region once signed in", async () => {
    open("security");
    await userEvent.click(control()!);
    expect(
      regions()
        .filter((each) => each.hasAttribute("data-own"))
        .map((each) => each.dataset.region),
    ).toEqual(["B"]);
    expect(region("Detail B")).toHaveAccessibleDescription(
      "Returns to your key",
    );
  });

  it("is not the first stop of the page in the normal flow: the control comes after the drawing, and a first Tab lands on the drawing's own link", async () => {
    open("methods");
    await settled();
    await userEvent.tab();
    expect(document.activeElement).not.toBe(control());
    expect(document.activeElement?.closest("[data-explore]")).toBeNull();
    const all = [
      ...document.querySelectorAll<HTMLElement>(
        "a[href], button, [data-world]",
      ),
    ];
    expect(all.indexOf(control()!)).toBeGreaterThan(
      all.indexOf(document.querySelector<HTMLElement>("[data-world]")!),
    );
  });

  it("glides to the framing of the view a button names, and takes every button off the sheet while it is there", async () => {
    open("methods");
    for (const { stop, name } of REGIONS.filter((each) => each.stop !== "A")) {
      await userEvent.click(control()!);
      expect(regions(), name).toHaveLength(9);
      await userEvent.click(region(name));
      expect(document.documentElement.dataset.framing, name).toBe(stop);
      expect(exploring(), name).toBe(true);
      expect(regions(), name).toHaveLength(0);
      expect(control(), name).toHaveFocus();
    }
    expect(worldMoves().at(-1)).toEqual([
      { transform: transformFor("OVERVIEW", VIEW), offset: 0 },
    ]);
    expect(document.documentElement.dataset.framing).toBe("TABLE");
  });

  it("zooms out again from a view, brings the buttons back and puts the focus on the one the person came from", async () => {
    open("methods");
    await userEvent.click(control()!);
    await userEvent.click(region("Detail D"));
    expect(regions()).toHaveLength(0);
    await userEvent.click(control()!);
    expect(document.documentElement.dataset.framing).toBe("OVERVIEW");
    expect(exploring()).toBe(true);
    expect(regions()).toHaveLength(9);
    expect(region("Detail D")).toHaveFocus();
    expect(worldMoves().at(-1)).toEqual([
      { transform: transformFor("D", VIEW), offset: 0 },
    ]);
    expect(document.documentElement.dataset.framing).toBe("OVERVIEW");
  });

  it("goes to the whole sheet on Escape and focuses the region it came from, and leaves on a second Escape, back on the control, without stepping back", async () => {
    open("methods");
    await userEvent.click(control()!);
    expect(control()).toHaveFocus();
    await userEvent.click(region("Notes"));
    expect(control()).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(document.documentElement.dataset.framing).toBe("OVERVIEW");
    expect(exploring()).toBe(true);
    expect(region("Notes")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(exploring()).toBe(false);
    expect(regions()).toHaveLength(0);
    expect(control()).toHaveFocus();
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(document.querySelector("[data-view-panel='methods']")).toBeVisible();
  });

  it("puts the focus on the zoom control after Enter on a region, and on that region again after Escape", async () => {
    open("profile");
    await userEvent.click(control()!);
    region("Parts list").focus();
    await userEvent.keyboard("{Enter}");
    expect(document.documentElement.dataset.framing).toBe("PARTS");
    expect(control()).toHaveFocus();
    expect(document.body).not.toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(region("Parts list")).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    expect(control()).toHaveFocus();
    expect(exploring()).toBe(false);
  });

  it("leaves the focus on the zoom control on a fresh entry, and forgets the region it came from when explore ends", async () => {
    open("methods");
    await userEvent.click(control()!);
    expect(control()).toHaveFocus();
    expect(region("Detail A")).not.toHaveFocus();
    await userEvent.click(region("Notes"));
    await userEvent.keyboard("{Escape}{Escape}");
    expect(exploring()).toBe(false);
    await userEvent.click(control()!);
    expect(control()).toHaveFocus();
    expect(regions().every((each) => each !== document.activeElement)).toBe(
      true,
    );
  });

  it("does not leave when Enter is pressed again, or held, right after entering from the keyboard", async () => {
    open("methods");
    control()!.focus();
    await userEvent.keyboard("{Enter}");
    expect(exploring()).toBe(true);
    expect(control()).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(exploring()).toBe(true);
    await userEvent.keyboard("{Enter>3}{/Enter}");
    expect(exploring()).toBe(true);
    expect(regions()).toHaveLength(9);
    expect(document.documentElement.dataset.framing).toBe("OVERVIEW");
    expect(control()).toHaveFocus();
  });

  it("walks, outside the cards (jsdom does not know inert; the e2e checks the cards in a real browser), from the top of the page the drawing's two note links and the title block's four stops, the nine buttons in reading order, then the zoom control and Back, and never turns a tab with the arrows", async () => {
    open("profile");
    await userEvent.click(control()!);
    expect(control()).toHaveFocus();
    act(() => (document.activeElement as HTMLElement).blur());
    const label = (at: HTMLElement): string =>
      at.dataset.region ??
      (at.dataset.cell === undefined
        ? (at.getAttribute("aria-label") ?? at.tagName)
        : `cell ${at.dataset.cell}`);
    const seen: string[] = [];
    for (let press = 0; press < 80; press += 1) {
      await userEvent.tab();
      const at = document.activeElement as HTMLElement;
      if (at.closest("[data-detail]") !== null) continue;
      seen.push(label(at));
      if (at.getAttribute("aria-label") === "Back to your key") break;
    }
    expect(seen).toEqual(TAB_ORDER);
    region("Detail D").focus();
    await userEvent.keyboard("{Enter}");
    expect(document.documentElement.dataset.framing).toBe("D");
    await userEvent.keyboard("{ArrowRight}{ArrowLeft}");
    expect(
      document.querySelector("[data-view-panel='profile']"),
    ).not.toBeNull();
    expect(window.location.pathname).toBe("/key/profile");
    expect(exploring()).toBe(true);
  });

  it("starts no easter egg while exploring", async () => {
    open("methods");
    await settled();
    await userEvent.click(control()!);
    await userEvent.keyboard("{Control>}9{/Control}");
    expect(screen.queryByLabelText("Command")).toBeNull();
  });
});

describe("leaving explore", () => {
  it("goes back to the sign-in from its button, gives the cards back and keeps what was typed", async () => {
    open("methods");
    const field = screen.getByLabelText("Email or passkey");
    await userEvent.clear(field);
    await userEvent.type(field, "ana@b.test");
    await userEvent.click(control()!);
    await userEvent.click(region("Detail D"));
    const back = screen.getByRole("button", { name: "Back to sign-in" });
    expect(back).toHaveTextContent("BACK TO SIGN-IN");
    await userEvent.click(back);
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(worldMoves().at(-1)).toEqual([
      { transform: transformFor("D", VIEW), offset: 0 },
    ]);
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(exploring()).toBe(false);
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
    const back = screen.getByRole("button", { name: "Back to your key" });
    expect(back).toHaveTextContent("BACK TO YOUR KEY");
    await userEvent.click(back);
    expect(document.documentElement.dataset.framing).toBe("B");
    expect(document.querySelector("[data-view-panel='devices']")).toBeVisible();
  });

  it("leaves when the button over the card is pressed: Detail A signed out, Detail B signed in", async () => {
    open("methods");
    const field = screen.getByLabelText("Email or passkey");
    await userEvent.clear(field);
    await userEvent.type(field, "kept@b.test");
    await userEvent.click(control()!);
    await userEvent.click(region("Detail D"));
    await userEvent.click(control()!);
    await userEvent.click(region("Detail A"));
    expect(exploring()).toBe(false);
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(worldMoves().at(-1)).toEqual([
      { transform: transformFor("OVERVIEW", VIEW), offset: 0 },
    ]);
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(screen.getByLabelText("Email or passkey")).toHaveValue(
      "kept@b.test",
    );
    expect(control()).toHaveFocus();
    for (const card of cards()) expect(card.inert).toBe(false);
  });

  it("does the same from Detail B when signed in, and only there", async () => {
    open("apps");
    await userEvent.click(control()!);
    expect(region("Detail B").querySelector("[data-tag]")).toHaveTextContent(
      "BACK TO YOUR KEY ←",
    );
    expect(region("Detail A").querySelector("[data-tag]")).toHaveTextContent(
      "GO TO DETAIL A →",
    );
    await userEvent.click(region("Detail A"));
    expect(document.documentElement.dataset.framing).toBe("A");
    expect(exploring()).toBe(true);
    await userEvent.click(control()!);
    await userEvent.click(region("Detail B"));
    expect(exploring()).toBe(false);
    expect(document.documentElement.dataset.framing).toBe("B");
    expect(document.querySelector("[data-view-panel='apps']")).toBeVisible();
  });

  it("ends first when the flow moves to another view", async () => {
    open("profile");
    await userEvent.click(control()!);
    await userEvent.click(region("Detail D"));
    window.history.pushState(null, "", "/key/apps");
    act(() => {
      window.dispatchEvent(new PopStateEvent("popstate"));
    });
    await waitFor(() =>
      expect(document.querySelector("[data-view-panel='apps']")).toBeVisible(),
    );
    expect(exploring()).toBe(false);
    expect(document.documentElement.dataset.framing).toBe("B");
    for (const card of cards()) expect(card.inert).toBe(false);
  });

  it("ends when the window narrows below 700 px", async () => {
    open("methods");
    await userEvent.click(control()!);
    expect(exploring()).toBe(true);
    window.innerWidth = 600;
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    await waitFor(() => expect(exploring()).toBe(false));
    for (const card of cards()) expect(card.inert).toBe(false);
  });

  it("glides back to the flow's framing when the new view moves no camera", async () => {
    open("profile");
    await settled();
    await userEvent.click(control()!);
    await userEvent.click(region("Parts list"));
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
    expect(exploring()).toBe(false);
    expect(document.documentElement.dataset.framing).toBe("B");
    expect(worldMoves().at(-1)).toEqual([
      { transform: transformFor("PARTS", VIEW), offset: 0 },
    ]);
    expect(document.documentElement.dataset.framing).toBe("B");
  });

  it("makes no request on entering, moving or leaving", async () => {
    open("methods");
    await settled();
    vi.mocked(api).mockClear();
    await userEvent.click(control()!);
    await userEvent.click(region("Main view"));
    await userEvent.click(control()!);
    await userEvent.click(region("Detail A"));
    expect(exploring()).toBe(false);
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
