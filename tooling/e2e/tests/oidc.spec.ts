import { expect, test, type Page } from "@playwright/test";

import {
  openSection,
  PROVIDER,
  RELYING_PARTY,
  signIn,
  view,
} from "./pass-account";
import { passwordHere, person, seed, type Person } from "./support/accounts";
import {
  arrival,
  chainOf,
  documentsFrom,
  guestError,
  signedInAs,
} from "./support/client";

const NAMES = [
  "silent",
  "grant",
  "allow",
  "deny",
  "switched",
  "other",
  "marker",
  "loginIn",
  "loginOut",
  "ageIn",
  "ageOut",
  "stamp",
  "secret",
  "post",
  "postGuest",
] as const;

const who = Object.fromEntries(
  NAMES.map((name) => [name, person(name.toLowerCase())]),
) as Record<(typeof NAMES)[number], Person>;

const CALLBACK = new RegExp(
  `^${RELYING_PARTY}/callback\\?code=[^&]+&state=[^&]+&iss=`,
  "u",
);

const AUTHORIZE = new RegExp(`^${PROVIDER}/oauth/authorize\\?`, "u");

const WANTS = "Outside app wants to know you.";

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

function returnToOf(page: Page): URL {
  const asked = new URL(page.url()).searchParams.get("returnTo");
  expect(asked, "the sign-in page carries the request in returnTo").not.toBe(
    null,
  );
  return new URL(asked!);
}

async function expectAskedToSignInAgain(page: Page): Promise<URL> {
  await expect(page).toHaveURL(new RegExp(`^${PROVIDER}/\\?returnTo=`, "u"));
  expect(new URL(page.url()).searchParams.get("reauth")).toBe("1");
  await expect(
    view(page, "methods").getByRole("heading", { name: "Confirm it’s you." }),
  ).toBeVisible({ timeout: 20_000 });
  return returnToOf(page);
}

test.describe("silent re-entry", () => {
  test("a first-party client with a session is answered by a 302 and no page", async ({
    page,
  }) => {
    await signIn(page, who.silent);
    const rendered = documentsFrom(page, PROVIDER);
    const landed = await page.goto(`${RELYING_PARTY}/login`);
    await arrival(page, who.silent.user);

    const chain = chainOf(landed!.request());
    expect(chain).toHaveLength(3);
    expect(chain[0]).toBe(`${RELYING_PARTY}/login`);
    expect(chain[1]).toMatch(AUTHORIZE);
    expect(chain[2]).toMatch(CALLBACK);
    expect(rendered, "Pawl rendered no document").toEqual([
      { url: chain[1], status: 302 },
    ]);

    const raw = await page.request.get(chain[1]!, { maxRedirects: 0 });
    expect(raw.status()).toBe(302);
    expect(raw.headers()["content-type"] ?? "").not.toContain("text/html");
    expect(await raw.text()).toBe("");
    expect(raw.headers().location).toMatch(CALLBACK);

    await page.goto(`${RELYING_PARTY}/login?max_age=3600`);
    await arrival(page, who.silent.user);
    expect(rendered).toHaveLength(2);
  });

  test("an outside app is asked once; with a grant it re-enters silently, and Disconnect asks again", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, who.grant);

    await page.goto(`${RELYING_PARTY}/outside/login?prompt=none`);
    await expect(guestError(page)).toHaveText("consent_required");
    await expect(page.locator("[data-iss]")).toHaveText(PROVIDER);

    await page.goto(`${RELYING_PARTY}/outside/login`);
    await expect(page.getByRole("heading", { name: WANTS })).toBeVisible();
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    const first = await arrival(page, who.grant.user);
    expect(first.aud).toBe("fixture-outside");
    expect(first.role, "an outside app is told nothing of a role").toBe(
      "undefined",
    );
    expect(first.refresh).toBe("yes");
    expect(first.sub).toMatch(/^[A-Za-z0-9_-]{43}$/u);

    const rendered = documentsFrom(page, PROVIDER);
    const landed = await page.goto(`${RELYING_PARTY}/outside/login`);
    const again = await arrival(page, who.grant.user);
    expect(again.sub).toBe(first.sub);
    const chain = chainOf(landed!.request());
    expect(chain[1]).toMatch(AUTHORIZE);
    expect(rendered).toEqual([{ url: chain[1], status: 302 }]);

    await page.goto(`${PROVIDER}/`);
    await openSection(page, "Apps");
    const disconnect = page.getByRole("button", {
      name: "Disconnect Outside app",
    });
    await expect(disconnect).toBeVisible({ timeout: 20_000 });
    await disconnect.click();
    await expect(disconnect).toBeHidden();
    await page.goto(`${RELYING_PARTY}/outside/login?prompt=none`);
    await expect(guestError(page)).toHaveText("consent_required");
  });

  test("a guest is sent to Pawl with the request in returnTo, and told login_required when asked silently", async ({
    page,
  }) => {
    await page.goto(`${RELYING_PARTY}/login`);
    await expect(page).toHaveURL(new RegExp(`^${PROVIDER}/\\?returnTo=`, "u"));
    expect(returnToOf(page).pathname).toBe("/oauth/authorize");
    await expect(view(page, "methods")).toBeVisible();

    await page.goto(`${RELYING_PARTY}/login?prompt=none`);
    await expect(guestError(page)).toHaveText("login_required");
    await expect(page.locator("[data-iss]")).toHaveText(PROVIDER);
  });
});

test.describe("consent", () => {
  test("Allow gives a code, and the client verifies what it was given", async ({
    page,
  }) => {
    await signIn(page, who.allow);
    await page.goto(`${RELYING_PARTY}/outside/login`);
    await expect(page).toHaveURL(AUTHORIZE);
    await expect(page.getByRole("heading", { name: WANTS })).toBeVisible();
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    const arrived = await arrival(page, who.allow.user);
    expect(arrived.email).toBe(who.allow.email);
    expect(arrived.iss).toBe(PROVIDER);
  });

  test("Deny gives access_denied, with the issuer named, and leaves the person signed in", async ({
    page,
  }) => {
    await signIn(page, who.deny);
    await page.goto(`${RELYING_PARTY}/outside/login`);
    await page.getByRole("button", { name: "Deny", exact: true }).click();
    await expect(guestError(page)).toHaveText("access_denied");
    await expect(page.locator("[data-iss]")).toHaveText(PROVIDER);
    const session = await page.request.get(`${PROVIDER}/api/session`);
    expect(await session.json()).toMatchObject({ authenticated: true });
  });

  test("Switch signs the person out and starts over, so another person can be asked", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, who.switched);
    await page.goto(`${RELYING_PARTY}/outside/login`);
    await page
      .getByRole("button", { name: `Not ${who.switched.user}? Switch` })
      .click();
    await expect(page).toHaveURL(new RegExp(`^${PROVIDER}/\\?returnTo=`, "u"));
    await expect(view(page, "methods")).toBeVisible({ timeout: 20_000 });
    const session = await page.request.get(`${PROVIDER}/api/session`);
    expect(await session.json()).toEqual({ authenticated: false });

    await passwordHere(page, who.other);
    await expect(page.getByRole("heading", { name: WANTS })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    const arrived = await arrival(page, who.other.user);
    expect(arrived.email).toBe(who.other.email);
  });

  test("the re-authentication marker survives the consent page and is spent by it", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, who.marker);
    await page.goto(`${RELYING_PARTY}/outside/login?prompt=login`);
    const marked = await expectAskedToSignInAgain(page);
    const marker = marked.searchParams.get("pawl_reauth");
    expect(marker).not.toBeNull();

    await passwordHere(page, who.marker);
    await expect(page.getByRole("heading", { name: WANTS })).toBeVisible({
      timeout: 20_000,
    });
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    await arrival(page, who.marker.user);

    await page.goto(marked.toString());
    const next = await expectAskedToSignInAgain(page);
    expect(next.searchParams.get("pawl_reauth")).not.toBe(marker);
  });

  test("an app behind its own login, as Cloudflare Access is, signs a person in with a client secret", async ({
    page,
  }) => {
    await signIn(page, who.secret);
    await page.goto(`${RELYING_PARTY}/secret/login`);
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    const arrived = await arrival(page, who.secret.user);
    expect(arrived.aud).toBe("fixture-secret");
    expect(arrived.email).toBe(who.secret.email);
  });

  test("the consent page stamps its answer before it posts and refuses nothing, and posts at once with no script", async ({
    page,
    browser,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, who.stamp);
    const refused: string[] = [];
    page.on("console", (message) => {
      if (/Content Security Policy|Trusted ?Type/i.test(message.text())) {
        refused.push(message.text());
      }
    });
    await page.goto(`${RELYING_PARTY}/outside/login`);
    await expect(page.locator("html")).toHaveAttribute("data-framing", "C");
    await page.getByRole("button", { name: "Deny", exact: true }).click();
    await expect(page.locator("html")).toHaveAttribute("data-decision", "deny");
    await expect(guestError(page)).toHaveText("access_denied");
    expect(refused).toEqual([]);

    const plain = await browser.newContext({
      storageState: await page.context().storageState(),
      javaScriptEnabled: false,
    });
    const bare = await plain.newPage();
    await bare.goto(`${RELYING_PARTY}/outside/login`);
    await bare.getByRole("button", { name: "Deny", exact: true }).click();
    await expect(guestError(bare)).toHaveText("access_denied");
    await plain.close();
  });
});

test.describe("re-authentication", () => {
  const asks = [
    { how: "prompt=login", query: "prompt=login" },
    { how: "max_age=0", query: "max_age=0" },
  ];
  const people = {
    "prompt=login": { in: who.loginIn, out: who.loginOut },
    "max_age=0": { in: who.ageIn, out: who.ageOut },
  };

  for (const { how, query } of asks) {
    for (const state of ["in", "out"] as const) {
      test(`${how}, signed ${state}: needs a fresh sign-in, and the marker works only once`, async ({
        page,
      }) => {
        test.setTimeout(120_000);
        const her = people[how as keyof typeof people][state];
        if (state === "in") await signIn(page, her);
        const asked = Date.now();
        await page.goto(`${RELYING_PARTY}/login?${query}`);
        const marked = await expectAskedToSignInAgain(page);
        expect(marked.searchParams.get("pawl_reauth")).not.toBeNull();

        await passwordHere(page, her);
        const arrived = await arrival(page, her.user);
        expect(
          arrived.authTime * 1000,
          "the ID token says when the person last proved it",
        ).toBeGreaterThanOrEqual(asked - 1_500);

        await page.goto(marked.toString());
        const next = await expectAskedToSignInAgain(page);
        expect(next.searchParams.get("pawl_reauth")).not.toBe(
          marked.searchParams.get("pawl_reauth"),
        );
      });
    }
  }

  test("prompt=none without a session gives login_required", async ({
    page,
  }) => {
    await page.goto(`${RELYING_PARTY}/login?prompt=none`);
    await expect(guestError(page)).toHaveText("login_required");
    await expect(page.locator("[data-iss]")).toHaveText(PROVIDER);
  });
});

test.describe("a cross-site POST to authorize", () => {
  test("carries no cookie, so Pawl sends the person to /, where the cookie is back and the person goes on with no second sign-in", async ({
    page,
  }) => {
    await signIn(page, who.post);
    const sent: string[] = [];
    const hops: string[] = [];
    page.on("request", (request) => {
      if (
        request.resourceType() !== "document" ||
        !request.url().startsWith(PROVIDER)
      ) {
        return;
      }
      if (request.method() === "POST") sent.push(request.url());
      else if (request.url().startsWith(`${PROVIDER}/?returnTo=`)) {
        hops.push(request.url());
      }
    });
    await page.goto(`${RELYING_PARTY}/login?method=post`);
    const arrived = await arrival(page, who.post.user);
    expect(arrived.aud).toBe("fixture-app");
    expect(sent).toEqual([`${PROVIDER}/oauth/authorize`]);
    expect(hops, "the hop through / where the cookie is back").toHaveLength(1);
    await expect(signedInAs(page, who.post.user)).toBeVisible();
  });

  test("a guest signs in once and arrives", async ({ page }) => {
    await page.goto(`${RELYING_PARTY}/login?method=post`);
    await expect(page).toHaveURL(new RegExp(`^${PROVIDER}/\\?returnTo=`, "u"));
    await passwordHere(page, who.postGuest);
    const arrived = await arrival(page, who.postGuest.user);
    expect(arrived.aud).toBe("fixture-app");
  });
});
