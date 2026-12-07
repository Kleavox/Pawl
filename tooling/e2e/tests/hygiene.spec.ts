import { expect, test } from "@playwright/test";

import {
  freshAccount,
  goKey,
  PROVIDER,
  reachCode,
  setCode,
  typeCode,
  view,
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
  for (const path of ["/", "/no/such/page"]) {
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
  await goKey(page).click();
  await expect(
    view(page, "account").getByRole("heading", { name: account.user }),
  ).toBeVisible({ timeout: 20_000 });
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
