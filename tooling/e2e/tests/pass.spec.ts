import { expect, test, type Page } from "@playwright/test";

import {
  backKey,
  clearRateLimits,
  expectDigits,
  expectSignedIn,
  freshAccount,
  goKey,
  openSection,
  passSql,
  PROVIDER,
  reachCode,
  RELYING_PARTY,
  setCode,
  signIn,
  triesLeft,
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
  await page.route(`${PROVIDER}/api/passkeys`, (route) =>
    route.fulfill({ json: { passkeys: [] } }),
  );
  await page.route(/\/api\/account\/sign-ins/u, (route) =>
    route.fulfill({ json: { signIns: [], more: false } }),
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
  await page.keyboard.press("Escape");
  await expect(view(page, "methods")).toBeVisible();
  await view(page, "methods").locator("[data-method='password']").click();
  await view(page, "password")
    .getByRole("button", { name: "‹ Ways in" })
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
    await expectDigits(page, 5);
    await typeCode(page, "6");
    await expect(triesLeft(page)).toContainText(/more tr(y|ies)/i);
    await expectDigits(page, 0);
    await typeCode(page, "7");
    await expectDigits(page, 1);
  });

  test("a dropped packet during verify keeps the code, it does not end the sign-in", async ({
    page,
  }) => {
    await reachCode(page);
    await page.route("**/api/auth/otp/verify", (route) => route.abort());
    await typeCode(page, "123456");
    const error = view(page, "code").locator("[data-say]");
    await expect(error).toContainText(/could not tell/i);
    await expect(
      error,
      "the page cannot know the code survived, so it must not promise it",
    ).not.toContainText(/still good/i);
    await expect(view(page, "code")).toBeVisible();
    await expectDigits(page, 6);

    let verifies = 0;
    await page.unroute("**/api/auth/otp/verify");
    await page.route("**/api/auth/otp/verify", async (route) => {
      verifies += 1;
      await route.continue();
    });
    await goKey(page).click();
    await expect(triesLeft(page)).toContainText(/more tr(y|ies)/i);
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
    await expectSignedIn(page, "lostanswer");
  });

  test("‹ Email steps back to the email, and the next code starts empty", async ({
    page,
  }) => {
    const email = await reachCode(page);
    await typeCode(page, "123");
    await page.getByRole("button", { name: "‹ Email" }).click();
    const field = view(page, "email").getByLabel("Email");
    await expect(field).toHaveValue(email);
    await expect(field).toBeFocused();
    await view(page, "email")
      .getByRole("button", { name: "Send code" })
      .click();
    await expect(view(page, "code")).toBeVisible();
    await typeCode(page, "4");
    await expectDigits(page, 1);
  });

  test("the keyboard's digits and Backspace work the code even while a button has focus", async ({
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
    await choice.focus();
    await page.keyboard.press("Enter");
    await expect(view(page, "email")).toBeVisible();
    await view(page, "email").getByLabel("Email").fill("keys@example.com");
    await view(page, "email")
      .getByRole("button", { name: "Send code" })
      .click();
    await expect(view(page, "code")).toBeVisible();
    await page.getByRole("button", { name: "‹ Email" }).focus();
    await page.keyboard.press("1");
    await page.keyboard.press("2");
    await expectDigits(page, 2);
    await page.keyboard.press("Backspace");
    await expectDigits(page, 1);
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
    await view(page, "email").getByLabel("Email").fill("twice@example.com");
    const send = view(page, "email").getByRole("button", { name: "Send code" });
    await send.click();
    await send.click({ force: true });
    await backKey(page, "email").click({ force: true });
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
    await backKey(page, "code").click({ force: true });
    await expect(triesLeft(page)).toContainText(/more tr(y|ies)/i, {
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
  await expect(view(page, "profile")).toBeVisible();
  await openSection(page, "Devices");
  await expect(page.getByText("1 / 3")).toBeVisible();
  await expect(view(page, "devices").locator("li")).toHaveCount(3);
  await page.getByRole("button", { name: "Next page" }).click();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByText("3 / 3")).toBeVisible();
  await expect(view(page, "devices").locator("li")).toHaveCount(1);
  await page.keyboard.press("ArrowLeft");
  await expect(page.getByText("2 / 3")).toBeVisible();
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
  passSql(
    `INSERT INTO sessions (id, user_id, auth_version, created_at, ` +
      `authenticated_at, last_seen_at, expires_at, ends_at, device, place) ` +
      `SELECT 'elsewhere-session', id, auth_version, '2026-12-01T00:00:00.000Z', ` +
      `'2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', ` +
      `'2099-01-01T00:00:00.000Z', '2099-01-01T00:00:00.000Z', ` +
      `'Firefox on Linux', 'Singapore' FROM users WHERE email = '${account.email}'`,
  );
  await openSection(page, "Devices");
  await page.reload();
  await expect(view(page, "devices")).toBeVisible();
  await expect(view(page, "devices").locator("li")).toHaveCount(2);
  const started = page.waitForResponse(
    (response) => response.url().endsWith("/api/confirm/otp/start"),
    { timeout: 20_000 },
  );
  await view(page, "devices")
    .getByRole("button", { name: "Sign out everywhere else" })
    .click();
  await expect(view(page, "catch")).toBeVisible({ timeout: 20_000 });
  await expect(
    view(page, "catch").getByRole("heading", { name: "Confirm it’s you." }),
  ).toBeVisible();
  await view(page, "catch")
    .getByRole("button", { name: "Email me a code" })
    .click();
  await expect(view(page, "code")).toBeVisible({ timeout: 20_000 });
  await expect(view(page, "code").getByText("Confirm it is you")).toBeVisible();
  await expectDigits(page, 0);
  await started;
  setCode(account.email, "confirm");
  await typeCode(page, "123456");
  await expect(
    view(page, "devices").getByText("Signed out everywhere else."),
  ).toBeVisible({ timeout: 20_000 });
  await expect(view(page, "devices").locator("li")).toHaveCount(1);
  await expect(view(page, "devices").getByText("THIS DEVICE")).toBeVisible();
  const kept = await page.request.get(`${PROVIDER}/api/session`);
  expect(await kept.json()).toMatchObject({ authenticated: true });
  await page.reload();
  await expect(view(page, "devices")).toBeVisible();
  await expect(view(page, "devices").locator("li")).toHaveCount(1);
});

test("long real values wrap inside their panel, and the title block cuts them with an ellipsis", async ({
  page,
}) => {
  const user = {
    id: "u-long",
    email: `${"a".repeat(52)}@example.com`,
    username: "a_twenty_four_long_name1",
    role: "USER" as const,
  };
  expect(user.email).toHaveLength(64);
  expect(user.username).toHaveLength(24);
  const client = "An outside app with a forty-letter name.";
  expect(client).toHaveLength(40);
  await showSignedIn(page, user, [
    {
      id: "s-long",
      device:
        "Chromium Embedded Framework on a very long named Linux distribution",
      place: "Kota Administrasi Jakarta Selatan, Daerah Khusus Ibukota",
      createdAt: "2026-10-01T10:00:00.000Z",
      lastSeenAt: "2026-10-01T10:00:00.000Z",
      expiresAt: "2026-10-08T10:00:00.000Z",
      current: true,
    },
  ]);
  await page.route(`${PROVIDER}/api/client?client_id=long`, (route) =>
    route.fulfill({
      json: {
        name: client,
        host: "long.example.test",
        origin: "https://long.example.test",
      },
    }),
  );
  for (const size of [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    for (const section of ["profile", "devices"]) {
      await page.goto(`${PROVIDER}/key/${section}?client_id=long`);
      await expect(view(page, section)).toBeVisible();
      await expect(
        page.getByRole("link", { name: `‹ Back to ${client}` }),
      ).toBeVisible();
      if (section === "devices") {
        await expect(view(page, "devices").locator("li")).toHaveCount(1);
      }
      const overflowing = await page
        .locator("[data-detail] > div, [data-view-panel]:visible")
        .evaluateAll((boxes) =>
          boxes
            .filter((box) => {
              const element = box as HTMLElement;
              return element.scrollWidth > element.offsetWidth;
            })
            .map((box) => box.outerHTML.slice(0, 80)),
        );
      expect(overflowing, `${section} at ${size.width}`).toEqual([]);
      const cells = await page
        .locator("[data-cell] [data-value]")
        .evaluateAll((values) =>
          values.map((value) => {
            const element = value as HTMLElement;
            const style = getComputedStyle(element);
            const cell = element.closest<HTMLElement>("[data-cell]")!;
            return {
              cut: element.scrollWidth > element.clientWidth,
              ellipsis:
                style.textOverflow === "ellipsis" &&
                style.overflow === "hidden",
              spills: cell.scrollWidth > cell.offsetWidth,
              text: element.textContent,
            };
          }),
        );
      for (const cell of cells) {
        expect(cell.spills, `${cell.text} spills its cell`).toBe(false);
        expect(cell.ellipsis, `${cell.text} has no ellipsis`).toBe(true);
      }
      expect(cells.find((cell) => cell.text === client)?.cut).toBe(true);
    }
  }
});
