import { expect, test, type Page } from "@playwright/test";

import {
  confirmByCode,
  openSection,
  PROVIDER,
  RELYING_PARTY,
  signIn,
  view,
} from "./pass-account";
import { passwordHere, person, seed, type Person } from "./support/accounts";
import {
  arrival,
  arrivedAt,
  BACKCHANNEL_EVENT,
  chainOf,
  discovery,
  documentsFrom,
  guestError,
  logoutFor,
  noLogoutFor,
} from "./support/client";

const NAMES = [
  "hint",
  "hinted",
  "ask",
  "stay",
  "unlisted",
  "cross",
  "sent",
  "device",
  "everywhere",
  "gone",
  "swapA",
  "swapB",
] as const;

const who = Object.fromEntries(
  NAMES.map((name) => [name, person(name.toLowerCase())]),
) as Record<(typeof NAMES)[number], Person>;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

async function expectGuestAtClient(page: Page): Promise<void> {
  await page.goto(`${RELYING_PARTY}/login?prompt=none`);
  await expect(guestError(page)).toHaveText("login_required");
}

test.describe("RP-initiated logout", () => {
  test("with a valid hint is a 302 and no page, to the registered address only, and the client hears of it", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const first = await arrivedAt(page, who.hint);
    const end = (await discovery(request)).end_session_endpoint!;
    const hinted = (address: string, token = first.idToken) =>
      `${end}?id_token_hint=${token}&post_logout_redirect_uri=${encodeURIComponent(address)}&state=bye`;

    const rendered = documentsFrom(page, PROVIDER);
    const left = await page.goto(hinted(`${RELYING_PARTY}/`));
    await expect(page).toHaveURL(`${RELYING_PARTY}/?state=bye`);
    expect(chainOf(left!.request())).toEqual([
      hinted(`${RELYING_PARTY}/`),
      `${RELYING_PARTY}/?state=bye`,
    ]);
    expect(rendered, "Pawl rendered no document").toEqual([
      { url: hinted(`${RELYING_PARTY}/`), status: 302 },
    ]);
    await expectGuestAtClient(page);
    const told = await logoutFor(request, first.sid);
    expect(told.valid).toBe(true);

    const second = await arrivedAt(page, who.hint);
    await page.goto(hinted(`${RELYING_PARTY}/elsewhere`, second.idToken));
    await expect(page).toHaveURL(new RegExp(`^${end}\\?`, "u"));
    await expect(
      page.getByRole("heading", { name: "Signed out." }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Sign in again" }),
    ).toBeVisible();
    await expectGuestAtClient(page);
    await logoutFor(request, second.sid);
  });

  test("without a hint asks first (L1), then plays the release (L2), then goes back to the registered address", async ({
    page,
    request,
  }) => {
    test.setTimeout(120_000);
    const first = await arrivedAt(page, who.ask);
    await page.goto(`${RELYING_PARTY}/signout`);
    await page.getByRole("button", { name: "sign out" }).click();
    await expect(page).toHaveURL(
      new RegExp(`^${PROVIDER}/oauth/logout\\?client_id=fixture-app`, "u"),
    );
    await expect(
      page.getByRole("heading", { name: "Sign out of Pawl?" }),
    ).toBeVisible();
    const alive = await page.request.get(`${PROVIDER}/api/session`);
    expect(await alive.json()).toMatchObject({ authenticated: true });

    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Signed out." }),
    ).toBeVisible();
    await expect(page.locator('html[data-page="released"]')).toHaveCount(1);
    await expect(page).toHaveURL(`${RELYING_PARTY}/`, { timeout: 10_000 });
    await expectGuestAtClient(page);
    expect((await logoutFor(request, first.sid)).valid).toBe(true);
  });

  test("Stay signed in keeps the session, and with no script Sign out still releases and goes back", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    await arrivedAt(page, who.stay);
    await page.goto(`${RELYING_PARTY}/signout`);
    await page.getByRole("button", { name: "sign out" }).click();
    await page.getByRole("link", { name: "Stay signed in" }).click();
    await expect(page).toHaveURL(`${RELYING_PARTY}/`);
    await page.goto(`${RELYING_PARTY}/login?prompt=none`);
    await arrival(page, who.stay.user);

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

  test("never goes to an address the client did not register, with or without the person's say", async ({
    page,
    request,
  }) => {
    await signIn(page, who.unlisted);
    const unlisted = `${RELYING_PARTY}/elsewhere`;
    await page.goto(
      `${PROVIDER}/oauth/logout?client_id=fixture-app&post_logout_redirect_uri=${encodeURIComponent(unlisted)}`,
    );
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Signed out." }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Sign in again" }),
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`^${PROVIDER}/oauth/logout`, "u"));

    const form = {
      client_id: "fixture-app",
      post_logout_redirect_uri: unlisted,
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
  });

  test("a cross-site POST is sent on as a GET, and asks first", async ({
    page,
    request,
  }) => {
    const form = {
      client_id: "fixture-app",
      post_logout_redirect_uri: `${RELYING_PARTY}/`,
    };
    const crossSite = await request.post(`${PROVIDER}/oauth/logout`, {
      form,
      headers: { origin: RELYING_PARTY },
      maxRedirects: 0,
    });
    expect(crossSite.status()).toBe(303);
    const sentOn = new URL(crossSite.headers().location ?? "");
    expect(sentOn.origin + sentOn.pathname).toBe(`${PROVIDER}/oauth/logout`);
    expect(sentOn.searchParams.get("client_id")).toBe("fixture-app");

    await arrivedAt(page, who.cross);
    await page.goto(`${RELYING_PARTY}/signout-post`);
    await expect(page).toHaveURL(
      new RegExp(`^${PROVIDER}/oauth/logout\\?client_id=fixture-app`, "u"),
    );
    await expect(
      page.getByRole("heading", { name: "Sign out of Pawl?" }),
    ).toBeVisible();
    const alive = await page.request.get(`${PROVIDER}/api/session`);
    expect(await alive.json()).toMatchObject({ authenticated: true });
  });
});

test.describe("back-channel logout", () => {
  test("is sent on sign-out, signed by Pawl, with the sid the client was given", async ({
    page,
    request,
  }) => {
    const first = await arrivedAt(page, who.sent);
    await page.goto(`${PROVIDER}/`);
    await openSection(page, "Profile");
    await view(page, "profile")
      .getByRole("button", { name: "Sign out", exact: true })
      .click();
    await expect(
      view(page, "released").getByRole("heading", { name: "Signed out." }),
    ).toBeVisible({ timeout: 20_000 });

    const told = await logoutFor(request, first.sid);
    expect(told.reason).toBeNull();
    expect(told.valid).toBe(true);
    expect(told.header?.typ).toBe("logout+jwt");
    expect(told.header?.alg).toBe("RS256");
    expect(told.claims.iss).toBe(PROVIDER);
    expect(told.claims.aud).toBe("fixture-app");
    expect(told.claims.sub).toBe(first.sub);
    expect(told.claims.sid).toBe(first.sid);
    expect(told.claims.nonce).toBeUndefined();
    expect(Object.keys(told.claims.events ?? {})).toEqual([BACKCHANNEL_EVENT]);
    expect(told.claims.jti?.length).toBeGreaterThan(8);
    expect(first.accessSid, "the access token names the same session").toBe(
      first.sid,
    );
    await expectGuestAtClient(page);
  });

  test("is sent on a device sign-out, for that device's session only", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const mine = await arrivedAt(page, who.device);
    const elsewhere = await browser.newContext();
    const other = await elsewhere.newPage();
    const theirs = await arrivedAt(other, who.device);
    expect(theirs.sid).not.toBe(mine.sid);

    await page.goto(`${PROVIDER}/`);
    await openSection(page, "Devices");
    const rows = view(page, "devices").locator("[data-sign-out]");
    await expect(rows).toHaveCount(1);
    await rows.click();

    const told = await logoutFor(request, theirs.sid);
    expect(told.valid).toBe(true);
    expect(told.claims.sub).toBe(theirs.sub);
    await expectGuestAtClient(other);
    await elsewhere.close();
    await noLogoutFor(request, mine.sid);
    await page.goto(`${RELYING_PARTY}/login?prompt=none`);
    await arrival(page, who.device.user);
  });

  test("is sent on sign out everywhere else, for every other session and not this one", async ({
    page,
    browser,
    request,
  }) => {
    test.setTimeout(180_000);
    const mine = await arrivedAt(page, who.everywhere);
    const elsewhere = await browser.newContext();
    const other = await elsewhere.newPage();
    const theirs = await arrivedAt(other, who.everywhere);

    await page.goto(`${PROVIDER}/`);
    await openSection(page, "Devices");
    await confirmByCode(page, who.everywhere, () =>
      view(page, "devices")
        .getByRole("button", { name: "Sign out everywhere else" })
        .click(),
    );
    await expect(
      view(page, "devices").getByText("Signed out everywhere else."),
    ).toBeVisible({ timeout: 20_000 });

    expect((await logoutFor(request, theirs.sid)).valid).toBe(true);
    await expectGuestAtClient(other);
    await elsewhere.close();
    await noLogoutFor(request, mine.sid);
  });

  test("is sent on account deletion", async ({ page, request }) => {
    test.setTimeout(180_000);
    const first = await arrivedAt(page, who.gone);
    await page.goto(
      `${PROVIDER}/challenge?scope=fresh&returnTo=${encodeURIComponent(`${PROVIDER}/key/security`)}`,
    );
    await expect(view(page, "security")).toBeVisible({ timeout: 30_000 });
    await view(page, "security")
      .getByRole("button", { name: "Delete…" })
      .click();
    await view(page, "delete")
      .locator('input[name="confirm-delete-name"]')
      .fill(who.gone.user);
    await confirmByCode(page, who.gone, () =>
      view(page, "delete")
        .getByRole("button", { name: "Delete for good" })
        .click(),
    );

    const told = await logoutFor(request, first.sid);
    expect(told.valid).toBe(true);
    expect(told.claims.sub).toBe(first.sub);
    const gone = await page.request.get(`${PROVIDER}/api/session`);
    expect(await gone.json()).toEqual({ authenticated: false });
  });

  test("is sent when a different person signs in on a browser that holds a session", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    const mine = await arrivedAt(page, who.swapA);
    await page.goto(`${RELYING_PARTY}/login?prompt=login`);
    await expect(
      view(page, "methods").getByRole("heading", { name: "Confirm it’s you." }),
    ).toBeVisible({ timeout: 20_000 });
    await passwordHere(page, who.swapB);
    const theirs = await arrival(page, who.swapB.user);

    const told = await logoutFor(request, mine.sid);
    expect(told.valid).toBe(true);
    expect(told.claims.sub).toBe(mine.sub);
    expect(theirs.sub).not.toBe(mine.sub);
    await noLogoutFor(request, theirs.sid);
  });
});
