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
  renderNotFoundPage,
  renderRefusedPage,
  renderReleasedPage,
  renderSheetPage,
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

const REFUSED = {
  issuer: ISSUER,
  client: "Docs <beta>",
  host: "docs.example",
  username: "ana_01",
  email: "ana@example.test",
  rule: "listed" as const,
  query: 'client_id=docs&state=a"b&redirect_uri=https://docs.example/cb',
  back: "https://docs.example/cb?error=access_denied&state=a%22b&iss=https%3A%2F%2Fpawl.example.test",
  days: 6,
};

const PAGES: Record<string, { html: string; framing: string; page: string }> = {
  consent: {
    html: renderConsentPage(CONSENT),
    framing: "C",
    page: "consent",
  },
  ask: { html: renderLogoutAskPage(ASK), framing: "A", page: "ask" },
  refused: {
    html: renderRefusedPage(REFUSED),
    framing: "A",
    page: "refused",
  },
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
    html: renderSheetPage({
      issuer: ISSUER,
      root: "example.test",
      contact: "privacy@example.test",
      which: "privacy",
    }),
    framing: "SHEET",
    page: "sheet",
  },
  terms: {
    html: renderSheetPage({
      issuer: ISSUER,
      root: "example.test",
      contact: "privacy@example.test",
      which: "terms",
    }),
    framing: "SHEET",
    page: "sheet",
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
      expect(html).not.toMatch(/<header\b|<footer\b/u);
      expect(head.match(/<link\b[^>]*>/gu)).toEqual([
        '<link rel="icon" type="image/png" sizes="192x192" href="/icon-192.png"/>',
        '<link rel="icon" type="image/png" sizes="512x512" href="/icon-512.png"/>',
        '<link rel="icon" type="image/svg+xml" sizes="any" href="/favicon.svg"/>',
      ]);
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

  it.each(Object.entries(PAGES).filter(([, { page }]) => page !== "sheet"))(
    "%s: writes notes 4 and 5 as plain links to the sheets, which work with no script",
    (_name, { html }) => {
      expect(html).toMatch(
        /<p data-note="4"[^>]*>4\. PRIVACY — <a href="\/privacy"[^>]*aria-label="See sheet 2: privacy"[^>]*>SEE SHEET 2<\/a>\.<\/p>/u,
      );
      expect(html).toMatch(
        /<p data-note="5"[^>]*>5\. TERMS OF USE — <a href="\/terms"[^>]*aria-label="See sheet 3: terms of use"[^>]*>SEE SHEET 3<\/a>\.<\/p>/u,
      );
    },
  );

  it("hashes the scripts of the pages that need one, and no others", () => {
    const has = (name: string, text: string) =>
      scriptsOf(PAGES[name]!.html).includes(text);
    expect(has("consent", CONSENT_SCRIPT)).toBe(true);
    expect(has("released", RELEASE_SCRIPT)).toBe(true);
    expect(has("released, nowhere to go", RELEASE_SCRIPT)).toBe(false);
    expect(has("bad", COPY_SCRIPT)).toBe(true);
    for (const name of [
      "ask",
      "refused",
      "lost",
      "fault",
      "privacy",
      "terms",
    ]) {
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
    expect(html).toContain("OPEN · 7 DAYS");
    expect(html).not.toContain("Docs <beta>");
  });

  it("answers an unknown number of days by saying only that the key is engaged", () => {
    const undated = renderConsentPage({ ...CONSENT, days: undefined });
    expect(cellOf(undated, "session")).toBe("OPEN");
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
      expect(wrapper, stamp).toContain("phone:static");
      expect(wrapper, stamp).toContain("phone:hidden");
      expect(wrapper, stamp).toContain(
        `phone:in-data-[decision=${decision}]:block`,
      );
      expect(wrapper, stamp).not.toMatch(/phone:(?:top|left)-/u);
    }
    expect(PAGE_CSS).toContain(
      "phone\\:in-data-\\[decision\\=allow\\]\\:block",
    );
    expect(PAGE_CSS).toContain("phone\\:in-data-\\[decision\\=deny\\]\\:block");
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

  it("ends the card with the sheet line, shown on a phone only, whose links stay in this tab", () => {
    const line =
      /<div[^>]*data-part="sheet-links"[^>]*>[\s\S]*?<\/div>/u.exec(
        html,
      )?.[0] ?? "";
    expect(line).toContain("hidden");
    expect(line).toContain("phone:flex");
    expect(line).toMatch(
      /<a href="\/privacy"[^>]*>SHEET 2 · PRIVACY<\/a>\s*<a href="\/terms"[^>]*>SHEET 3 · TERMS<\/a>/u,
    );
    const card = /<div[^>]*data-detail="C"[\s\S]*$/u.exec(html)?.[0] ?? "";
    const stamps = card.indexOf('data-stamp="denied"');
    expect(stamps).toBeGreaterThan(-1);
    expect(card.indexOf('data-part="sheet-links"')).toBeGreaterThan(stamps);
    expect(html.match(/data-part="sheet-links"/gu)).toHaveLength(1);
  });
});

describe("the links to the sheets on the Worker's pages", () => {
  it.each(Object.entries(PAGES))(
    "%s: every link to /privacy or /terms stays in this tab",
    (_name, { html }) => {
      const links = [...html.matchAll(/<a\b[^>]*>/gu)]
        .map((found) => found[0])
        .filter((tag) => /href="\/(?:privacy|terms)"/u.test(tag));
      expect(links.length).toBeGreaterThan(0);
      for (const tag of links) {
        expect(tag).not.toContain("target=");
        expect(tag).not.toContain("noopener");
      }
    },
  );

  it("only the consent page carries the phone sheet line", () => {
    for (const [name, { html }] of Object.entries(PAGES)) {
      expect(html.includes('data-part="sheet-links"'), name).toBe(
        name === "consent",
      );
    }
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
    document.write(PAGES.consent!.html.replace(FIT_SCRIPT, ""));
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
      renderReleasedPage({
        issuer: ISSUER,
        client: "Docs",
        next,
        signIn: "/",
      }).replace(FIT_SCRIPT, ""),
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
    expect(hubOf(html)).toBe("STATECLOSED");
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

  it("says in Detail D that the pawl is down once signed out and clear while signed in, and turns Detail D's parts with the main ones, with no script", () => {
    const doc = new DOMParser().parseFromString(
      PAGES.released!.html,
      "text/html",
    );
    const detail = doc.querySelector('[data-part="detail-d"]')!;
    const shown = [...detail.querySelectorAll<SVGElement>("[data-shows]")]
      .filter((el) => el.style.opacity !== "0")
      .map((el) => el.textContent);
    expect(shown).toEqual(["PAWL ENGAGED · SCALE 2.6 : 1"]);
    const turn = (selector: string): string | undefined =>
      doc.querySelector<SVGElement>(selector)?.style.transform;
    expect(turn('[data-part="detail-pawl"]')).toBe(turn('[data-part="pawl"]'));
    expect(turn('[data-part="detail-wheel"]')).toBe(
      turn('[data-part="wheel"]'),
    );
    const ask = new DOMParser().parseFromString(PAGES.ask!.html, "text/html");
    expect(
      [...ask.querySelectorAll<SVGElement>("[data-shows]")]
        .filter((el) => el.style.opacity !== "0")
        .map((el) => el.textContent),
    ).toEqual(["PAWL CLEAR · SCALE 2.6 : 1"]);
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
    expect(hubOf(html)).toBe("STATEOPEN");
  });

  it("shows the signed-in holder and the days left in the title block, and a dash when it was not told", () => {
    expect(cellOf(html, "holder")).toBe("ana_01");
    expect(cellOf(html, "client")).toBe("Docs");
    expect(cellOf(html, "session")).toBe("OPEN · 5 DAYS");
    const bare = renderLogoutAskPage({ ...ASK, holder: null, days: undefined });
    expect(cellOf(bare, "holder")).toBe("—");
    expect(cellOf(bare, "session")).toBe("OPEN");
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

describe("the refused page", () => {
  const html = PAGES.refused!.html;
  const owner = renderRefusedPage({ ...REFUSED, rule: "owner" });

  it("tags the sheet and says on the drawing that the key does not get in", () => {
    expect(html).toContain("ACCESS · THIS APP IS NOT OPEN TO YOUR KEY");
    expect(html).toContain("Docs &lt;beta&gt; doesn&#x27;t let this key in.");
    expect(hubOf(html)).toBe("ACCESSNO");
    expect(html).toContain(
      "<title>Docs &lt;beta&gt; doesn&#x27;t let this key in · Pawl</title>",
    );
  });

  it("says what a listed rule means, and what an owner rule means, in the app's name", () => {
    expect(html).toContain(
      "Its owner lets in only the people they listed. Nothing new was shared with Docs &lt;beta&gt;.",
    );
    expect(html).not.toContain("only the owner");
    expect(owner).toContain(
      "Its owner lets in only the owner&#x27;s key. Nothing new was shared with Docs &lt;beta&gt;.",
    );
    expect(owner).not.toContain("the people they listed");
  });

  it("shows which key is signed in and which app it is, as two facts", () => {
    expect(html).toContain(">signed in as<");
    expect(html).toContain(">ana_01 · ana@example.test<");
    expect(html).toContain(">app<");
    expect(html).toContain(">Docs &lt;beta&gt; · docs.example<");
  });

  it("holds the person in the title block, with the days left", () => {
    expect(cellOf(html, "holder")).toBe("ana_01");
    expect(cellOf(html, "client")).toBe("Docs &lt;beta&gt;");
    expect(cellOf(html, "session")).toBe("OPEN · 6 DAYS");
  });

  it("posts the request to Pawl to use another key, escaped, from one form", () => {
    const form = /<form[^>]*id="switch"[^>]*>/u.exec(html)?.[0] ?? "";
    expect(form).toContain('method="post"');
    expect(form).toContain('action="/oauth/switch"');
    expect(html).toContain(
      '<input type="hidden" name="request" value="client_id=docs&amp;state=a&quot;b&amp;redirect_uri=https://docs.example/cb"/>',
    );
    expect(html).toMatch(
      /<button[^>]*type="submit"[^>]*>(?:(?!<\/button>).)*Use another key/u,
    );
    expect(html.match(/<form\b/gu)).toHaveLength(1);
  });

  it("goes back to the app by a plain link to the refusal, with no script", () => {
    expect(html).toMatch(
      /<a[^>]*href="https:\/\/docs\.example\/cb\?error=access_denied&amp;state=a%22b&amp;iss=https%3A%2F%2Fpawl\.example\.test"[^>]*>(?:(?!<\/a>).)*Back to Docs &lt;beta&gt;/u,
    );
    expect(scriptsOf(html)).toEqual([FIT_SCRIPT]);
  });

  it("makes Use another key the primary action and Back to the app the ghost one", () => {
    expect(html).toMatch(
      /<button[^>]*data-kind="primary"[^>]*>(?:(?!<\/button>).)*Use another key/u,
    );
    expect(html).toMatch(
      /<a[^>]*data-kind="ghost"[^>]*>(?:(?!<\/a>).)*Back to Docs/u,
    );
  });

  it("names no app but the one it was given", () => {
    for (const text of [html, owner]) {
      expect(text.match(/Docs &lt;beta&gt;/gu)!.length).toBeGreaterThanOrEqual(
        4,
      );
      expect(text).not.toMatch(/\b(?:Notes|Forgejo|Arcane|Pawl wants)\b/u);
    }
  });

  it("leaves out the days it was not told", () => {
    const bare = renderRefusedPage({ ...REFUSED, days: undefined });
    expect(cellOf(bare, "session")).toBe("OPEN");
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
    expect(html).toContain("SEE SHEET 4 OF 3.");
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

describe("the drawing set: sheets 2 and 3", () => {
  const facts = {
    issuer: ISSUER,
    root: "example.test",
    contact: "privacy@example.test",
  };
  const SET = {
    privacy: {
      no: "2",
      other: "terms",
      otherNo: "3",
      title: "PAWL — PRIVACY",
      label: "PWL-001 · SHEET 2 OF 3 · PRIVACY",
      clauses: 12,
    },
    terms: {
      no: "3",
      other: "privacy",
      otherNo: "2",
      title: "PAWL — TERMS OF USE",
      label: "PWL-001 · SHEET 3 OF 3 · TERMS OF USE",
      clauses: 13,
    },
  } as const;
  const doc = (which: "privacy" | "terms"): Document =>
    new DOMParser().parseFromString(
      renderSheetPage({ ...facts, which }),
      "text/html",
    );
  const top = (page: Document): Element =>
    page.querySelector("[data-sheet-no]:not([data-under])")!;
  const under = (page: Document): HTMLElement =>
    page.querySelector<HTMLElement>("[data-under]")!;
  const cell = (sheet: Element, name: string): string =>
    sheet.querySelector(`[data-cell="${name}"] [data-value]`)?.textContent ??
    "";

  it.each(["privacy", "terms"] as const)(
    "%s: is a real sheet, with its border, its zones and its own title block",
    (which) => {
      const page = doc(which);
      const sheet = top(page);
      const set = SET[which];
      expect(sheet.getAttribute("data-sheet-no")).toBe(set.no);
      expect(sheet.querySelector('[data-part="border"]')).not.toBeNull();
      const zones = (kind: string) =>
        [...sheet.querySelectorAll(`[data-zone="${kind}"]`)].map(
          (zone) => zone.textContent,
        );
      expect(zones("column").toSorted()).toEqual([
        "1",
        "1",
        "2",
        "2",
        "3",
        "3",
        "4",
        "4",
      ]);
      expect(zones("row").toSorted()).toEqual([
        "A",
        "A",
        "B",
        "B",
        "C",
        "C",
        "D",
        "D",
        "E",
        "E",
        "F",
        "F",
      ]);
      expect(sheet.querySelectorAll('[data-part="ticks"] > *').length).toBe(
        2 * 3 + 2 * 5,
      );
      const block = sheet.querySelector('[data-part="title-block"]')!;
      expect(block).not.toBeNull();
      expect(cell(block, "title")).toBe(set.title);
      expect(cell(block, "dwg-no")).toBe("PWL-001");
      expect(cell(block, "sheet")).toBe(`${set.no} OF 3`);
      expect(
        block.querySelector('[data-cell="sheet"] [data-label]')!.textContent,
      ).toBe("SHEET");
      expect(cell(block, "effective")).toBe("10 DEC 2026");
      expect(top(page).textContent).toContain("Effective 10 December 2026.");
      expect(cell(block, "contact")).toBe("privacy@example.test");
      expect(cell(block, "rev")).toBe("A");
      expect(
        block.querySelector('[data-cell="contact"]')!.getAttribute("href"),
      ).toBe("mailto:privacy@example.test");
      expect(sheet.lastElementChild!.contains(block)).toBe(true);
    },
  );

  it.each(["privacy", "terms"] as const)(
    "%s: lays the other sheet under it, offset 40 down and right, its own title block beneath",
    (which) => {
      const page = doc(which);
      const set = SET[which];
      const below = under(page);
      const sheet = top(page);
      expect(below.getAttribute("data-sheet-no")).toBe(set.otherNo);
      expect(below.style.top).toBe("40px");
      expect(below.style.left).toBe("40px");
      expect(below.className).toContain("relative");
      expect(below.className).toContain("[grid-area:1/1]");
      expect(sheet.className).toContain("[grid-area:1/1]");
      expect(below.parentElement).toBe(sheet.parentElement);
      expect(
        below.compareDocumentPosition(sheet) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(below.getAttribute("href")).toBe(`/${set.other}`);
      expect(below.getAttribute("aria-hidden")).toBe("true");
      expect(below.getAttribute("tabindex")).toBe("-1");
      expect(below.className).toContain("phone:hidden");
      expect(below.querySelector('[data-part="border"]')).not.toBeNull();
      const block = below.querySelector('[data-part="title-block"]')!;
      expect(cell(block, "sheet")).toBe(`${set.otherNo} OF 3`);
      expect(cell(block, "dwg-no")).toBe("PWL-001");
    },
  );

  it.each(["privacy", "terms"] as const)(
    "%s: is framed on the table at SHEET, read as a page, and heads its phone card with the sheet strip",
    (which) => {
      const html = renderSheetPage({ ...facts, which });
      const page = doc(which);
      expect(html).toContain('data-framing="SHEET"');
      expect(html).toContain('data-page="sheet"');
      const card = page.querySelector('main[data-detail="SHEET"]')!;
      expect(card).not.toBeNull();
      expect(card.firstElementChild!.textContent).toBe(SET[which].label);
      expect(page.querySelector("[data-camera]")!.className).toContain(
        "relative overflow-x-clip",
      );
      expect(top(page).getAttribute("data-enter")).toBe("sheet");
      expect(under(page).getAttribute("data-enter")).toBe("under");
      expect(html).not.toContain("/notes/");
      expect(html).not.toContain("NOTE 4");
      expect(html).not.toContain("NOTE 5");
    },
  );

  it.each(["privacy", "terms"] as const)(
    "%s: numbers its clauses in a margin column, every section of today's text kept",
    (which) => {
      const sheet = top(doc(which));
      for (let n = 1; n <= SET[which].clauses; n += 1) {
        const heading = sheet.querySelector(`#clause-${n}`)!;
        expect(heading, `clause ${n}`).not.toBeNull();
        expect(heading.tagName).toBe("H2");
        expect(heading.querySelector("[data-margin]")!.textContent).toBe(
          String(n),
        );
      }
      expect(
        sheet.querySelector(`#clause-${SET[which].clauses + 1}`),
      ).toBeNull();
      const subs = [...sheet.querySelectorAll("[data-clause]")].map((each) =>
        each.getAttribute("data-clause")!,
      );
      expect(subs.length).toBeGreaterThan(SET[which].clauses);
      for (const sub of subs) expect(sub).toMatch(/^\d+\.\d+$/u);
      expect(new Set(subs).size).toBe(subs.length);
      expect(sheet.querySelector("h1")!.textContent).toBe(
        which === "privacy" ? "Privacy" : "Terms of use",
      );
    },
  );

  it("links the drawing and the other sheet, and only by their own addresses", () => {
    for (const which of ["privacy", "terms"] as const) {
      const sheet = top(doc(which));
      const hrefs = [...sheet.querySelectorAll("nav a")].map((link) =>
        link.getAttribute("href"),
      );
      expect(hrefs).toEqual(["/", `/${SET[which].other}`]);
    }
  });

  it("lists in its parts list every thing the privacy text says is kept, and nothing else", () => {
    const sheet = top(doc("privacy"));
    const list = sheet.querySelector('table[data-part="parts-list"]')!;
    expect(
      [...list.querySelectorAll("thead th")].map((each) => each.textContent),
    ).toEqual(["ITEM", "WHAT", "WHY", "KEPT UNTIL"]);
    const rows = [...list.querySelectorAll("tbody tr")];
    expect(rows.map((row) => row.getAttribute("data-kept"))).toEqual([
      "email",
      "username",
      "dates",
      "password",
      "passkeys",
      "providers",
      "sessions",
      "records",
      "device",
      "grants",
      "cookies",
    ]);
    rows.forEach((row, at) => {
      const cells = row.querySelectorAll("td");
      expect(cells).toHaveLength(4);
      expect(cells[0]!.textContent).toBe(String(at + 1));
      for (const each of cells) expect(each.textContent!.trim()).not.toBe("");
    });
    const text = list.textContent!;
    for (const claim of [
      "Your email address and whether it is verified.",
      "Your username, and your role: visitor or owner.",
      "When the key was made and when you last signed in.",
      "Pawl never receives it and cannot read it back.",
      "the kind of authenticator it reported",
      "Your name is read and not kept.",
    ]) {
      expect(text).toContain(claim);
    }
  });

  it("binds every retention dimension to its subject and period in the clause that states them", () => {
    const sheet = top(doc("privacy"));
    const clause = (at: string): string =>
      sheet
        .querySelector(`[data-clause="${at}"]`)!
        .textContent!.replace(/\s+/gu, " ")
        .toLowerCase();
    const figure = sheet.querySelector('[data-part="retention"]')!;
    const dims = [...figure.querySelectorAll<HTMLElement>("[data-period]")];
    expect(dims).toHaveLength(13);
    for (const dim of dims) {
      const period = dim.getAttribute("data-period")!;
      const then = dim.getAttribute("data-then");
      const said = dim.getAttribute("data-said")!.toLowerCase();
      const source = dim.getAttribute("data-source")!;
      expect(said, dim.textContent!).toContain(period);
      if (then !== null) expect(said).toContain(then);
      expect(clause(source), `${period} in ${source}`).toContain(said);
      expect(dim.querySelector("[data-label]")!.textContent).toBe(
        then === null
          ? period.toUpperCase()
          : `${period}, ${then}`.toUpperCase(),
      );
      expect(dim.querySelector("[data-line]")).not.toBeNull();
      expect(dim.querySelectorAll("[data-arrow]").length).toBeGreaterThan(0);
    }
    const sources = dims.map(
      (dim) =>
        `${dim.getAttribute("data-source")} ${dim.getAttribute("data-period")}`,
    );
    for (const pair of [
      "3.1 7 days",
      "3.2 90 days",
      "4.1 10 minutes",
      "4.2 30 minutes",
      "4.4 within an hour",
      "5.1 60 seconds",
      "8.1 until you delete it",
    ]) {
      expect(sources).toContain(pair);
    }
  });

  it("shows beside each retention dimension the name its own phrase gives it, and no other", () => {
    const figure = top(doc("privacy")).querySelector(
      '[data-part="retention"]',
    )!;
    const phraseOf: Record<string, RegExp> = {
      "Sign-in code handed to an app": /sign-in code handed to an app lasts/u,
      "Email code": /email codes are stored as hashes/u,
      "An app's tokens": /^its tokens 10 minutes$/u,
      "Password-reset link": /password-reset links for 15 minutes/u,
      "Three wrong code tries": /three wrong tries in 15 minutes/u,
      "Email-verification link": /email-verification links are good/u,
      "Rate-limit counters": /rate-limit counters are keyed/u,
      "Session, without use": /session ends after 7 days without use/u,
      "Session, at most": /^never lasts past 30 days$/u,
      "Session record, after sign-out or the limit":
        /record is cleared 30 days after it is signed out or reaches its 30-day limit/u,
      "An outside app's refresh token": /outside app's refresh token 30 days/u,
      "Security records": /dropped after 90 days/u,
      "Your key and what hangs off it":
        /your key and what hangs off it stay until/u,
    };
    const dims = [...figure.querySelectorAll<HTMLElement>("[data-period]")];
    const said = (dim: Element): string =>
      dim.getAttribute("data-said")!.toLowerCase();
    expect(
      dims.map((dim) => dim.firstElementChild!.textContent).sort(),
    ).toEqual(Object.keys(phraseOf).sort());
    for (const dim of dims) {
      const name = dim.firstElementChild!.textContent!;
      for (const other of dims) {
        expect(
          phraseOf[name]!.test(said(other)),
          `${name} against ${other.firstElementChild!.textContent}`,
        ).toBe(other === dim);
      }
    }
  });

  it("keeps the lazy conditions, and promises no erasure the code does not make", () => {
    const sheet = top(doc("privacy"));
    const until = (id: string): string =>
      sheet.querySelector(`tr[data-kept="${id}"] td[data-label="KEPT UNTIL"]`)!
        .textContent!;
    expect(until("sessions")).toContain(
      "30 days after sign-out or the 30-day limit, the next time you sign in",
    );
    expect(until("records")).toContain(
      "90 days, whenever anyone's next sign-in or error is recorded",
    );
    expect(until("grants")).toBe("You delete your key (8.1, 9.4).");
    expect(until("grants")).not.toMatch(/disconnect/iu);
    const dim = (name: string): Element =>
      [...sheet.querySelectorAll('[data-part="retention"] [data-period]')].find(
        (each) => each.textContent!.startsWith(name),
      )!;
    expect(
      dim("Session record").querySelector("[data-label]")!.textContent,
    ).toBe("30 DAYS, THE NEXT TIME YOU SIGN IN");
    expect(dim("Session record").querySelector("[data-open]")).not.toBeNull();
    expect(
      dim("Security records").querySelector("[data-label]")!.textContent,
    ).toBe("90 DAYS, WHENEVER ANYONE'S NEXT SIGN-IN OR ERROR IS RECORDED");
    expect(dim("Security records").querySelector("[data-open]")).not.toBeNull();
    expect(
      sheet.querySelector('tr[data-kept="device"] td[data-label="WHY"]')!
        .textContent,
    ).toContain(
      "Once your key has been used on one device, a sign-in from a new one gets you an email.",
    );
    expect(
      sheet.querySelector(
        'tr[data-kept="cookies"] td[data-label="KEPT UNTIL"]',
      )!.textContent,
    ).toBe("As listed in 6.");
    for (const id of ["email", "username"]) {
      const why = sheet.querySelector(
        `tr[data-kept="${id}"] td[data-label="WHY"]`,
      )!.textContent!;
      expect(why).toContain("An outside app gets");
      expect(why).not.toMatch(/(?<!outside )\bAn app gets/u);
    }
  });

  it("carries a tolerances box on the terms, what Pawl promises beside what it does not", () => {
    expect(
      top(doc("privacy")).querySelector('[data-part="tolerances"]'),
    ).toBeNull();
    const box = top(doc("terms")).querySelector('[data-part="tolerances"]')!;
    expect(box).not.toBeNull();
    const columns = [...box.querySelectorAll("[data-held]")];
    expect(columns.map((each) => each.getAttribute("data-held"))).toEqual([
      "promised",
      "not promised",
    ]);
    for (const column of columns) {
      expect(column.querySelectorAll("li").length).toBeGreaterThanOrEqual(3);
    }
    expect(box.textContent).toContain(
      "used against section 5, or when the law requires it",
    );
    const naming = [...box.querySelectorAll("li > span:nth-child(2)")]
      .map((each) => each.textContent!)
      .filter((line) => /\bapps?\b/iu.test(line));
    expect(naming).toContain(
      "An outside app receives only what the consent page showed.",
    );
    for (const line of naming) expect(line).not.toMatch(/^An app\b/u);
  });

  it("keeps today's claims word for word where they were sentences", () => {
    const privacy = top(doc("privacy")).textContent!.replace(/\s+/gu, " ");
    const terms = top(doc("terms")).textContent!.replace(/\s+/gu, " ");
    for (const line of [
      "In one breath: Pawl keeps what it needs to sign you in",
      "signs nobody in, not even the tab that asked for it",
      "drops the password and passkeys set up so far",
      "Its record is cleared 30 days after it is signed out or reaches its 30-day limit, the next time you sign in.",
      "They are dropped after 90 days, whenever anyone's next sign-in or error is recorded.",
      "The last four entries are values kept by your browser, not cookies.",
      "steps when you turn the wheel a full turn by hand",
      "pawl.passkey-offer",
      "Pawl at pawl.example.test is run by the operator of example.test",
    ]) {
      expect(privacy).toContain(line);
    }
    for (const line of [
      "Pawl is offered as it is.",
      "we do not promise any level of uptime",
      "try to get into keys that are not yours;",
    ]) {
      expect(terms).toContain(line);
    }
  });

  it("name no domain but the ones they are given", () => {
    for (const which of ["privacy", "terms"] as const) {
      const html = renderSheetPage({ ...facts, which });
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
    refused: "DETAIL A · ACCESS",
    released: "CLOSED · SIGNED OUT",
    "released, nowhere to go": "CLOSED · SIGNED OUT",
    bad: "DETAIL A · FAULT",
    lost: "SHEET 4 OF 3 · NOT ON THIS DRAWING",
    fault: "DETAIL A · FAULT",
    privacy: "PWL-001 · SHEET 2 OF 3 · PRIVACY",
    terms: "PWL-001 · SHEET 3 OF 3 · TERMS OF USE",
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
    expect(PAGE_CSS).toContain("--card-y:calc(var(--win-h) * 1px)");
    expect(PAGE_CSS).toContain("html[data-framing=WHOLE] [data-detail=A]");
    expect(PAGE_CSS).toContain("[data-detail=C]");
    expect(PAGE_CSS).toContain("[data-detail=OFF]");
    expect(PAGE_CSS).toContain("[data-detail=N]");
    expect(PAGE_CSS).toContain("[data-detail=SHEET]");
    expect(PAGE_CSS).toContain("[data-sheet]");
    expect(PAGE_CSS).toContain("not all and (min-width:700px)");
  });

  it("never lets the page be wider than the phone: the world is the window's width, the card runs from side to side", () => {
    const world = parsed(PAGES.consent!.html).querySelector("[data-world]")!;
    expect(world.className).toContain("phone:w-full");
    expect(world.className).toContain("phone:h-dvh");
    const card = parsed(PAGES.consent!.html).querySelector("[data-detail]")!;
    expect(card.className).toContain(
      "phone:right-0 phone:bottom-0 phone:left-(--card-x)",
    );
    expect(card.className).toContain("phone:overflow-x-clip");
  });

  it("keeps a sheet page out of the document's own scroll on a phone: the drawing is clipped, not left to overflow the page", () => {
    const notes = parsed(PAGES.privacy!.html);
    const camera = notes.querySelector("[data-camera]")!.className;
    expect(camera).toContain("relative");
    expect(camera).toContain("phone:fixed");
    expect(camera).toContain("phone:inset-0");
    expect(camera).toContain("phone:overflow-clip");
    expect(notes.querySelector("[data-world]")!.className).toContain(
      "phone:h-dvh",
    );
    expect(notes.querySelector("main[data-detail='SHEET']")).not.toBeNull();
    expect(
      notes.querySelector("[data-sheet] [data-enter='marker']"),
    ).not.toBeNull();
  });
});

describe("the Worker's pages that fill the screen", () => {
  it.each(["consent", "ask", "refused", "released", "bad", "lost", "fault"])(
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
    ["refused", renderRefusedPage({ ...REFUSED, build: BUILD })],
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
      "sheet",
      renderSheetPage({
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
