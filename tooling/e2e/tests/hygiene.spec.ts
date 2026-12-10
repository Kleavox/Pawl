import { createHash } from "node:crypto";

import { expect, test } from "@playwright/test";

import {
  expectSignedIn,
  freshAccount,
  PROVIDER,
  reachCode,
  RELYING_PARTY,
  setCode,
  typeCode,
} from "./pass-account";
import { passwordHere, person, seed } from "./support/accounts";
import { signedInAs } from "./support/client";
import { still } from "./support/motion";
import {
  BAD,
  breakClient,
  consentAddress,
  FAULT,
  mendClient,
  OUTSIDE_LOGIN,
  stateOf,
  type Storage,
} from "./support/pages";

const OPEN_DOCUMENTS = [
  "/.well-known/openid-configuration",
  "/oauth/jwks.json",
  "/.well-known/webfinger?resource=acct:someone@localhost",
];

const OWN_ANSWERS = [
  "/",
  "/no/such/page",
  "/health",
  "/.well-known/security.txt",
];

test("every answer carries Pawl's safe headers and stays compressible", async ({
  request,
}) => {
  for (const path of [...OWN_ANSWERS, ...OPEN_DOCUMENTS]) {
    const response = await request.get(`${PROVIDER}${path}`, {
      headers: { accept: "text/html" },
      maxRedirects: 0,
    });
    const headers = response.headers();
    expect(headers["strict-transport-security"], path).toBe("max-age=31536000");
    expect(headers["x-content-type-options"], path).toBe("nosniff");
    expect(headers["referrer-policy"], path).toBe("same-origin");
    expect(headers["x-frame-options"], path).toBe("DENY");
    expect(headers["permissions-policy"], path).toBe(
      "camera=(), microphone=(), geolocation=()",
    );
    expect(headers["cross-origin-opener-policy"], path).toBe("same-origin");
    expect(headers["cross-origin-resource-policy"], path).toBe(
      OPEN_DOCUMENTS.includes(path) ? "cross-origin" : "same-origin",
    );
    expect(headers["cache-control"] ?? "", path).not.toContain("no-transform");
    expect(headers["x-clacks-overhead"], path).toBe("GNU Terry Pratchett");
  }
});

test("discovery, the keys and WebFinger are readable from any origin; the token endpoint is not", async ({
  request,
}) => {
  for (const path of OPEN_DOCUMENTS) {
    const response = await request.get(`${PROVIDER}${path}`);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["access-control-allow-origin"], path).toBe("*");
  }
  const token = await request.post(`${PROVIDER}/oauth/token`, {
    form: { grant_type: "authorization_code" },
  });
  expect(token.headers()["access-control-allow-origin"]).toBeUndefined();
  expect(token.headers()["cross-origin-resource-policy"]).toBe("same-origin");
});

test("another site can draw the favicon and the three PNG icons, and no other static file opens up", async ({
  page,
  request,
}) => {
  const icons = [
    ["/favicon.svg", "image/svg+xml", 32],
    ["/icon-120.png", "image/png", 120],
    ["/icon-192.png", "image/png", 192],
    ["/icon-512.png", "image/png", 512],
  ] as const;
  for (const [path, type] of icons) {
    const response = await request.get(`${PROVIDER}${path}`);
    expect(response.status(), path).toBe(200);
    const headers = response.headers();
    expect(headers["content-type"], path).toContain(type);
    expect(headers["cross-origin-resource-policy"], path).toBe("cross-origin");
    expect(headers["cache-control"], path).toBe("public, max-age=604800");
  }
  const font = await request.get(`${PROVIDER}/fonts/ibm-plex-mono-400.woff2`);
  expect(font.status()).toBe(200);
  expect(font.headers()["cross-origin-resource-policy"]).toBe("same-origin");
  await page.goto(`${RELYING_PARTY}/health`);
  const widths = await page.evaluate(
    (urls) =>
      Promise.all(
        urls.map(async (url) => {
          const image = new Image();
          image.src = url;
          try {
            await image.decode();
            return image.naturalWidth;
          } catch {
            return 0;
          }
        }),
      ),
    icons.map(([path]) => `${PROVIDER}${path}`),
  );
  expect(widths).toEqual(icons.map(([, , width]) => width));
});

test("security.txt names the contact", async ({ request }) => {
  const response = await request.get(`${PROVIDER}/.well-known/security.txt`);
  expect(response.status()).toBe(200);
  const text = await response.text();
  expect(text).toMatch(/^Contact: mailto:privacy@/m);
  expect(text).toMatch(/^Expires: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/m);
  expect(text).not.toMatch(/^Policy:/m);
  expect(text).toContain(`Canonical: ${PROVIDER}/.well-known/security.txt`);
});

test("the old notes addresses answer 301 to their sheets, from the Worker and without the query", async ({
  request,
}) => {
  for (const which of ["privacy", "terms"]) {
    for (const method of ["get", "head"] as const) {
      const response = await request[method](`${PROVIDER}/notes/${which}?x=1`, {
        headers: { accept: "text/html" },
        maxRedirects: 0,
      });
      expect(response.status(), `${method} ${which}`).toBe(301);
      expect(response.headers().location, `${method} ${which}`).toBe(
        `/${which}`,
      );
      expect(response.headers()["x-clacks-overhead"], which).toBe(
        "GNU Terry Pratchett",
      );
    }
  }
});

test("the app's pages forbid framing, demand Trusted Types and carry a fresh nonce every time", async ({
  request,
}) => {
  const nonceOf = (policy: string | undefined) =>
    /'nonce-([A-Za-z0-9+/]+=*)'/.exec(policy ?? "")?.[1];
  for (const path of ["/"]) {
    const asked = { headers: { accept: "text/html" } };
    const first = (await request.get(`${PROVIDER}${path}`, asked)).headers()[
      "content-security-policy"
    ];
    const second = (await request.get(`${PROVIDER}${path}`, asked)).headers()[
      "content-security-policy"
    ];
    expect(nonceOf(first), path).toBeDefined();
    expect(nonceOf(first), path).not.toBe(nonceOf(second));
    expect(first, path).toMatch(/script-src [^;]*'self'/);
    expect(first, path).toContain("frame-ancestors 'none'");
    expect(first, path).toContain("require-trusted-types-for 'script'");
  }
});

test("the Worker's own pages carry a fresh nonce beside their hashed scripts, forbid framing and demand Trusted Types", async ({
  request,
}) => {
  const nonceOf = (policy: string | undefined) =>
    /'nonce-([A-Za-z0-9+/]+=*)'/.exec(policy ?? "")?.[1];
  for (const path of ["/no/such/page", "/key", "/privacy", "/terms"]) {
    const asked = { headers: { accept: "text/html" } };
    const first = await request.get(`${PROVIDER}${path}`, asked);
    const policy = first.headers()["content-security-policy"];
    const second = (await request.get(`${PROVIDER}${path}`, asked)).headers()[
      "content-security-policy"
    ];
    expect(first.status(), path).toBe(
      path === "/privacy" || path === "/terms" ? 200 : 404,
    );
    expect(nonceOf(policy), path).toBeDefined();
    expect(nonceOf(policy), path).not.toBe(nonceOf(second));
    expect(policy, path).toMatch(/script-src 'sha256-[^;]*'nonce-/);
    expect(policy, path).not.toMatch(/script-src [^;]*('self'|unsafe)/);
    expect(policy, path).toContain("frame-ancestors 'none'");
    expect(policy, path).toContain("require-trusted-types-for 'script'");
    expect(policy, path).toContain("font-src 'self'");
  }
});

test("an unknown path is the 404 sheet, escaped, and the way back is home", async ({
  page,
}) => {
  const refused: string[] = [];
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      (window as unknown as { refused: string[] }).refused ??= [];
      (window as unknown as { refused: string[] }).refused.push(
        `${event.violatedDirective}: ${event.blockedURI}`,
      );
    });
  });
  const answer = await page.goto(`${PROVIDER}/settings?x=<b>`);
  expect(answer?.status()).toBe(404);
  await expect(
    page.getByText("localhost:8787/settings — no such view"),
  ).toBeVisible();
  await expect(page.getByText("NOT ON THIS DRAWING.")).toBeVisible();
  refused.push(
    ...(await page.evaluate(
      () => (window as unknown as { refused?: string[] }).refused ?? [],
    )),
  );
  expect(refused).toEqual([]);
  await page.getByRole("link", { name: "Back on the drawing" }).click();
  await expect(page).toHaveURL(`${PROVIDER}/`);
});

test("the sheets lie on the table, read as a page, scroll, and refuse nothing", async ({
  page,
}) => {
  const refused: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Trusted ?Type/i.test(message.text())) {
      refused.push(message.text());
    }
  });
  await page.goto(`${PROVIDER}/privacy`);
  await expect(
    page.getByRole("heading", { name: "Privacy", level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByText("hash of a hash of your password").first(),
  ).toBeVisible();
  await page.mouse.wheel(0, 2500);
  await expect
    .poll(() => page.evaluate(() => window.scrollY))
    .toBeGreaterThan(1000);
  await expect(
    page.getByRole("heading", { name: /^6 cookies and browser storage$/i }),
  ).toBeVisible();
  await page
    .getByRole("link", { name: /^see sheet 3 · terms of use/i })
    .click();
  await expect(page).toHaveURL(`${PROVIDER}/terms`);
  await expect(
    page.getByRole("heading", { name: "Terms of use", level: 1 }),
  ).toBeVisible();
  expect(refused).toEqual([]);
});

test("a sign-in by code breaks no Content Security Policy and no Trusted Types rule", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const account = await freshAccount(page, "probehygiene");
  const refused: string[] = [];
  await page.exposeFunction("refusedBy", (what: string) => {
    refused.push(what);
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (event) => {
      void (
        window as unknown as { refusedBy: (what: string) => void }
      ).refusedBy(`${event.violatedDirective}: ${event.blockedURI}`);
    });
  });
  page.on("console", (message) => {
    if (/Content Security Policy|Trusted ?Type/i.test(message.text())) {
      refused.push(message.text());
    }
  });
  page.on("pageerror", (error) => refused.push(error.message));

  await page.goto(`${PROVIDER}/`);
  await reachCode(page, account.email);
  setCode(account.email);
  await typeCode(page, "123456");
  await expectSignedIn(page, account.user);
  await page.waitForLoadState("networkidle");
  expect(refused).toEqual([]);

  await page.evaluate(() => {
    try {
      document.body.innerHTML = "x";
    } catch {}
  });
  await expect
    .poll(() =>
      refused.some((what) => what.startsWith("require-trusted-types-for")),
    )
    .toBe(true);
  expect(
    refused.filter(
      (what) =>
        !what.startsWith("require-trusted-types-for") &&
        !/TrustedHTML/u.test(what),
    ),
  ).toEqual([]);
});

test("a step that begins while the last one is still moving breaks nothing", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const account = await freshAccount(page, "probeslow");
  const broken: string[] = [];
  page.on("pageerror", (error) => broken.push(error.message));
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.1 });
  await page.goto(`${PROVIDER}/`);
  await reachCode(page, account.email);
  setCode(account.email);
  await typeCode(page, "123456");
  await expectSignedIn(page, account.user);
  await still(page);
  expect(broken).toEqual([]);
});

const everyone = {
  member: person("headers"),
  full: person("fullsign"),
};

let member: Storage;
let consent = "";

test.describe("every page, the app's and the Worker's", () => {
  test.beforeAll(async ({ browser }) => {
    test.setTimeout(240_000);
    await seed(Object.values(everyone));
    breakClient();
    member = await stateOf(browser, everyone.member);
    consent = await consentAddress(browser, member);
  });

  test.afterAll(() => {
    mendClient();
  });

  const APP = [
    "/",
    "/verify",
    "/reset",
    "/challenge",
    "/link-oauth",
    "/welcome",
    "/key/profile",
    "/key/devices",
    "/key/apps",
    "/key/security",
    "/key/registry",
  ];

  const SHEETS: {
    path: () => string;
    status: number;
    as: "guest" | "member";
  }[] = [
    { path: () => "/no/such/page", status: 404, as: "guest" },
    { path: () => "/privacy", status: 200, as: "guest" },
    { path: () => "/terms", status: 200, as: "guest" },
    { path: () => BAD, status: 400, as: "guest" },
    { path: () => FAULT, status: 500, as: "guest" },
    { path: () => "/oauth/logout", status: 200, as: "guest" },
    { path: () => consent, status: 200, as: "member" },
    {
      path: () => "/oauth/logout?client_id=fixture-app",
      status: 200,
      as: "member",
    },
  ];

  const tokensOf = (policy: string, name: string): string[] => {
    const found = policy
      .split(";")
      .map((part) => part.trim().split(/\s+/u))
      .find((parts) => parts[0] === name);
    return found === undefined ? [] : found.slice(1);
  };

  function expectHeaders(
    headers: Record<string, string>,
    where: string,
  ): string {
    expect(headers["strict-transport-security"], where).toBe(
      "max-age=31536000",
    );
    expect(headers["x-content-type-options"], where).toBe("nosniff");
    expect(headers["referrer-policy"], where).toBe("same-origin");
    expect(headers["x-frame-options"], where).toBe("DENY");
    expect(headers["permissions-policy"], where).toBe(
      "camera=(), microphone=(), geolocation=()",
    );
    expect(headers["cross-origin-opener-policy"], where).toBe("same-origin");
    expect(headers["cross-origin-resource-policy"], where).toBe("same-origin");
    expect(headers["x-clacks-overhead"], where).toBe("GNU Terry Pratchett");
    const policy = headers["content-security-policy"];
    expect(policy, `${where}: a policy`).toBeDefined();
    expect(tokensOf(policy!, "frame-ancestors"), where).toEqual(["'none'"]);
    expect(tokensOf(policy!, "require-trusted-types-for"), where).toEqual([
      "'script'",
    ]);
    return policy!;
  }

  function expectOnlyHashes(
    policy: string,
    body: string,
    where: string,
    own: boolean,
  ): void {
    const sources = tokensOf(policy, "script-src");
    const lawful = (token: string): boolean =>
      /^'sha256-[A-Za-z0-9+/]+=*'$/u.test(token) ||
      /^'nonce-[A-Za-z0-9+/]+=*'$/u.test(token) ||
      (own &&
        [
          "'self'",
          "'wasm-unsafe-eval'",
          "https://challenges.cloudflare.com",
        ].includes(token));
    expect(
      sources.filter((token) => !lawful(token)),
      `${where}: script-src names nothing but hashes (and the app's own bundle)`,
    ).toEqual([]);
    expect(sources, where).not.toContain("'unsafe-inline'");
    expect(sources, where).not.toContain("'unsafe-eval'");
    const inline = [
      ...body.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/gu),
    ].map((match) => match[1]!);
    for (const script of inline) {
      const hash = `'sha256-${createHash("sha256").update(script).digest("base64")}'`;
      expect(
        sources,
        `${where}: an inline script is allowed by its hash`,
      ).toContain(hash);
    }
    expect(body, `${where}: no inline event handler`).not.toMatch(
      /\son[a-z]+\s*=\s*["']/iu,
    );
    if (!own) {
      expect(
        [...body.matchAll(/<script[^>]*\ssrc=/gu)],
        `${where}: no external script`,
      ).toEqual([]);
    }
  }

  test("each carries the safe headers, forbids framing, demands Trusted Types and admits only hashed scripts", async ({
    browser,
  }) => {
    const guest = await browser.newContext();
    const signed = await browser.newContext({ storageState: member });
    const ask = { headers: { accept: "text/html" }, maxRedirects: 0 };
    for (const path of APP) {
      const response = await guest.request.get(`${PROVIDER}${path}`, ask);
      expect(response.status(), path).toBe(200);
      const policy = expectHeaders(response.headers(), path);
      expectOnlyHashes(policy, await response.text(), path, true);
    }
    for (const sheet of SHEETS) {
      const path = sheet.path();
      const asked = (sheet.as === "guest" ? guest : signed).request;
      const response = await asked.get(`${PROVIDER}${path}`, ask);
      expect(response.status(), path).toBe(sheet.status);
      const policy = expectHeaders(response.headers(), path);
      expectOnlyHashes(policy, await response.text(), path, false);
    }
    await guest.close();
    await signed.close();
  });

  test("a whole sign-in through the app and a consent page breaks no policy and no Trusted Types rule", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const refused: string[] = [];
    await page.exposeFunction("refusedBy", (what: string) => {
      refused.push(what);
    });
    await page.addInitScript(() => {
      document.addEventListener("securitypolicyviolation", (event) => {
        void (
          window as unknown as { refusedBy: (what: string) => void }
        ).refusedBy(
          `${location.origin} ${event.violatedDirective}: ${event.blockedURI}`,
        );
      });
    });
    page.on("console", (message) => {
      if (/Content Security Policy|Trusted ?Type/iu.test(message.text())) {
        refused.push(message.text());
      }
    });
    page.on("pageerror", (error) => refused.push(error.message));

    await page.goto(OUTSIDE_LOGIN);
    await passwordHere(page, everyone.full);
    await expect(
      page.getByRole("button", { name: "Allow", exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await page.waitForLoadState("networkidle");
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    await expect(signedInAs(page, everyone.full.user)).toBeVisible({
      timeout: 30_000,
    });
    expect(refused).toEqual([]);
  });
});
