import { screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { sectionOf, VIEWS } from "../flow";
import { api } from "../helpers";
import { renderPass } from "../test-kit";

vi.mock("../helpers", async (actual) => ({
  ...(await actual<typeof import("../helpers")>()),
  api: vi.fn(),
  returnTo: null,
}));

const ADMIN = {
  id: "a1",
  email: "owner@b.test",
  username: "owner",
  role: "ADMIN" as const,
};

const SECTIONS = ["profile", "devices", "apps", "security", "registry"];

const CARDS = [
  "note",
  "profile",
  "profile-name",
  "profile-key",
  "devices",
  "apps",
  "security",
  "delete",
  "registry",
  "registry-name",
  "registry-trust",
  "registry-return",
  "registry-more",
  "registry-access",
  "registry-who",
  "registry-remove",
];

const OFF_CARD = ["revisions", "registry-secret"];

const SAID = "By making a key or signing in, you accept the terms";

function served(): void {
  vi.mocked(api).mockImplementation(async (path: string) => {
    if (path === "/api/account")
      return { user: ADMIN, providers: ["password"] };
    if (path === "/api/sessions") return { sessions: [] };
    if (path === "/api/account/grants") return { grants: [] };
    if (path === "/api/passkeys") return { passkeys: [] };
    if (path.startsWith("/api/account/sign-ins")) return { signIns: [] };
    if (path === "/api/registry/clients") return { clients: [] };
    return { ok: true };
  });
}

function panels(root: HTMLElement = document.body): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("[data-view-panel]")];
}

function panel(name: string): HTMLElement {
  return document.querySelector<HTMLElement>(`[data-view-panel='${name}']`)!;
}

function namedWith(text: string): string[] {
  return panels()
    .filter((each) => each.textContent?.includes(text))
    .map((each) => each.dataset.viewPanel!);
}

function sheetLinks(): HTMLAnchorElement[] {
  return [
    ...document.querySelectorAll<HTMLAnchorElement>(
      'a[href="/privacy"], a[href="/terms"]',
    ),
  ];
}

beforeEach(() => {
  vi.mocked(api).mockReset();
  served();
});

describe("the agreement line on the signed-out page", () => {
  it("is said on the sign-in actions and on the new-key step, and in no other view", () => {
    renderPass({ view: "methods" });
    expect(namedWith(SAID)).toEqual(["methods", "register"]);
  });

  it("reads the sentence of clause 1.1 with the terms and the privacy note linked", () => {
    renderPass({ view: "methods" });
    for (const name of ["methods", "register"]) {
      const view = within(panel(name));
      const sentence = view.getByText(/By making a key or signing in/u);
      expect(sentence.textContent).toBe(
        "By making a key or signing in, you accept the terms and the privacy note.",
      );
      expect(
        view.getByRole("link", { name: "terms", hidden: true }),
      ).toHaveAttribute("href", "/terms");
      expect(
        view.getByRole("link", { name: "privacy note", hidden: true }),
      ).toHaveAttribute("href", "/privacy");
    }
  });

  it("is not said in the code, password, verify, welcome or key views", () => {
    renderPass({ view: "methods" });
    for (const name of [
      "email",
      "code",
      "password",
      "register-key",
      "welcome",
      "welcome-key",
      "verify",
      "locked",
      "released",
      "gone",
    ]) {
      expect(panel(name), name).not.toBeNull();
      expect(panel(name).textContent, name).not.toContain("By making");
    }
  });

  it("puts no sheet line on any signed-out view but the note", () => {
    renderPass({ view: "methods" });
    const lines = document.querySelectorAll('[data-part="sheet-links"]');
    expect(
      [...lines].map(
        (line) =>
          line.closest<HTMLElement>("[data-view-panel]")!.dataset.viewPanel,
      ),
    ).toEqual(["note"]);
  });
});

describe("the signed-in key", () => {
  it("says no agreement on any section", async () => {
    renderPass({ view: "profile" }, { user: ADMIN });
    await screen.findByRole("heading", { name: "Profile." });
    for (const name of SECTIONS) {
      expect(panel(name).textContent, name).not.toContain("By making");
    }
  });

  it("names every signed-in key card: each view that has a section, and the note, but not the revisions table or the secret", () => {
    const named = VIEWS.filter(
      (view) =>
        view === "note" ||
        (sectionOf(view) !== null && !OFF_CARD.includes(view)),
    );
    expect([...named].sort()).toEqual([...CARDS].sort());
  });

  it("ends every signed-in key card with the sheet line, and no other view", async () => {
    renderPass({ view: "profile" }, { user: ADMIN });
    await screen.findByRole("heading", { name: "Profile." });
    const carrying = panels()
      .filter((each) => each.querySelector('[data-part="sheet-links"]'))
      .map((each) => each.dataset.viewPanel);
    expect([...carrying].sort()).toEqual([...CARDS].sort());
    for (const name of OFF_CARD) {
      expect(panel(name), name).not.toBeNull();
      expect(
        panel(name).querySelector('[data-part="sheet-links"]'),
        name,
      ).toBeNull();
    }
    for (const name of CARDS) {
      expect(panel(name), name).not.toBeNull();
      const line = panel(name).lastElementChild!;
      expect(line).toHaveAttribute("data-part", "sheet-links");
      const links = within(line as HTMLElement).getAllByRole("link", {
        hidden: true,
      });
      expect(links.map((each) => each.textContent)).toEqual([
        "SHEET 2 · PRIVACY",
        "SHEET 3 · TERMS",
      ]);
      expect(links.map((each) => each.getAttribute("href"))).toEqual([
        "/privacy",
        "/terms",
      ]);
    }
  });
});

describe("every link to a sheet on the page", () => {
  it("stays in the same tab", async () => {
    renderPass({ view: "profile" }, { user: ADMIN });
    await waitFor(() =>
      expect(panel("registry").querySelector("a")).not.toBeNull(),
    );
    const links = sheetLinks();
    expect(links.length).toBeGreaterThanOrEqual(18);
    for (const link of links) {
      expect(link, link.outerHTML).not.toHaveAttribute("target");
      expect(link, link.outerHTML).not.toHaveAttribute("rel");
    }
  });

  it("includes the notes, the title block, the agreement and the sheet line", async () => {
    renderPass({ view: "methods" });
    const where = (area: string): HTMLAnchorElement[] =>
      sheetLinks().filter((each) => each.closest(area) !== null);
    expect(where('[data-part="notes"]')).toHaveLength(2);
    expect(where('[data-part="title-block"]')).toHaveLength(2);
    expect(where('[data-view-panel="methods"]')).toHaveLength(2);
    expect(where('[data-view-panel="register"]')).toHaveLength(2);
    for (const link of sheetLinks()) {
      expect(link).not.toHaveAttribute("target");
    }
  });
});
