import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { AGREEMENT, Terms } from "../pages/notes";
import { Agreement } from "./Agreement";
import { SheetLinks } from "./SheetLinks";

const FACTS = {
  root: "kleavox.xyz",
  host: "pawl.kleavox.xyz",
  contact: "hello@kleavox.xyz",
};

const OPENS_ELSEWHERE = { target: "_blank", rel: "noopener noreferrer" };

function clauseOne(): string {
  const { container, unmount } = render(<Terms {...FACTS} />);
  const text = container.querySelector('[data-clause="1.1"]')!.lastElementChild!
    .textContent!;
  unmount();
  return text;
}

const firstSentence = (text: string): string => `${text.split(". ")[0]}.`;

describe("the agreement line", () => {
  it("is clause 1.1's first sentence with the host dropped and 'these terms' read as 'the terms'", () => {
    const expected = firstSentence(clauseOne())
      .replace(` at ${FACTS.host}`, "")
      .replace("these terms", "the terms");
    expect(expected).toBe(
      "By making a key or signing in, you accept the terms and the privacy note.",
    );
    const { container } = render(<Agreement />);
    expect(container.textContent).toBe(expected);
  });

  it("comes from the same source as the clause, which says it once", () => {
    expect(firstSentence(clauseOne())).toBe(
      `${AGREEMENT.before(FACTS.host)}${AGREEMENT.link}.`,
    );
    expect(clauseOne()).toBe(
      `${AGREEMENT.before(FACTS.host)}${AGREEMENT.link}. If you do not accept them, do not use Pawl.`,
    );
  });

  it("links 'terms' to /terms and 'privacy note' to /privacy, each opening a new page", () => {
    render(<Agreement />);
    const terms = screen.getByRole("link", { name: "terms" });
    const privacy = screen.getByRole("link", { name: "privacy note" });
    expect(terms).toHaveAttribute("href", "/terms");
    expect(privacy).toHaveAttribute("href", "/privacy");
    expect(screen.getAllByRole("link")).toHaveLength(2);
    for (const link of [terms, privacy]) {
      expect(link).toHaveAttribute("target", OPENS_ELSEWHERE.target);
      expect(link).toHaveAttribute("rel", OPENS_ELSEWHERE.rel);
      expect(link.classList).toContain("underline");
      expect(link.classList).toContain("hover:decoration-signal-base");
      expect(link.classList).toContain("focus-visible:decoration-signal-base");
    }
  });

  it("leaves its second sentence out", () => {
    const { container } = render(<Agreement />);
    expect(container.textContent).not.toMatch(/do not use/iu);
    expect(container.textContent).not.toContain(" at ");
  });
});

describe("the sheet line", () => {
  it("links SHEET 2 · PRIVACY to /privacy and SHEET 3 · TERMS to /terms", () => {
    render(<SheetLinks />);
    expect(
      screen.getByRole("link", { name: "SHEET 2 · PRIVACY" }),
    ).toHaveAttribute("href", "/privacy");
    expect(
      screen.getByRole("link", { name: "SHEET 3 · TERMS" }),
    ).toHaveAttribute("href", "/terms");
    expect(screen.getAllByRole("link")).toHaveLength(2);
  });

  it("stays in the same tab unless the page says otherwise", () => {
    render(<SheetLinks />);
    for (const link of screen.getAllByRole("link")) {
      expect(link).not.toHaveAttribute("target");
      expect(link).not.toHaveAttribute("rel");
    }
  });

  it("opens each sheet in a new page, with no opener, when told to", () => {
    render(<SheetLinks newTab />);
    for (const link of screen.getAllByRole("link")) {
      expect(link).toHaveAttribute("target", OPENS_ELSEWHERE.target);
      expect(link).toHaveAttribute("rel", OPENS_ELSEWHERE.rel);
    }
  });

  it("shows only below 700 px, by CSS, so it needs no script", () => {
    const { container } = render(<SheetLinks />);
    const line = container.firstElementChild!;
    expect(line.classList).toContain("hidden");
    expect(line.classList).toContain("max-[700px]:flex");
    expect(line.classList).toContain("type-label");
  });

  it("gives each link a hit area at least 24 px high and an underline that turns signal on hover and focus", () => {
    render(<SheetLinks />);
    for (const link of screen.getAllByRole("link")) {
      expect(link.classList).toContain("min-h-[24px]");
      expect(link.classList).toContain("underline");
      expect(link.classList).toContain("hover:decoration-signal-base");
      expect(link.classList).toContain("focus-visible:decoration-signal-base");
    }
  });
});
