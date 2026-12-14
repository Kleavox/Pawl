import { expect, test, type Page } from "@playwright/test";

import { PROVIDER, RELYING_PARTY, signIn } from "./pass-account";
import {
  passwordHere,
  person,
  seed,
  sqlBatch,
  type Person,
} from "./support/accounts";
import { arrival, chainOf, documentsFrom, guestError } from "./support/client";

const OWNER_ONLY = "Owner only app";
const LISTED = "Listed app";

const AUTHORIZE = new RegExp(`^${PROVIDER}/oauth/authorize\\?`, "u");

function at(label: string, domain: string, role: "USER" | "ADMIN" = "USER") {
  const base = person(label, { role });
  return { ...base, email: base.email.replace("@example.com", `@${domain}`) };
}

const who = {
  member: person("accmember"),
  boss: person("accboss", { role: "ADMIN" }),
  back: person("accback"),
  quiet: person("accquiet"),
  swapped: person("accswapped"),
  other: person("accother", { role: "ADMIN" }),
  listed: at("acclisted", "listed.test"),
  exact: { ...person("accexact"), email: "doorkeeper@example.com" },
  stranger: person("accstranger"),
  subdomain: at("accsub", "mail.listed.test"),
  stale: at("accstale", "listed.test"),
} satisfies Record<string, Person>;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

async function granted(page: Page): Promise<string[]> {
  const found = await page.request.get(`${PROVIDER}/api/account/grants`);
  expect(found.status()).toBe(200);
  return (
    (await found.json()) as { grants: { clientId: string }[] }
  ).grants.map((grant) => grant.clientId);
}

async function refusedAt(page: Page, path: string, app: string) {
  const answer = await page.goto(`${RELYING_PARTY}${path}`);
  expect(answer!.status(), "Pawl's own page is a 403").toBe(403);
  await expect(page).toHaveURL(AUTHORIZE);
  await expect(
    page.getByRole("heading", { name: `${app} doesn't let this key in.` }),
  ).toBeVisible();
  return answer!;
}

test.describe("an app that lets in only the owner", () => {
  test("refuses a member with Pawl's own page, says who is signed in and what the app is, and shares nothing", async ({
    page,
  }) => {
    await signIn(page, who.member);
    await refusedAt(page, "/owner-only/login", OWNER_ONLY);

    await expect(page.locator("body")).toContainText(
      "ACCESS · THIS APP IS NOT OPEN TO YOUR KEY",
    );
    await expect(page.locator("body")).toContainText(
      `Its owner lets in only the owner's key. Nothing new was shared with ${OWNER_ONLY}.`,
    );
    await expect(page.getByText("signed in as", { exact: true })).toBeVisible();
    await expect(
      page.getByText(`${who.member.user} · ${who.member.email}`, {
        exact: true,
      }),
    ).toBeVisible();
    await expect(page.getByText("app", { exact: true })).toBeVisible();
    await expect(
      page.getByText(`${OWNER_ONLY} · 127.0.0.1`, { exact: true }),
    ).toBeVisible();
    await expect(page.locator('[data-part="hub-top"]').first()).toHaveText(
      "ACCESS",
    );
    await expect(page.locator('[data-part="hub-bottom"]').first()).toHaveText(
      "NO",
    );
    await expect(
      page.getByRole("button", { name: "Use another key" }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: `Back to ${OWNER_ONLY}` }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Allow" })).toHaveCount(0);

    expect(await granted(page)).not.toContain("fixture-owner-only");
  });

  test("Back to the app arrives at the app with access_denied and the state it asked with", async ({
    page,
  }) => {
    await signIn(page, who.back);
    await refusedAt(page, "/owner-only/login", OWNER_ONLY);
    const asked = new URL(page.url()).searchParams.get("state");
    expect(asked).toBeTruthy();

    await page.getByRole("link", { name: `Back to ${OWNER_ONLY}` }).click();
    await expect(guestError(page)).toHaveText("access_denied");
    await expect(page.locator("[data-iss]")).toHaveText(PROVIDER);
    const back = new URL(page.url());
    expect(`${back.origin}${back.pathname}`).toBe(
      `${RELYING_PARTY}/owner-only/callback`,
    );
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.get("state")).toBe(asked);
    expect(await granted(page)).not.toContain("fixture-owner-only");
  });

  test("prompt=none arrives with access_denied at once, with no page of Pawl's", async ({
    page,
  }) => {
    await signIn(page, who.quiet);
    const rendered = documentsFrom(page, PROVIDER);
    const landed = await page.goto(
      `${RELYING_PARTY}/owner-only/login?prompt=none`,
    );
    await expect(guestError(page)).toHaveText("access_denied");
    await expect(page.locator("[data-iss]")).toHaveText(PROVIDER);
    const chain = chainOf(landed!.request());
    expect(chain[1]).toMatch(AUTHORIZE);
    expect(rendered).toEqual([{ url: chain[1], status: 302 }]);
  });

  test("lets an ADMIN through to the consent page, and the app is signed in", async ({
    page,
  }) => {
    await signIn(page, who.boss);
    await page.goto(`${RELYING_PARTY}/owner-only/login`);
    await expect(
      page.getByRole("heading", { name: `${OWNER_ONLY} wants to know you.` }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    const arrived = await arrival(page, who.boss.user);
    expect(arrived.aud).toBe("fixture-owner-only");
    expect(arrived.email).toBe(who.boss.email);
  });

  test("Use another key signs out and starts the same request again, so an ADMIN can pass", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, who.swapped);
    await refusedAt(page, "/owner-only/login", OWNER_ONLY);
    await page.getByRole("button", { name: "Use another key" }).click();
    await expect(page).toHaveURL(new RegExp(`^${PROVIDER}/\\?returnTo=`, "u"));
    const session = await page.request.get(`${PROVIDER}/api/session`);
    expect(await session.json()).toEqual({ authenticated: false });

    await passwordHere(page, who.other);
    await expect(
      page.getByRole("heading", { name: `${OWNER_ONLY} wants to know you.` }),
    ).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    const arrived = await arrival(page, who.other.user);
    expect(arrived.email).toBe(who.other.email);
  });
});

test.describe("an app that lets in a list of people and domains", () => {
  test("lets in a verified address at a listed domain", async ({ page }) => {
    await signIn(page, who.listed);
    await page.goto(`${RELYING_PARTY}/listed/login`);
    await expect(
      page.getByRole("heading", { name: `${LISTED} wants to know you.` }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    const arrived = await arrival(page, who.listed.user);
    expect(arrived.aud).toBe("fixture-listed");
    expect(arrived.email).toBe(who.listed.email);
  });

  test("lets in a listed address, whatever its domain", async ({ page }) => {
    await signIn(page, who.exact);
    await page.goto(`${RELYING_PARTY}/listed/login`);
    await expect(
      page.getByRole("heading", { name: `${LISTED} wants to know you.` }),
    ).toBeVisible();
  });

  test("refuses an address that is not listed, in the words of a list", async ({
    page,
  }) => {
    await signIn(page, who.stranger);
    await refusedAt(page, "/listed/login", LISTED);
    await expect(page.locator("body")).toContainText(
      `Its owner lets in only the people they listed. Nothing new was shared with ${LISTED}.`,
    );
    expect(await granted(page)).not.toContain("fixture-listed");
  });

  test("never lets a subdomain in on its parent's entry", async ({ page }) => {
    await signIn(page, who.subdomain);
    await refusedAt(page, "/listed/login", LISTED);
  });

  test("reads the live address: one that stops being verified is refused at once", async ({
    page,
  }) => {
    await signIn(page, who.stale);
    sqlBatch([
      `UPDATE users SET email_verified_at = NULL WHERE email = '${who.stale.email}'`,
    ]);
    await refusedAt(page, "/listed/login", LISTED);
  });
});
