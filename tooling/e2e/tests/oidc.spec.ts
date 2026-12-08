import {
  expect,
  test,
  type BrowserContext,
  type Page,
  type Request,
} from "@playwright/test";

import {
  confirmByCode,
  expectSignedIn,
  freshAccount,
  openSection,
  PROVIDER,
  RELYING_PARTY,
  signIn,
  view,
  type PassAccount,
} from "./pass-account";

interface Arrival {
  sid: string;
  sub: string;
  idToken: string;
}

interface LogoutRecord {
  valid: boolean;
  reason: string | null;
  typ: string;
  iss: string;
  aud: string;
  sub: string;
  sid: string;
  jti: string;
  nonce?: string;
  events: Record<string, unknown>;
}

const BACKCHANNEL_EVENT = "http://schemas.openid.net/event/backchannel-logout";

async function arriveAtRelyingParty(
  page: Page,
  account: PassAccount,
): Promise<Arrival> {
  await page.goto(`${RELYING_PARTY}/login`);
  await expect(
    page.getByRole("heading", { name: `signed in as ${account.user}` }),
  ).toBeVisible({ timeout: 20_000 });
  return {
    sid: (await page.locator("[data-sid]").textContent()) ?? "",
    sub: (await page.locator("[data-sub]").textContent()) ?? "",
    idToken: (await page.locator("[data-id-token]").textContent()) ?? "",
  };
}

function chainOf(request: Request): string[] {
  const chain: string[] = [];
  for (
    let step: Request | null = request;
    step !== null;
    step = step.redirectedFrom()
  ) {
    chain.unshift(step.url());
  }
  return chain;
}

test.describe("a relying party registered as first party", () => {
  let account: PassAccount;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(180_000);
    const page = await browser.newPage();
    account = await freshAccount(page, "proberp");
    await page.close();
  });

  test("signs a person in through Pawl and gets ID and access tokens it can verify", async ({
    page,
  }) => {
    await signIn(page, account);
    const arrival = await arriveAtRelyingParty(page, account);
    await expect(page.locator("[data-aud]")).toHaveText("fixture-app");
    await expect(page.locator("[data-iss]")).toHaveText(PROVIDER);
    await expect(page.locator("[data-role]")).toHaveText("USER");
    await expect(page.locator("[data-access-typ]")).toHaveText("at+jwt");
    await expect(page.locator("[data-refresh]")).toHaveText("no");
    expect(arrival.sid.length).toBeGreaterThan(20);
    expect(arrival.sub.length).toBeGreaterThan(0);
  });

  test("sends a signed-out person to Pawl's sign-in, carrying the request in returnTo", async ({
    page,
  }) => {
    await page.goto(`${RELYING_PARTY}/login`);
    await expect(page).toHaveURL(/^http:\/\/localhost:8787\/\?returnTo=/u);
    await expect(view(page, "methods")).toBeVisible();
  });

  test("is told a guest asked silently is a guest, with the issuer named", async ({
    page,
  }) => {
    await page.goto(`${RELYING_PARTY}/login?prompt=none`);
    await expect(page.locator("[data-error]")).toHaveText("login_required");
    await expect(page.locator("[data-iss]")).toHaveText(PROVIDER);
  });

  test("takes a person already signed in back through one redirect and no page", async ({
    page,
  }) => {
    await signIn(page, account);
    const answers: { url: string; status: number }[] = [];
    page.on("response", (response) => {
      if (response.request().resourceType() === "document") {
        answers.push({ url: response.url(), status: response.status() });
      }
    });
    const arrived = await page.goto(`${RELYING_PARTY}/login?prompt=none`);
    await expect(
      page.getByRole("heading", { name: `signed in as ${account.user}` }),
    ).toBeVisible({ timeout: 20_000 });

    const chain = chainOf(arrived!.request());
    expect(chain).toHaveLength(3);
    expect(chain[0]).toBe(`${RELYING_PARTY}/login?prompt=none`);
    expect(chain[1]).toMatch(/^http:\/\/localhost:8787\/oauth\/authorize\?/u);
    expect(chain[2]).toMatch(
      /^http:\/\/localhost:8790\/callback\?code=[^&]+&state=[^&]+&iss=/u,
    );
    const fromPawl = answers.filter((answer) =>
      answer.url.startsWith(PROVIDER),
    );
    expect(fromPawl).toEqual([{ url: chain[1], status: 302 }]);

    const silent = await page.request.get(chain[1]!, { maxRedirects: 0 });
    expect(silent.status()).toBe(302);
    expect(silent.headers()["content-type"] ?? "").not.toContain("text/html");
    expect(await silent.text()).toBe("");
    expect(silent.headers().location).toMatch(
      /^http:\/\/localhost:8790\/callback\?code=[^&]+&state=[^&]+&iss=/u,
    );
  });

  test("ends the Pawl session when a person signs out of it", async ({
    page,
  }) => {
    await signIn(page, account);
    await page.goto(`${RELYING_PARTY}/signout`);
    await page.getByRole("button", { name: "sign out" }).click();
    await expect(
      page.getByRole("heading", { name: "Sign out of Pawl?" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(page).toHaveURL(`${RELYING_PARTY}/`);
    await page.goto(`${RELYING_PARTY}/login?prompt=none`);
    await expect(page.locator("[data-error]")).toHaveText("login_required");
  });

  test("stays signed in on Stay signed in, and plays the release before going back on Sign out, with no script too", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, account);
    await page.goto(`${RELYING_PARTY}/signout`);
    await page.getByRole("button", { name: "sign out" }).click();
    await page.getByRole("link", { name: "Stay signed in" }).click();
    await expect(page).toHaveURL(`${RELYING_PARTY}/`);
    await page.goto(`${RELYING_PARTY}/login?prompt=none`);
    await expect(
      page.getByRole("heading", { name: `signed in as ${account.user}` }),
    ).toBeVisible({ timeout: 20_000 });

    const plain = await browser.newContext({
      storageState: await page.context().storageState(),
      javaScriptEnabled: false,
    });
    const bare = await plain.newPage();
    await bare.goto(`${RELYING_PARTY}/signout`);
    await bare.getByRole("button", { name: "sign out" }).click();
    await bare.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(
      bare.getByRole("heading", { name: "Signed out." }),
    ).toBeVisible();
    await expect(bare.locator('html[data-page="released"]')).toHaveCount(1);
    await expect(bare).toHaveURL(`${RELYING_PARTY}/`, { timeout: 10_000 });
    await plain.close();
  });

  test("signs a person out with an ID token hint, with no page, only to an address it registered", async ({
    page,
  }) => {
    await signIn(page, account);
    const first = await arriveAtRelyingParty(page, account);
    const hinted = (address: string) =>
      `${PROVIDER}/oauth/logout?id_token_hint=${first.idToken}&post_logout_redirect_uri=${encodeURIComponent(address)}&state=bye`;

    const left = await page.goto(hinted(`${RELYING_PARTY}/`));
    await expect(page).toHaveURL(`${RELYING_PARTY}/?state=bye`);
    expect(chainOf(left!.request())).toEqual([
      hinted(`${RELYING_PARTY}/`),
      `${RELYING_PARTY}/?state=bye`,
    ]);
    await page.goto(`${RELYING_PARTY}/login?prompt=none`);
    await expect(page.locator("[data-error]")).toHaveText("login_required");

    await signIn(page, account);
    const second = await arriveAtRelyingParty(page, account);
    await page.goto(
      `${PROVIDER}/oauth/logout?id_token_hint=${second.idToken}&post_logout_redirect_uri=${encodeURIComponent(`${RELYING_PARTY}/elsewhere`)}`,
    );
    await expect(page).toHaveURL(/^http:\/\/localhost:8787\/oauth\/logout\?/u);
    await expect(
      page.getByRole("heading", { name: "Signed out." }),
    ).toBeVisible();
    await page.goto(`${RELYING_PARTY}/login?prompt=none`);
    await expect(page.locator("[data-error]")).toHaveText("login_required");
  });

  test("never redirects a sign-out to an address it did not register", async ({
    request,
  }) => {
    const form = {
      client_id: "fixture-app",
      post_logout_redirect_uri: "http://localhost:8790/elsewhere",
    };
    const refused = await request.post(`${PROVIDER}/oauth/logout`, {
      form,
      headers: { origin: PROVIDER },
      maxRedirects: 0,
    });
    expect(refused.status()).toBe(200);
    const released = await refused.text();
    expect(released).toContain("Sign in again");
    expect(released).not.toContain("http-equiv");
    expect(released).not.toContain("elsewhere");

    const crossSite = await request.post(`${PROVIDER}/oauth/logout`, {
      form,
      headers: { origin: RELYING_PARTY },
      maxRedirects: 0,
    });
    expect(crossSite.status()).toBe(303);
    const sentOn = new URL(crossSite.headers().location ?? "");
    expect(sentOn.origin + sentOn.pathname).toBe(`${PROVIDER}/oauth/logout`);
  });

  test("receives a back-channel logout token whose sid is its ID token's, when a person signs out at Pawl", async ({
    page,
  }) => {
    await signIn(page, account);
    const arrival = await arriveAtRelyingParty(page, account);

    await page.goto(`${PROVIDER}/`);
    await openSection(page, "Profile");
    await view(page, "profile")
      .getByRole("button", { name: "Sign out", exact: true })
      .click();
    await expect(
      view(page, "released").getByRole("heading", { name: "Signed out." }),
    ).toBeVisible({ timeout: 20_000 });

    let delivered: LogoutRecord | undefined;
    await expect
      .poll(
        async () => {
          const records = (await (
            await page.request.get(`${RELYING_PARTY}/fixture/logout-tokens`)
          ).json()) as LogoutRecord[];
          delivered = records.find((record) => record.sid === arrival.sid);
          return delivered !== undefined;
        },
        { timeout: 20_000, intervals: [500] },
      )
      .toBe(true);
    expect(delivered?.reason).toBeNull();
    expect(delivered?.valid).toBe(true);
    expect(delivered?.typ).toBe("logout+jwt");
    expect(delivered?.iss).toBe(PROVIDER);
    expect(delivered?.aud).toBe("fixture-app");
    expect(delivered?.sub).toBe(arrival.sub);
    expect(delivered?.nonce).toBeUndefined();
    expect(Object.keys(delivered?.events ?? {})).toEqual([BACKCHANNEL_EVENT]);
    expect(delivered?.jti.length).toBeGreaterThan(8);

    await page.goto(`${RELYING_PARTY}/login?prompt=none`);
    await expect(page.locator("[data-error]")).toHaveText("login_required");
  });
});

test.describe("relying parties an outsider asks to be allowed", () => {
  let account: PassAccount;

  test.beforeAll(async ({ browser }) => {
    test.setTimeout(180_000);
    const page = await browser.newPage();
    account = await freshAccount(page, "probeoutside");
    await page.close();
  });

  test("an outside app is asked once: Deny sends it away, Allow signs in, a grant re-enters silently, Disconnect asks again", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, account);

    await page.goto(`${RELYING_PARTY}/outside/login`);
    await expect(
      page.getByRole("heading", { name: "Outside app wants to know you." }),
    ).toBeVisible();
    await expect(page).toHaveURL(
      /^http:\/\/localhost:8787\/oauth\/authorize\?/u,
    );
    await page.getByRole("button", { name: "Deny" }).click();
    await expect(page.locator("[data-error]")).toHaveText("access_denied");
    await expect(page.locator("[data-iss]")).toHaveText(PROVIDER);

    await page.goto(`${RELYING_PARTY}/outside/login`);
    await page.getByRole("button", { name: "Allow" }).click();
    await expect(
      page.getByRole("heading", { name: `signed in as ${account.user}` }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("[data-aud]")).toHaveText("fixture-outside");
    await expect(
      page.locator("[data-role]"),
      "an outside app's access token says nothing about the person's role",
    ).toHaveText("undefined");
    await expect(page.locator("[data-refresh]")).toHaveText("yes");
    await expect(page.locator("[data-sub]")).toHaveText(/^[A-Za-z0-9_-]{43}$/u);

    await page.goto(`${RELYING_PARTY}/outside/login?prompt=none`);
    await expect(
      page.getByRole("heading", { name: `signed in as ${account.user}` }),
    ).toBeVisible({ timeout: 20_000 });

    await page.goto(`${PROVIDER}/`);
    await openSection(page, "Apps");
    const disconnect = page.getByRole("button", {
      name: "Disconnect Outside app",
    });
    await expect(disconnect).toBeVisible({ timeout: 20_000 });
    await disconnect.click();
    await expect(disconnect).toBeHidden();

    await page.goto(`${RELYING_PARTY}/outside/login?prompt=none`);
    await expect(page.locator("[data-error]")).toHaveText("consent_required");
  });

  test("the consent page stamps its answer before it posts and refuses nothing, and posts at once with no script", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, account);
    const refused: string[] = [];
    page.on("console", (message) => {
      if (/Content Security Policy|Trusted ?Type/i.test(message.text())) {
        refused.push(message.text());
      }
    });
    await page.goto(`${RELYING_PARTY}/outside/login`);
    await expect(page.locator("html")).toHaveAttribute("data-framing", "C");
    await page.getByRole("button", { name: "Deny" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-decision", "deny");
    await expect(page.locator("[data-error]")).toHaveText("access_denied");
    expect(refused).toEqual([]);

    const plain = await browser.newContext({
      storageState: await page.context().storageState(),
      javaScriptEnabled: false,
    });
    const bare = await plain.newPage();
    await bare.goto(`${RELYING_PARTY}/outside/login`);
    await bare.getByRole("button", { name: "Deny" }).click();
    await expect(bare.locator("[data-error]")).toHaveText("access_denied");
    await plain.close();
  });

  test("an app behind its own login, as Cloudflare Access is, signs a person in with a client secret", async ({
    page,
  }) => {
    await signIn(page, account);
    await page.goto(`${RELYING_PARTY}/secret/login`);
    await page.getByRole("button", { name: "Allow" }).click();
    await expect(
      page.getByRole("heading", { name: `signed in as ${account.user}` }),
    ).toBeVisible({ timeout: 20_000 });
    await expect(page.locator("[data-aud]")).toHaveText("fixture-secret");
    await expect(page.locator("[data-email]")).toHaveText(account.email);
  });
});

async function passkeyAdded(
  page: Page,
  context: BrowserContext,
  account: PassAccount,
) {
  const cdp = await context.newCDPSession(page);
  await cdp.send("WebAuthn.enable");
  const { authenticatorId } = await cdp.send(
    "WebAuthn.addVirtualAuthenticator",
    {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
      },
    },
  );
  await signIn(page, account);
  await openSection(page, "Security");
  await confirmByCode(page, account, () =>
    view(page, "security")
      .getByRole("button", { name: "Add a passkey" })
      .click(),
  );
  await expect(view(page, "security").getByText("Passkey added.")).toBeVisible({
    timeout: 20_000,
  });
  const added = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
  expect(added.credentials).toHaveLength(1);
  expect(added.credentials[0]?.isResidentCredential).toBe(true);
  return {
    signCount: async () =>
      (await cdp.send("WebAuthn.getCredentials", { authenticatorId }))
        .credentials[0]?.signCount ?? 0,
  };
}

async function signOutOfKey(page: Page): Promise<void> {
  await openSection(page, "Profile");
  await view(page, "profile")
    .getByRole("button", { name: "Sign out", exact: true })
    .click();
  await expect(view(page, "released")).toBeVisible({ timeout: 20_000 });
  await view(page, "released")
    .getByRole("button", { name: "Sign in again" })
    .click();
}

async function expectSessionOf(
  page: Page,
  context: BrowserContext,
  account: PassAccount,
): Promise<void> {
  expect(
    (await context.cookies(PROVIDER)).map((cookie) => cookie.name),
  ).toContain("__Host-session");
  const session = await page.request.get(`${PROVIDER}/api/session`);
  expect(await session.json()).toMatchObject({
    authenticated: true,
    user: { username: account.user, email: account.email },
  });
}

test("a passkey added at Pawl signs a person in on the way back to a relying party, by the button", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const account = await freshAccount(page, "probekey");
  await page.addInitScript(() => {
    PublicKeyCredential.isConditionalMediationAvailable = async () => false;
  });
  const key = await passkeyAdded(page, context, account);
  await signOutOfKey(page);
  await expect(view(page, "methods")).toBeVisible({ timeout: 20_000 });

  await page.goto(`${RELYING_PARTY}/login`);
  await expect(page).toHaveURL(/^http:\/\/localhost:8787\/\?returnTo=/u);
  await view(page, "methods").locator("[data-method='passkey']").click();
  await expect(
    page.getByRole("heading", { name: `signed in as ${account.user}` }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("[data-aud]")).toHaveText("fixture-app");
  expect(await key.signCount()).toBeGreaterThan(0);
  await expectSessionOf(page, context, account);
});

test("with autofill on, the passkey signs a person in with no press, and on the way back to a relying party", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  const account = await freshAccount(page, "probeauto");
  const key = await passkeyAdded(page, context, account);
  await signOutOfKey(page);
  await expect.poll(key.signCount, { timeout: 20_000 }).toBeGreaterThan(0);
  await expectSignedIn(page, account.user);

  const before = await key.signCount();
  await page.evaluate(() =>
    fetch("/api/logout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      credentials: "include",
    }),
  );
  expect(
    (await (await page.request.get(`${PROVIDER}/api/session`)).json()) as {
      authenticated: boolean;
    },
  ).toEqual({ authenticated: false });

  await page.goto(`${RELYING_PARTY}/login`);
  await expect(
    page.getByRole("heading", { name: `signed in as ${account.user}` }),
  ).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("[data-aud]")).toHaveText("fixture-app");
  expect(await key.signCount()).toBeGreaterThan(before);
  await expectSessionOf(page, context, account);
});
