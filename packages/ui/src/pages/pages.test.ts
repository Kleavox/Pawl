import { createHash } from "node:crypto";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";

import { FIT_SCRIPT, FIT_SCRIPT_HASH } from "../world/fit-script";
import { NAV_HOLD, NAV_HOLD_ALLOW, NAV_HOLD_RELEASE } from "../motion";
import { PAGE_CSS } from "../page-css";
import {
  CONSENT_SCRIPT_HASH,
  COPY_SCRIPT_HASH,
  PATH_LIMIT,
  RELEASE_SCRIPT_HASH,
  renderBadRequestPage,
  renderConsentPage,
  renderFaultPage,
  renderLogoutAskPage,
  renderNotesPage,
  renderNotFoundPage,
  renderReleasedPage,
} from "./index";
import { CONSENT_SCRIPT, COPY_SCRIPT, RELEASE_SCRIPT } from "./scripts";

const ISSUER = "https://pawl.example.test";

const CONSENT = {
  issuer: ISSUER,
  client: "Docs <beta>",
  host: "docs.example",
  holder: "ana_01",
  email: "ana@example.test",
  scopes: ["openid", "email", "profile"],
  query: 'client_id=docs&state=a"b',
  days: 7,
};

const ASK = {
  issuer: ISSUER,
  client: "Docs",
  holder: "ana_01",
  days: 5,
  stay: "https://docs.example/bye?state=1&x=2",
  fields: {
    client_id: "docs",
    post_logout_redirect_uri: "https://docs.example/bye?a=1&b=2",
    state: '"><script>x</script>',
  },
};

const PAGES: Record<string, { html: string; framing: string; page: string }> = {
  consent: {
    html: renderConsentPage(CONSENT),
    framing: "C",
    page: "consent",
  },
  ask: { html: renderLogoutAskPage(ASK), framing: "A", page: "ask" },
  released: {
    html: renderReleasedPage({
      issuer: ISSUER,
      client: "Docs",
      next: "https://docs.example/bye?state=1",
      signIn: "/",
    }),
    framing: "WHOLE",
    page: "released",
  },
  "released, nowhere to go": {
    html: renderReleasedPage({
      issuer: ISSUER,
      client: null,
      next: null,
      signIn: "/",
    }),
    framing: "WHOLE",
    page: "released",
  },
  bad: {
    html: renderBadRequestPage({
      issuer: ISSUER,
      clientId: "docs",
      address: "https://other.example/cb",
    }),
    framing: "A",
    page: "bad",
  },
  lost: {
    html: renderNotFoundPage({ issuer: ISSUER, host: "h", path: "/p" }),
    framing: "OFF",
    page: "lost",
  },
  fault: {
    html: renderFaultPage({
      issuer: ISSUER,
      reference: "8F2A-C1",
      retry: ISSUER,
    }),
    framing: "A",
    page: "fault",
  },
  privacy: {
    html: renderNotesPage({
      issuer: ISSUER,
      root: "example.test",
      contact: "privacy@example.test",
      which: "privacy",
    }),
    framing: "N",
    page: "notes",
  },
  terms: {
    html: renderNotesPage({
      issuer: ISSUER,
      root: "example.test",
      contact: "privacy@example.test",
      which: "terms",
    }),
    framing: "N",
    page: "notes",
  },
};

const HASHED: Record<string, string> = {
  [FIT_SCRIPT]: FIT_SCRIPT_HASH,
  [CONSENT_SCRIPT]: CONSENT_SCRIPT_HASH,
  [RELEASE_SCRIPT]: RELEASE_SCRIPT_HASH,
  [COPY_SCRIPT]: COPY_SCRIPT_HASH,
};

function digest(text: string): string {
  return `'sha256-${createHash("sha256").update(text).digest("base64")}'`;
}

function hubOf(html: string): string {
  const hub =
    /<div data-part="hub"[\s\S]*?<\/span><\/div>/u.exec(html)?.[0] ?? "";
  return hub.replaceAll(/<[^>]*>/gu, "");
}

function cellOf(html: string, cell: string): string {
  const found = new RegExp(
    `data-cell="${cell}"[\\s\\S]*?data-value=""[^>]*>([^<]*)<`,
    "u",
  ).exec(html);
  return found?.[1] ?? "";
}

function scriptsOf(html: string): string[] {
  return [...html.matchAll(/<script>([\s\S]*?)<\/script>/gu)].map(
    (found) => found[1] ?? "",
  );
}

describe("the Worker's pages", () => {
  it.each(Object.entries(PAGES))(
    "%s: is drawn on the world at its framing, with the first-paint script raw in the head and nothing that is page chrome",
    (_name, { html, framing, page }) => {
      expect(html).toMatch(/^<!doctype html>/);
      const root = /<html[^>]*>/u.exec(html)?.[0] ?? "";
      expect(root).toContain(`data-framing="${framing}"`);
      expect(root).toContain(`data-page="${page}"`);
      const head = /<head>([\s\S]*?)<\/head>/u.exec(html)?.[1] ?? "";
      expect(head).toContain(`<script>${FIT_SCRIPT}</script>`);
      expect(head).toContain(`<style>${PAGE_CSS}</style>`);
      expect(html).toContain("data-world");
      expect(html).toContain('<meta name="robots" content="noindex"/>');
      expect(html).not.toMatch(/<header\b|<footer\b|<link\b/u);
    },
  );

  it.each(Object.entries(PAGES))(
    "%s: runs no script that is not hashed, and each hash is the one the policy will carry",
    (_name, { html }) => {
      const scripts = scriptsOf(html);
      expect(html.match(/<script/gu) ?? []).toHaveLength(scripts.length);
      expect(scripts).toContain(FIT_SCRIPT);
      for (const text of scripts) {
        expect(HASHED[text], text.slice(0, 40)).toBeDefined();
        expect(digest(text)).toBe(HASHED[text]);
      }
    },
  );

  it("hashes the scripts of the pages that need one, and no others", () => {
    const has = (name: string, text: string) =>
      scriptsOf(PAGES[name]!.html).includes(text);
    expect(has("consent", CONSENT_SCRIPT)).toBe(true);
    expect(has("released", RELEASE_SCRIPT)).toBe(true);
    expect(has("released, nowhere to go", RELEASE_SCRIPT)).toBe(false);
    expect(has("bad", COPY_SCRIPT)).toBe(true);
    for (const name of ["ask", "lost", "fault", "privacy", "terms"]) {
      expect(scriptsOf(PAGES[name]!.html), name).toEqual([FIT_SCRIPT]);
    }
  });

  it("keeps the scripts out of a script element's way", () => {
    for (const text of Object.keys(HASHED)) {
      expect(text).not.toMatch(/<\/script|<!--/iu);
    }
  });

  it("holds no navigation for decoration beyond the times the drawing fixes", () => {
    expect(CONSENT_SCRIPT).toContain(`"allow"?${NAV_HOLD_ALLOW}:${NAV_HOLD}`);
    expect(RELEASE_SCRIPT).toContain(`,${NAV_HOLD_RELEASE})`);
    expect(NAV_HOLD_ALLOW).toBe(260);
    expect(NAV_HOLD).toBe(240);
    expect(NAV_HOLD_RELEASE).toBe(300);
  });

  it("carries the compiled theme and the tokens of the drawing", () => {
    expect(PAGE_CSS).toContain("--color-paper-base");
    expect(PAGE_CSS).toContain("@keyframes land");
    expect(PAGE_CSS).toContain("--ease-draft");
  });
});

describe("the consent page (C1, C2, C3)", () => {
  const html = PAGES.consent!.html;

  it("names the app and its host, escaped, with the three things that cross over", () => {
    expect(html).toContain("Docs &lt;beta&gt; wants to know you.");
    expect(html).toContain("OUTSIDE APP · ASKS ONCE · docs.example");
    expect(html).toContain(">Your username<");
    expect(html).toContain(">ana_01<");
    expect(html).toContain(">Your email<");
    expect(html).toContain(">ana@example.test<");
    expect(html).toContain(">A private ID, only for Docs &lt;beta&gt;<");
    expect(html).toContain("ENGAGED · 7 DAYS");
    expect(html).not.toContain("Docs <beta>");
  });

  it("answers an unknown number of days by saying only that the key is engaged", () => {
    const undated = renderConsentPage({ ...CONSENT, days: undefined });
    expect(undated).toContain(">ENGAGED<");
    expect(undated).not.toMatch(/ENGAGED · /u);
  });

  it("lists only the scopes the app asked for", () => {
    const bare = renderConsentPage({ ...CONSENT, scopes: ["openid"] });
    expect(bare).not.toContain(">Your username<");
    expect(bare).not.toContain(">Your email<");
    expect(bare).toContain("A private ID, only for");
  });

  it("posts straight to Pawl without any script: three submit buttons in one form that carries the request", () => {
    const form = /<form[^>]*id="consent"[^>]*>/u.exec(html)?.[0] ?? "";
    expect(form).toContain('method="post"');
    expect(form).toContain('action="/oauth/consent"');
    expect(html).toContain(
      '<input type="hidden" name="request" value="client_id=docs&amp;state=a&quot;b"/>',
    );
    for (const value of ["allow", "deny", "switch"]) {
      const button = new RegExp(`<button[^>]*value="${value}"[^>]*>`).exec(
        html,
      )?.[0];
      expect(button, value).toContain('type="submit"');
      expect(button, value).toContain('name="decision"');
    }
    expect(form).not.toContain("onsubmit");
  });

  it("holds the stamps back until a decision is made, and shows both texts from the start for the one that is not", () => {
    expect(html).toContain('data-stamp="approved"');
    expect(html).toContain('data-stamp="denied"');
    expect(html).toContain("Handing it to Docs &lt;beta&gt;.");
    expect(html).toContain("Docs &lt;beta&gt; gets nothing.");
    expect(html).toContain(
      "You can take it back any time: Your key → 03 Apps.",
    );
    expect(html.match(/✓ SENT/gu)).toHaveLength(3);
  });

  it("lets the decision stamps follow the list on a phone, where the buttons were, and never lie over a row", () => {
    for (const [stamp, decision] of [
      ["approved", "allow"],
      ["denied", "deny"],
    ]) {
      const wrapper = new RegExp(
        `<div[^>]*data-stamp="${stamp}"[^>]*>`,
        "u",
      ).exec(html)?.[0];
      expect(wrapper, stamp).toContain("max-[700px]:static");
      expect(wrapper, stamp).toContain("max-[700px]:hidden");
      expect(wrapper, stamp).toContain(
        `max-[700px]:in-data-[decision=${decision}]:block`,
      );
      expect(wrapper, stamp).not.toMatch(/max-\[700px\]:(?:top|left)-/u);
    }
    expect(PAGE_CSS).toContain(
      "max-\\[700px\\]\\:in-data-\\[decision\\=allow\\]\\:block",
    );
    expect(PAGE_CSS).toContain(
      "max-\\[700px\\]\\:in-data-\\[decision\\=deny\\]\\:block",
    );
  });

  it("stamps the page FOR the app, with where it goes back to", () => {
    expect(html).toMatch(
      /FOR DOCS &lt;BETA&gt;[\s\S]*?>BACK TO docs\.example</u,
    );
  });

  it("holds the person in the title block", () => {
    expect(cellOf(html, "holder")).toBe("ana_01");
    expect(cellOf(html, "client")).toBe("Docs &lt;beta&gt;");
  });
});

describe("the consent script", () => {
  const form = () => document.getElementById("consent") as HTMLFormElement;
  const root = () => document.documentElement;
  let sent: Mock<(fields: Record<string, string>) => void>;

  beforeEach(() => {
    vi.useFakeTimers();
    sent = vi.fn<(fields: Record<string, string>) => void>();
    vi.spyOn(HTMLFormElement.prototype, "submit").mockImplementation(function (
      this: HTMLFormElement,
    ) {
      sent(
        Object.fromEntries(new FormData(this).entries()) as Record<
          string,
          string
        >,
      );
    });
    document.open();
    document.write(PAGES.consent!.html);
    document.close();
    delete root().dataset.decision;
    new Function(CONSENT_SCRIPT)();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  function press(value: string): boolean {
    let kept = false;
    form().addEventListener(
      "submit",
      (event) => {
        kept = !event.defaultPrevented;
        event.preventDefault();
      },
      { once: true },
    );
    (
      form().querySelector(`button[value="${value}"]`) as HTMLButtonElement
    ).click();
    return kept;
  }

  it("holds Allow for 260 ms, shows the stamp, then posts allow with the request", () => {
    expect(press("allow")).toBe(false);
    expect(root().dataset.decision).toBe("allow");
    vi.advanceTimersByTime(NAV_HOLD_ALLOW - 1);
    expect(sent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(sent).toHaveBeenCalledWith({
      request: 'client_id=docs&state=a"b',
      decision: "allow",
    });
  });

  it("holds Deny for 240 ms, then posts deny", () => {
    expect(press("deny")).toBe(false);
    expect(root().dataset.decision).toBe("deny");
    vi.advanceTimersByTime(NAV_HOLD - 1);
    expect(sent).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(sent).toHaveBeenCalledWith({
      request: 'client_id=docs&state=a"b',
      decision: "deny",
    });
  });

  it("posts once, however often the buttons are pressed", () => {
    press("allow");
    press("deny");
    press("allow");
    vi.advanceTimersByTime(1000);
    expect(sent).toHaveBeenCalledTimes(1);
    expect(root().dataset.decision).toBe("allow");
  });

  it("leaves Switch to the form, with no hold and no stamp", () => {
    expect(press("switch")).toBe(true);
    expect(root().dataset.decision).toBeUndefined();
    vi.advanceTimersByTime(1000);
    expect(sent).not.toHaveBeenCalled();
  });
});

describe("the release script (L2)", () => {
  let go: Mock<(address: string) => void>;

  beforeEach(() => {
    vi.useFakeTimers();
    go = vi.fn<(address: string) => void>();
    vi.stubGlobal("location", { assign: go });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function load(next: string | null): void {
    document.open();
    document.write(
      renderReleasedPage({ issuer: ISSUER, client: "Docs", next, signIn: "/" }),
    );
    document.close();
    new Function(RELEASE_SCRIPT)();
  }

  it("goes on at 300 ms to the address the page itself names", () => {
    load("https://docs.example/bye?state=1&x=2");
    vi.advanceTimersByTime(NAV_HOLD_RELEASE - 1);
    expect(go).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(go).toHaveBeenCalledWith("https://docs.example/bye?state=1&x=2");
  });

  it("goes nowhere when there is no address", () => {
    load(null);
    vi.advanceTimersByTime(5000);
    expect(go).not.toHaveBeenCalled();
  });

  it("goes only to a web address", () => {
    load("javascript:alert(1)");
    vi.advanceTimersByTime(5000);
    expect(go).not.toHaveBeenCalled();
  });
});

describe("the released page (L2)", () => {
  it("names the address in a meta refresh for the browser with no script and in a Continue link, and nowhere else", () => {
    const html = PAGES.released!.html;
    expect(html).toContain(
      '<meta http-equiv="refresh" content="1;url=https://docs.example/bye?state=1"/>',
    );
    expect(html).toMatch(
      /<a[^>]*href="https:\/\/docs\.example\/bye\?state=1"[^>]*>(?:(?!<\/a>).)*Continue/u,
    );
    expect(html.match(/docs\.example\/bye/gu)).toHaveLength(2);
    expect(html).toContain("Back to Docs…");
    expect(html).toContain('data-framing="WHOLE"');
    expect(hubOf(html)).toBe("STATERELEASED");
  });

  it("escapes the address it refreshes to", () => {
    const html = renderReleasedPage({
      issuer: ISSUER,
      client: "Docs",
      next: 'https://docs.example/?a=1&b="2"',
      signIn: "/",
    });
    expect(html).toContain(
      'content="1;url=https://docs.example/?a=1&amp;b=&quot;2&quot;"',
    );
  });

  it("offers to sign in again, and refreshes nowhere, when it has no address", () => {
    const html = PAGES["released, nowhere to go"]!.html;
    expect(html).not.toContain("http-equiv");
    expect(html).toMatch(/<a[^>]*href="\/"[^>]*>(?:(?!<\/a>).)*Sign in again/u);
    expect(html).not.toContain("Back to");
  });
});

describe("the sign-out question (L1)", () => {
  const html = PAGES.ask!.html;

  it("asks on the drawing, naming the app that asked", () => {
    expect(html).toContain("Sign out of Pawl?");
    expect(html).toContain("SIGN OUT · DOCS ASKED");
    expect(hubOf(html)).toBe("STATEENGAGED");
  });

  it("shows the signed-in holder and the days left in the title block, and a dash when it was not told", () => {
    expect(cellOf(html, "holder")).toBe("ana_01");
    expect(cellOf(html, "client")).toBe("Docs");
    expect(cellOf(html, "session")).toBe("ENGAGED · 5 DAYS");
    const bare = renderLogoutAskPage({ ...ASK, holder: null, days: undefined });
    expect(cellOf(bare, "holder")).toBe("—");
    expect(cellOf(bare, "session")).toBe("ENGAGED");
  });

  it("posts the fields it was given to Pawl, escaped, from one form", () => {
    const form = /<form[^>]*id="logout"[^>]*>/u.exec(html)?.[0] ?? "";
    expect(form).toContain('method="post"');
    expect(form).toContain('action="/oauth/logout"');
    expect(html).toContain(
      '<input type="hidden" name="post_logout_redirect_uri" value="https://docs.example/bye?a=1&amp;b=2"/>',
    );
    expect(html).toContain("&quot;&gt;&lt;script&gt;x&lt;/script&gt;");
    expect(html).not.toContain("<script>x");
    expect(html).toMatch(
      /<button[^>]*type="submit"[^>]*>(?:(?!<\/button>).)*Sign out/u,
    );
  });

  it("returns at once, by a plain link, to where it was told", () => {
    expect(html).toMatch(
      /<a[^>]*href="https:\/\/docs\.example\/bye\?state=1&amp;x=2"[^>]*>(?:(?!<\/a>).)*Stay signed in/u,
    );
  });

  it("asks without an app's name when none asked", () => {
    const bare = renderLogoutAskPage({ ...ASK, client: null });
    expect(bare).toContain("SIGN OUT<");
    expect(bare).not.toContain("ASKED");
  });
});

describe("the bad request page (L4)", () => {
  it("shows the client_id and the address it asked for, and nothing the registry holds", () => {
    const html = PAGES.bad!.html;
    expect(html).toContain(">client_id<");
    expect(html).toContain(">docs<");
    expect(html).toContain(">asked to return to<");
    expect(html).toContain(">https://other.example/cb<");
    expect(html).not.toContain("registered address");
    expect(html).toContain("Nothing was shared.");
  });

  it("draws the revision cloud round the address and a delta of one", () => {
    const html = PAGES.bad!.html;
    expect(html.match(/data-part="cloud"/gu)).toHaveLength(1);
    expect(html).toMatch(/data-part="delta"[\s\S]*?>1<\/text>/u);
  });

  it("copies those two lines, and shows the button only to a browser that can run the script", () => {
    const html = PAGES.bad!.html;
    expect(html).toContain(
      'data-copy="client_id: docs\nasked to return to: https://other.example/cb"',
    );
    expect(html).toMatch(/<div hidden=""><button[^>]*data-copy/u);
    expect(COPY_SCRIPT).toContain("navigator.clipboard.writeText");
  });

  it("says a dash for what the request did not carry, and escapes what it did", () => {
    const html = renderBadRequestPage({
      issuer: ISSUER,
      clientId: null,
      address: '"><script>x</script>',
    });
    expect(html).toContain(">—<");
    expect(html).not.toContain("<script>x");
    expect(html).toContain("&quot;&gt;&lt;script&gt;x&lt;/script&gt;");
  });

  it("cuts a long address on the page and keeps it whole in the copy", () => {
    const long = `https://x.example/${"a".repeat(300)}`;
    const html = renderBadRequestPage({
      issuer: ISSUER,
      clientId: "docs",
      address: long,
    });
    expect(html).not.toContain(`>${long}<`);
    expect(html).toContain(`asked to return to: ${long}"`);
    expect(html).toContain("…<");
  });
});

describe("the 404 sheet (L5)", () => {
  it("drops the sticky note beside the button home, and says what was asked for", () => {
    const html = renderNotFoundPage({
      issuer: ISSUER,
      host: "pawl.example.test",
      path: "/settings",
    });
    expect(html).toContain('data-framing="OFF"');
    expect(html).toContain("NOT ON THIS DRAWING.");
    expect(html).toContain("SEE SHEET 2 OF 1.");
    expect(html).toContain("— the drafter");
    expect(html).toMatch(
      /<a[^>]*href="\/"[^>]*>(?:(?!<\/a>).)*Back on the drawing/u,
    );
    expect(html).toContain("pawl.example.test/settings — no such view");
    expect(html).not.toContain('data-part="hub"');
  });

  it("escapes the path", () => {
    const html = renderNotFoundPage({
      issuer: ISSUER,
      host: "h",
      path: '/"><script>alert(1)</script>',
    });
    expect(html).not.toContain("<script>alert(1)");
    expect(html).toContain("/&quot;&gt;&lt;script&gt;alert(1)");
  });

  it("cuts the path at eighty characters", () => {
    const html = renderNotFoundPage({
      issuer: ISSUER,
      host: "h",
      path: `/${"b".repeat(200)}`,
    });
    expect(PATH_LIMIT).toBe(80);
    expect(html).toContain(`h/${"b".repeat(PATH_LIMIT - 1)}… — no such view`);
    expect(html).not.toContain("b".repeat(PATH_LIMIT));
  });

  it("leaves a path of exactly eighty characters whole", () => {
    const path = `/${"c".repeat(PATH_LIMIT - 1)}`;
    const html = renderNotFoundPage({ issuer: ISSUER, host: "h", path });
    expect(html).toContain(`h${path} — no such view`);
  });
});

describe("the 500 sheet (L6)", () => {
  it("shows the reference once, quotes it, and retries by a link", () => {
    const html = PAGES.fault!.html;
    expect(html).toContain("The mechanism stuck.");
    expect(html.match(/REFERENCE 8F2A-C1/gu)).toHaveLength(1);
    expect(html).toContain("Quote it if you write to the owner.");
    expect(html).toMatch(
      /<a[^>]*href="https:\/\/pawl\.example\.test"[^>]*>(?:(?!<\/a>).)*Try again/u,
    );
    expect(html).toContain("FAULT");
    expect(hubOf(html)).toBe("FAULT500");
  });

  it("says nothing of a reference it was not given, and escapes one it was", () => {
    expect(
      renderFaultPage({ issuer: ISSUER, reference: null, retry: ISSUER }),
    ).not.toContain("REFERENCE");
    const html = renderFaultPage({
      issuer: ISSUER,
      reference: "<b>",
      retry: ISSUER,
    });
    expect(html).toContain("REFERENCE &lt;b&gt;");
    expect(html).not.toContain("<b>");
  });

  it("tears the corner away once, leaving the table", () => {
    const html = PAGES.fault!.html;
    expect(html.match(/data-enter="tear"/gu)).toHaveLength(1);
    expect(html).toContain("fill-paper-sunk");
  });
});

describe("the notes pages (L7)", () => {
  const facts = {
    issuer: ISSUER,
    root: "example.test",
    contact: "privacy@example.test",
  };

  it("read down the notes column from note 4 and note 5, with every section of the text", () => {
    const privacy = renderNotesPage({ ...facts, which: "privacy" });
    const terms = renderNotesPage({ ...facts, which: "terms" });
    for (let part = 1; part <= 12; part += 1) {
      expect(privacy).toContain(`id="note-${part}"`);
    }
    for (let part = 1; part <= 13; part += 1) {
      expect(terms).toContain(`id="note-${part}"`);
    }
    expect(privacy).toContain("NOTE 4 · PRIVACY");
    expect(privacy).toContain("signs nobody in, not even the tab that asked");
    expect(privacy).toContain("drops the password and passkeys set up so far");
    expect(terms).toContain("NOTE 5 · TERMS");
    expect(privacy).toContain('href="/notes/terms"');
    expect(terms).toContain('href="/notes/privacy"');
    expect(privacy).toContain('href="mailto:privacy@example.test"');
    expect(privacy).toContain("pawl.example.test");
  });

  it("name every value the key keeps in the browser, the revision letter among them", () => {
    const html = renderNotesPage({ ...facts, which: "privacy" });
    for (const name of [
      "pawl.sound",
      "pawl.rev",
      "pawl.passkey-offer",
      "pawl.away",
    ]) {
      expect(html).toContain(name);
    }
    expect(html).toContain("The last four entries are values kept by your");
    expect(html).toContain("steps when you turn the wheel a full turn by hand");
  });

  it("scroll as a page, with the world moving behind the text", () => {
    const html = renderNotesPage({ ...facts, which: "privacy" });
    expect(html).toContain('data-framing="N"');
    expect(html).toContain('<main data-detail="N"');
    expect(html).toContain("relative overflow-x-clip");
    expect(html).not.toContain("fixed inset-0");
  });

  it("name no domain but the ones they are given", () => {
    for (const which of ["privacy", "terms"] as const) {
      const html = renderNotesPage({ ...facts, which });
      const text = html.replace(/<style>[\s\S]*?<\/style>/u, "");
      expect(text.replaceAll(/example\.test/gu, "")).not.toMatch(
        /\b[a-z0-9-]+\.(?:xyz|com|org|net)\b/u,
      );
    }
  });
});

describe("the Worker's pages on a phone", () => {
  function parsed(html: string): Document {
    return new DOMParser().parseFromString(html, "text/html");
  }

  const LABELS: Record<string, string> = {
    consent: "SECTION C–C · WHAT CROSSES OVER",
    ask: "DETAIL A · SIGN-OUT",
    released: "RELEASED · SIGNED OUT",
    "released, nowhere to go": "RELEASED · SIGNED OUT",
    bad: "DETAIL A · FAULT",
    lost: "SHEET 2 OF 1 · NOT ON THIS DRAWING",
    fault: "DETAIL A · FAULT",
    privacy: "NOTES · PRIVACY",
    terms: "NOTES · TERMS OF USE",
  };

  it.each(Object.entries(PAGES))(
    "%s: lifts its one detail off the sheet as a card, with its label first and nothing of it in the sheet",
    (name, { html }) => {
      const doc = parsed(html);
      const cards = doc.querySelectorAll("[data-detail]");
      expect(cards).toHaveLength(1);
      const card = cards[0]!;
      expect(card.closest("[data-sheet]")).toBeNull();
      expect(card.closest("[data-details]")).not.toBeNull();
      expect(card.firstElementChild!.getAttribute("data-part")).toBe(
        "card-label",
      );
      expect(card.firstElementChild!.textContent).toBe(LABELS[name]);
      expect(doc.querySelector("[data-sheet] svg")).not.toBeNull();
    },
  );

  it("sits at the card's top for its framing, from the stylesheet and not a script", () => {
    expect(PAGE_CSS).toContain("--card-y:290px");
    expect(PAGE_CSS).toContain("--card-y:340px");
    expect(PAGE_CSS).toContain("html[data-framing=WHOLE] [data-detail=A]");
    expect(PAGE_CSS).toContain("[data-detail=C]");
    expect(PAGE_CSS).toContain("[data-detail=OFF]");
    expect(PAGE_CSS).toContain("[data-detail=N]");
    expect(PAGE_CSS).toContain("[data-sheet]");
    expect(PAGE_CSS).toContain("not all and (min-width:700px)");
  });

  it("never lets the page be wider than the phone: the world is the window's width, the card is inset 12 px", () => {
    const world = parsed(PAGES.consent!.html).querySelector("[data-world]")!;
    expect(world.className).toContain("max-[700px]:w-full");
    expect(world.className).toContain("max-[700px]:h-dvh");
    const card = parsed(PAGES.consent!.html).querySelector("[data-detail]")!;
    expect(card.className).toContain("max-[700px]:inset-x-[12px]");
    expect(card.className).toContain("max-[700px]:overflow-x-clip");
  });

  it("keeps the notes page out of the document's own scroll on a phone: the sheet is clipped, not left to overflow the page", () => {
    const notes = parsed(PAGES.privacy!.html);
    const camera = notes.querySelector("[data-camera]")!.className;
    expect(camera).toContain("relative");
    expect(camera).toContain("max-[700px]:fixed");
    expect(camera).toContain("max-[700px]:inset-0");
    expect(camera).toContain("max-[700px]:overflow-clip");
    expect(notes.querySelector("[data-world]")!.className).toContain(
      "max-[700px]:h-dvh",
    );
    expect(notes.querySelector("main[data-detail='N']")).not.toBeNull();
    expect(
      notes.querySelector("[data-sheet] [data-enter='marker']"),
    ).not.toBeNull();
  });
});

describe("the Worker's pages that fill the screen", () => {
  it.each(["consent", "ask", "released", "bad", "lost", "fault"])(
    "%s: clips its camera, so nothing can scroll the sheet out of its framing",
    (name) => {
      const box = new DOMParser()
        .parseFromString(PAGES[name]!.html, "text/html")
        .querySelector("[data-camera]")!;
      expect(box.className).toContain("overflow-clip");
      expect(box.className).not.toContain("overflow-hidden");
    },
  );
});

describe("the revision in the title block", () => {
  const BUILD = "3ff810f";
  const asked = [
    ["consent", renderConsentPage({ ...CONSENT, build: BUILD })],
    ["ask", renderLogoutAskPage({ ...ASK, build: BUILD })],
    [
      "released",
      renderReleasedPage({
        issuer: ISSUER,
        client: null,
        next: null,
        signIn: "/",
        build: BUILD,
      }),
    ],
    [
      "bad",
      renderBadRequestPage({
        issuer: ISSUER,
        clientId: null,
        address: null,
        build: BUILD,
      }),
    ],
    [
      "lost",
      renderNotFoundPage({
        issuer: ISSUER,
        host: "h",
        path: "/p",
        build: BUILD,
      }),
    ],
    [
      "fault",
      renderFaultPage({
        issuer: ISSUER,
        reference: "8F2A-C1",
        retry: ISSUER,
        build: BUILD,
      }),
    ],
    [
      "notes",
      renderNotesPage({
        issuer: ISSUER,
        root: "example.test",
        contact: "privacy@example.test",
        which: "terms",
        build: BUILD,
      }),
    ],
  ] as const;

  const rev = (html: string): string | undefined =>
    /data-cell="rev"[\s\S]*?data-value=""[^>]*>([^<]*)</u.exec(html)?.[1];

  it.each(asked)(
    "reads the build on the %s page, as the key does",
    (_, html) => {
      expect(rev(html)).toBe(`A · ${BUILD}`);
    },
  );

  it("says only the letter when it is told no build", () => {
    expect(rev(PAGES.lost!.html)).toBe("A");
  });
});
