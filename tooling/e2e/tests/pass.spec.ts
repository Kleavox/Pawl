import { expect, test, type Page } from "@playwright/test";

import {
  clearRateLimits,
  freshAccount,
  goKey,
  openSection,
  passSql,
  PROVIDER,
  reachCode,
  RELYING_PARTY,
  setCode,
  signIn,
  typeCode,
  view,
} from "./pass-account";

type Shown = { id: string; email: string; username: string; role: "USER" };

async function showSignedIn(
  page: Page,
  user: Shown,
  sessions: unknown[] = [],
): Promise<void> {
  await page.route(`${PROVIDER}/api/session`, (route) =>
    route.fulfill({ json: { authenticated: true, user } }),
  );
  await page.route(`${PROVIDER}/api/account`, (route) =>
    route.fulfill({ json: { user, providers: ["password"] } }),
  );
  await page.route(`${PROVIDER}/api/sessions`, (route) =>
    route.fulfill({ json: { sessions } }),
  );
  await page.route(`${PROVIDER}/api/account/grants`, (route) =>
    route.fulfill({ json: { grants: [] } }),
  );
}

test("the sign-in shows one panel at a time and focuses the first way in", async ({
  page,
}) => {
  await page.goto(`${PROVIDER}/`);
  const methods = view(page, "methods");
  await expect(methods).toBeVisible();
  await expect(page.locator("[data-view-panel]:visible")).toHaveCount(1);
  await expect(methods.locator("[data-method]").first()).toBeFocused();
});

test("a step back walks one step", async ({ page }) => {
  await page.goto(`${PROVIDER}/`);
  await view(page, "methods").locator("[data-method='email']").click();
  await expect(view(page, "email")).toBeVisible();
  await page.locator("[data-key='CLR']").click();
  await expect(view(page, "methods")).toBeVisible();
  await view(page, "methods").locator("[data-method='password']").click();
  await view(page, "password")
    .getByRole("button", { name: "‹ Sign-in options" })
    .click();
  await expect(view(page, "methods")).toBeVisible();
});

test.describe("codes typed on the keypad", () => {
  test.describe.configure({ mode: "serial" });

  test.beforeEach(() => {
    clearRateLimits();
  });

  test("a rejected code says so, and a new code can be typed at once", async ({
    page,
  }) => {
    await reachCode(page);
    await typeCode(page, "12345");
    await expect(page.locator("[data-screen]")).toHaveText("EMAIL CODE 5/6");
    await page.locator("[data-key='6']").click();
    await goKey(page).click();
    await expect(page.locator("[data-screen]")).toHaveText("CODE REJECTED");
    await expect(page.locator("[data-screen-sub]")).toContainText("TRIES LEFT");
    await page.locator("[data-key='7']").click();
    await expect(page.locator("[data-screen]")).toHaveText("EMAIL CODE 1/6");
  });

  test("a dropped packet during verify keeps the code, it does not end the sign-in", async ({
    page,
  }) => {
    await reachCode(page);
    await page.route("**/api/auth/otp/verify", (route) => route.abort());
    await typeCode(page, "123456");
    await goKey(page).click();
    const error = view(page, "code").locator("[data-say]");
    await expect(error).toContainText(/could not tell/i);
    await expect(
      error,
      "the page cannot know the code survived, so it must not promise it",
    ).not.toContainText(/still good/i);
    await expect(view(page, "code")).toBeVisible();
    await expect(page.locator("[data-screen]")).toHaveText("EMAIL CODE 6/6");

    let verifies = 0;
    await page.unroute("**/api/auth/otp/verify");
    await page.route("**/api/auth/otp/verify", async (route) => {
      verifies += 1;
      await route.continue();
    });
    await goKey(page).click();
    await expect(page.locator("[data-screen]")).toHaveText("CODE REJECTED");
    expect(verifies).toBe(1);
  });

  test("a code sign-in with no username lands on the welcome step still holding the way back, and finishing it returns to the app", async ({
    page,
  }) => {
    await page.goto(`${RELYING_PARTY}/login`);
    await expect(page).toHaveURL(/^http:\/\/localhost:8787\/\?returnTo=/u);
    const email = await reachCode(page);
    setCode(email);
    await typeCode(page, "123456");
    await goKey(page).click();
    await expect(view(page, "welcome")).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/^http:\/\/localhost:8787\/\?returnTo=/u);

    const username = `probewelcome${Date.now().toString().slice(-6)}`;
    await view(page, "welcome")
      .locator('input[name="username"]')
      .fill(username);
    await goKey(page).click();
    const arrived = page.getByRole("heading", {
      name: `signed in as ${username}`,
    });
    const skip = view(page, "welcome-key").getByRole("button", {
      name: "Skip",
    });
    await expect(skip.or(arrived)).toBeVisible({ timeout: 20_000 });
    if (await skip.isVisible()) await skip.click();
    await expect(arrived).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(/^http:\/\/localhost:8790\/callback\?/u);
  });

  test("a lost answer to a checked code is settled against the session", async ({
    page,
  }) => {
    await reachCode(page);
    await page.route("**/api/auth/otp/verify", (route) => route.abort());
    await showSignedIn(page, {
      id: "probe",
      email: "lostanswer@example.com",
      username: "lostanswer",
      role: "USER",
    });
    await typeCode(page, "123456");
    await goKey(page).click();
    await expect(
      view(page, "account").getByRole("heading", { name: "lostanswer" }),
    ).toBeVisible({ timeout: 20_000 });
  });

  test("‹ Email steps back to the email, and the next code starts empty", async ({
    page,
  }) => {
    const email = await reachCode(page);
    await typeCode(page, "123");
    await page.getByRole("button", { name: "‹ Email" }).click();
    const field = view(page, "email").locator("#code-email");
    await expect(field).toHaveValue(email);
    await expect(field).toBeFocused();
    await view(page, "email")
      .getByRole("button", { name: "Send code" })
      .click();
    await expect(view(page, "code")).toBeVisible();
    await page.locator("[data-key='4']").click();
    await expect(page.locator("[data-screen]")).toHaveText("EMAIL CODE 1/6");
  });

  test("the keyboard's digits and Backspace work the screen even while a choice has focus", async ({
    page,
  }) => {
    await page.route("**/api/auth/otp/start", (route) =>
      route.fulfill({ json: { ok: true } }),
    );
    await page.goto(`${PROVIDER}/`);
    const choice = view(page, "methods").locator("[data-method='email']");
    await expect(
      view(page, "methods").locator("[data-method]").first(),
    ).toBeFocused();
    await page.keyboard.press(
      (await choice.getAttribute("aria-keyshortcuts"))!,
    );
    await expect(view(page, "email")).toBeVisible();
    await view(page, "email").locator("#code-email").fill("keys@example.com");
    await view(page, "email")
      .getByRole("button", { name: "Send code" })
      .click();
    await expect(view(page, "code")).toBeVisible();
    await page.keyboard.press("1");
    await page.keyboard.press("2");
    await expect(page.locator("[data-screen]")).toHaveText("EMAIL CODE 2/6");
    await page.keyboard.press("Backspace");
    await expect(page.locator("[data-screen]")).toHaveText("EMAIL CODE 1/6");
  });

  test("GO pressed twice sends one email, and CLR mid-send says nothing false", async ({
    page,
  }) => {
    let starts = 0;
    await page.route("**/api/auth/otp/start", async (route) => {
      starts += 1;
      await new Promise((settled) => setTimeout(settled, 1200));
      await route.fulfill({ json: { ok: true } });
    });
    await page.goto(`${PROVIDER}/`);
    await view(page, "methods").locator("[data-method='email']").click();
    await view(page, "email").locator("#code-email").fill("twice@example.com");
    const send = view(page, "email").getByRole("button", { name: "Send code" });
    await send.click();
    await send.click({ force: true });
    await page.locator("[data-key='CLR']").click({ force: true });
    await page.waitForTimeout(1600);
    expect(starts).toBe(1);
    await expect(view(page, "code")).toBeVisible();
    await expect(view(page, "email").locator("[data-say]")).toHaveText("");
  });

  test("a second code cannot race the first one being checked", async ({
    page,
  }) => {
    await reachCode(page);
    let verifies = 0;
    await page.route("**/api/auth/otp/verify", async (route) => {
      verifies += 1;
      await new Promise((settled) => setTimeout(settled, 1500));
      await route.fulfill({
        status: 401,
        json: {
          code: "invalid_code",
          message: "That code is incorrect.",
          attemptsLeft: 4,
        },
      });
    });
    await typeCode(page, "123456");
    await goKey(page).click();
    await page.locator("[data-key='CLR']").click({ force: true });
    await goKey(page).click({ force: true });
    await expect(page.locator("[data-screen]")).toHaveText("CODE REJECTED", {
      timeout: 10_000,
    });
    expect(verifies).toBe(1);
  });
});

test("devices page three at a time", async ({ page }) => {
  const user: Shown = {
    id: "u1",
    email: "ana@example.com",
    username: "ana_01",
    role: "USER",
  };
  const sessions = Array.from({ length: 7 }, (_, index) => ({
    id: `s${index}`,
    device: "Chrome on Windows",
    place: null,
    createdAt: "2026-10-01T10:00:00.000Z",
    lastSeenAt: "2026-10-01T10:00:00.000Z",
    expiresAt: "2026-10-08T10:00:00.000Z",
    current: index === 0,
  }));
  await showSignedIn(page, user, sessions);
  await page.goto(`${PROVIDER}/`);
  await expect(view(page, "account")).toBeVisible();
  await page.keyboard.press("2");
  await expect(page.getByText("Page 1 of 3")).toBeVisible();
  await expect(view(page, "devices").locator("li")).toHaveCount(3);
  await page.getByRole("button", { name: "Next ›" }).click();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("Page 3 of 3")).toBeVisible();
  await expect(view(page, "devices").locator("li")).toHaveCount(1);
  await page.keyboard.press("Backspace");
  await expect(view(page, "account")).toBeVisible();
});

test("a sensitive action asks for an emailed code once the session has gone stale, then goes through", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const account = await freshAccount(page, "probecatch");
  await signIn(page, account);
  passSql(
    `UPDATE sessions SET confirmed_at = NULL, confirmed_by = NULL ` +
      `WHERE user_id = (SELECT id FROM users WHERE email = '${account.email}')`,
  );
  await openSection(page, "Security");
  const started = page.waitForResponse(
    (response) => response.url().endsWith("/api/confirm/otp/start"),
    { timeout: 20_000 },
  );
  await view(page, "security")
    .getByRole("button", { name: "Sign out everywhere" })
    .click();
  await expect(view(page, "code")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator("[data-screen]")).toHaveText("CONFIRM CODE 0/6");
  await started;
  setCode(account.email, "confirm");
  await typeCode(page, "123456");
  await goKey(page).click();
  await expect(view(page, "methods")).toBeVisible({ timeout: 20_000 });
  const gone = await page.request.get(`${PROVIDER}/api/session`);
  expect(await gone.json()).toEqual({ authenticated: false });
});
