import { expect, test } from "@playwright/test";

import {
  PROBE_PASSWORD,
  PROVIDER,
  reachCode,
  RELYING_PARTY,
  setCode,
  signIn,
  submitPassword,
  typeCode,
  view,
} from "./pass-account";
import { freshCheck, person, seed } from "./support/accounts";
import { guestError } from "./support/client";

const me = person("doomed");

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed([me]);
});

test("the typed username is checked by the server too, and afterwards the account is gone: no session, no sign-in", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, me);
  await freshCheck(page, "security");
  await page.request.post(`${PROVIDER}/api/confirm/otp/start`, { data: {} });
  setCode(me.email, "confirm");
  const confirmed = await page.request.post(
    `${PROVIDER}/api/confirm/otp/verify`,
    { data: { code: "123456" } },
  );
  expect(confirmed.status()).toBe(200);

  const wrongName = await page.request.delete(`${PROVIDER}/api/account`, {
    data: {
      confirmEmail: me.email.toLowerCase(),
      confirmUsername: "someoneelse",
    },
  });
  expect(wrongName.status()).toBe(400);
  expect(await wrongName.json()).toMatchObject({
    code: "confirmation_mismatch",
    message: "Type your username to confirm deletion.",
  });
  const wrongEmail = await page.request.delete(`${PROVIDER}/api/account`, {
    data: { confirmEmail: "someone@example.com", confirmUsername: me.user },
  });
  expect(wrongEmail.status()).toBe(400);
  expect(await wrongEmail.json()).toMatchObject({
    code: "confirmation_mismatch",
    message: "Type your account email to confirm deletion.",
  });
  const alive = await page.request.get(`${PROVIDER}/api/session`);
  expect(await alive.json()).toMatchObject({ authenticated: true });

  await page.reload();
  await view(page, "security").getByRole("button", { name: "Delete…" }).click();
  const form = view(page, "delete");
  const field = form.locator('input[name="confirm-delete-name"]');
  const erase = form.getByRole("button", { name: "Delete for good" });
  await expect(erase).toHaveAttribute("aria-disabled", "true");
  await field.fill(me.user.slice(0, 3));
  await expect(form).toContainText(/more letters?\./u);
  await field.fill(`${me.user}x`);
  await expect(form).toContainText("That is not your username.");
  await expect(erase).toHaveAttribute("aria-disabled", "true");
  await field.fill(me.user);
  await expect(form).toContainText("That is the name.");
  await expect(erase).not.toHaveAttribute("aria-disabled", "true");
  await erase.click();

  const gone = view(page, "gone");
  await expect(gone).toBeVisible({ timeout: 30_000 });
  await expect(gone).toContainText("This key is gone.");
  const session = await page.request.get(`${PROVIDER}/api/session`);
  expect(await session.json()).toEqual({ authenticated: false });
  const name = await page.request.get(
    `${PROVIDER}/api/username?name=${me.user}`,
  );
  expect(await name.json()).toEqual({ available: true });

  await submitPassword(page, PROVIDER, me.email, PROBE_PASSWORD);
  await expect(view(page, "password")).toContainText(
    "Email or password is incorrect.",
    { timeout: 20_000 },
  );
  const stillNot = await page.request.get(`${PROVIDER}/api/session`);
  expect(await stillNot.json()).toEqual({ authenticated: false });

  await page.goto(`${RELYING_PARTY}/login?prompt=none`);
  await expect(guestError(page)).toHaveText("login_required");

  await page.goto(`${PROVIDER}/`);
  await reachCode(page, me.email);
  setCode(me.email);
  await typeCode(page, "123456");
  await expect(view(page, "welcome")).toBeVisible({ timeout: 20_000 });
  await expect(view(page, "welcome")).toContainText(
    `Signed in as ${me.email}.`,
  );
});
