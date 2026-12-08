import { expect, test } from "@playwright/test";

import {
  expectSignedIn,
  freshAccount,
  PROVIDER,
  reachCode,
  setCode,
  typeCode,
} from "./pass-account";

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

test("security.txt names the contact", async ({ request }) => {
  const response = await request.get(`${PROVIDER}/.well-known/security.txt`);
  expect(response.status()).toBe(200);
  const text = await response.text();
  expect(text).toMatch(/^Contact: mailto:privacy@/m);
  expect(text).toMatch(/^Expires: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/m);
  expect(text).toContain(`Canonical: ${PROVIDER}/.well-known/security.txt`);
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
  for (const path of [
    "/no/such/page",
    "/key",
    "/notes/privacy",
    "/notes/terms",
  ]) {
    const asked = { headers: { accept: "text/html" } };
    const first = await request.get(`${PROVIDER}${path}`, asked);
    const policy = first.headers()["content-security-policy"];
    const second = (await request.get(`${PROVIDER}${path}`, asked)).headers()[
      "content-security-policy"
    ];
    expect(first.status(), path).toBe(path.startsWith("/notes/") ? 200 : 404);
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

test("the notes read as a page down the notes column, scroll, and refuse nothing", async ({
  page,
}) => {
  const refused: string[] = [];
  page.on("console", (message) => {
    if (/Content Security Policy|Trusted ?Type/i.test(message.text())) {
      refused.push(message.text());
    }
  });
  await page.goto(`${PROVIDER}/notes/privacy`);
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
    page.getByRole("heading", { name: /^6. Cookies/ }),
  ).toBeVisible();
  await page.getByRole("link", { name: /Also: Terms of use/ }).click();
  await expect(page).toHaveURL(`${PROVIDER}/notes/terms`);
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
