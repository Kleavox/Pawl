import { expect, test } from "@playwright/test";

import {
  expectDigits,
  expectSignedIn,
  goKey,
  PROVIDER,
  reachCode,
  setCode,
  triesLeft,
  typeCode,
  view,
} from "./pass-account";
import { person, seed, signedOutHere } from "./support/accounts";

const who = {
  counted: person("counted"),
  rested: person("rested"),
  resent: person("resent"),
  cleared: person("cleared"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

const RIGHT = "123456";

const REST = "then this address rests for 15 minutes.";

test("a wrong code says how many tries are left, and each wrong code costs one", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await reachCode(page, who.counted.email);
  setCode(who.counted.email);

  await typeCode(page, "000001");
  await expect(triesLeft(page)).toContainText("TRY 1 OF 3");
  await expectDigits(page, 0);
  await expect(triesLeft(page)).toContainText(
    `That code did not match. Two more tries, ${REST}`,
  );

  await typeCode(page, "000002");
  await expect(triesLeft(page)).toContainText("TRY 2 OF 3");
  await expectDigits(page, 0);
  await expect(triesLeft(page)).toContainText(
    `That code did not match. One more try, ${REST}`,
  );

  await typeCode(page, RIGHT);
  await expectSignedIn(page, who.counted.user);
});

test("the third wrong code rests the address for 15 minutes: the page says so, and the API refuses both sending and checking", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { email } = who.rested;
  await reachCode(page, email);
  setCode(email);
  await typeCode(page, "000001");
  await expect(triesLeft(page)).toContainText("TRY 1 OF 3");
  await expectDigits(page, 0);
  await typeCode(page, "000002");
  await expect(triesLeft(page)).toContainText("TRY 2 OF 3");
  await expectDigits(page, 0);
  await typeCode(page, "000003");

  const locked = view(page, "locked");
  await expect(locked).toBeVisible({ timeout: 20_000 });
  await expect(locked).toContainText("This address rests for a bit.");
  await expect(locked).toContainText(
    `Codes for ${email} work again in 15 minutes.`,
  );
  await expect(page.locator('[data-part="lockout"]')).toContainText(
    /1[45]:\d\d/u,
  );

  const sending = await page.request.post(`${PROVIDER}/api/auth/otp/start`, {
    data: { email },
  });
  expect(sending.status()).toBe(429);
  const sent = (await sending.json()) as { code: string; retryAfter: number };
  expect(sent.code).toBe("code_rested");
  expect(sent.retryAfter).toBeGreaterThan(14 * 60);
  expect(sent.retryAfter).toBeLessThanOrEqual(15 * 60);
  expect(Number(sending.headers()["retry-after"])).toBe(sent.retryAfter);

  const checking = await page.request.post(`${PROVIDER}/api/auth/otp/verify`, {
    data: { email, code: RIGHT },
  });
  expect(checking.status(), "even the right code is refused").toBe(429);
  expect(((await checking.json()) as { code: string }).code).toBe(
    "code_rested",
  );

  await page.goto(`${PROVIDER}/`);
  await view(page, "methods").locator("[data-method='email']").click();
  await view(page, "email").getByLabel("Email").fill(email);
  await goKey(page).click();
  await expect(view(page, "locked")).toBeVisible({ timeout: 20_000 });
  await expect(view(page, "locked")).toContainText("work again in 15 minutes.");
  const session = await page.request.get(`${PROVIDER}/api/session`);
  expect(await session.json()).toEqual({ authenticated: false });
});

test("a resend does not restore the tries", async ({ page }) => {
  test.setTimeout(120_000);
  const { email } = who.resent;
  await page.clock.install();
  await reachCode(page, email);
  setCode(email);
  await typeCode(page, "000001");
  await expect(triesLeft(page)).toContainText("TRY 1 OF 3");
  await expectDigits(page, 0);

  await page.clock.fastForward(61_000);
  const resent = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/auth/otp/start" &&
      response.request().method() === "POST",
  );
  await view(page, "code")
    .getByRole("button", { name: "Send a new code" })
    .click();
  expect((await resent).status(), "the resend reached the server").toBe(200);
  await expect(triesLeft(page)).toHaveCount(0);
  setCode(email);

  await typeCode(page, "000002");
  await expect(triesLeft(page)).toContainText("TRY 2 OF 3");
  await expectDigits(page, 0);
  await expect(triesLeft(page)).toContainText(
    `That code did not match. One more try, ${REST}`,
  );
});

test("a right code clears the count", async ({ page }) => {
  test.setTimeout(120_000);
  const { email } = who.cleared;
  await reachCode(page, email);
  setCode(email);
  await typeCode(page, "000001");
  await expect(triesLeft(page)).toContainText("TRY 1 OF 3");
  await expectDigits(page, 0);
  await typeCode(page, RIGHT);
  await expectSignedIn(page, who.cleared.user);
  await signedOutHere(page);

  setCode(email);
  const wrong = await page.request.post(`${PROVIDER}/api/auth/otp/verify`, {
    data: { email, code: "000009" },
  });
  expect(wrong.status()).toBe(401);
  expect(await wrong.json()).toMatchObject({
    code: "invalid_code",
    attemptsLeft: 2,
    attemptsAllowed: 3,
  });
});
