import { expect } from "@playwright/test";

import {
  PROVIDER,
  reachCode,
  RELYING_PARTY,
  setCode,
  typeCode,
  view,
} from "./pass-account";
import {
  keyAdded,
  passwordHere,
  person,
  seed,
  signedOutHere,
} from "./support/accounts";
import { test } from "./support/authenticator";
import { arrival, fakeProvider } from "./support/client";

const who = {
  password: person("password"),
  code: person("code"),
  google: person("google", { linked: ["google"] }),
  github: person("github", { linked: ["github"] }),
  button: person("button"),
  autofill: person("autofill"),
  elsewhere: person("elsewhere"),
  forged: person("forged"),
  strict: person("strict"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

test.describe("every way in reaches the client with an ID token it has verified", () => {
  test("a password", async ({ page }) => {
    await page.goto(`${RELYING_PARTY}/login`);
    await expect(page).toHaveURL(new RegExp(`^${PROVIDER}/\\?returnTo=`, "u"));
    await passwordHere(page, who.password);
    const arrived = await arrival(page, who.password.user);
    expect(arrived.aud).toBe("fixture-app");
    expect(arrived.iss).toBe(PROVIDER);
    expect(arrived.email).toBe(who.password.email);
    expect(arrived.sid).not.toBe("");
  });

  test("an email code", async ({ page }) => {
    await page.goto(`${RELYING_PARTY}/login`);
    await reachCode(page, who.code.email);
    setCode(who.code.email);
    await typeCode(page, "123456");
    const arrived = await arrival(page, who.code.user);
    expect(arrived.email).toBe(who.code.email);
    await expect(view(page, "code")).toHaveCount(0);
  });

  test("Google, the fixture's own", async ({ page, context }) => {
    const away = await fakeProvider(context, "google", {
      subject: who.google.subject,
      email: who.google.email,
      name: "Entry Google",
    });
    await page.goto(`${RELYING_PARTY}/login`);
    await expect(view(page, "methods")).toBeVisible({ timeout: 20_000 });
    await view(page, "methods").locator("[data-method='google']").click();
    const arrived = await arrival(page, who.google.user);
    expect(arrived.email).toBe(who.google.email);
    expect(away.map((each) => each.origin + each.pathname)).toEqual([
      "https://accounts.google.com/o/oauth2/v2/auth",
    ]);
  });

  test("GitHub, the fixture's own", async ({ page, context }) => {
    const away = await fakeProvider(context, "github", {
      subject: who.github.subject,
      email: who.github.email,
      name: "entrygithub",
    });
    await page.goto(`${RELYING_PARTY}/login`);
    await expect(view(page, "methods")).toBeVisible({ timeout: 20_000 });
    await view(page, "methods").locator("[data-method='github']").click();
    const arrived = await arrival(page, who.github.user);
    expect(arrived.email).toBe(who.github.email);
    expect(away.map((each) => each.origin + each.pathname)).toEqual([
      "https://github.com/login/oauth/authorize",
    ]);
  });
});

test("the client refuses a token that is not for it and one that is not genuine", async ({
  page,
}) => {
  await page.goto(`${RELYING_PARTY}/login`);
  await passwordHere(page, who.forged);
  const arrived = await arrival(page, who.forged.user);
  const check = async (idToken: string) => {
    const answer = await page.request.post(`${RELYING_PARTY}/spa/verify`, {
      data: {
        nonce: arrived.nonce,
        tokens: {
          id_token: idToken,
          access_token: arrived.accessToken,
          token_type: "Bearer",
          expires_in: 600,
          scope: "openid",
        },
      },
    });
    return {
      status: answer.status(),
      refused: ((await answer.json()) as { refused?: string }).refused ?? "",
    };
  };

  const strayed = await check(arrived.idToken);
  expect(strayed.status).toBe(400);
  expect(strayed.refused).toMatch(/"aud"/u);

  const [head, body, signature] = arrived.idToken.split(".");
  const flipped = signature!.startsWith("A") ? "B" : "A";
  const forged = await check(
    `${head}.${body}.${flipped}${signature!.slice(1)}`,
  );
  expect(forged.status).toBe(400);
  expect(forged.refused).toMatch(/signature/iu);
});

test.describe("a passkey", () => {
  test("signs a person in by the button", async ({ page, authenticator }) => {
    test.setTimeout(180_000);
    await page.addInitScript(() => {
      PublicKeyCredential.isConditionalMediationAvailable = async () => false;
    });
    await keyAdded(page, who.button);
    expect(await authenticator.credentials()).toHaveLength(1);
    await signedOutHere(page);
    const before = await authenticator.signCount();

    await page.goto(`${RELYING_PARTY}/login`);
    await expect(page).toHaveURL(new RegExp(`^${PROVIDER}/\\?returnTo=`, "u"));
    await view(page, "methods").locator("[data-method='passkey']").click();
    const arrived = await arrival(page, who.button.user);
    expect(arrived.aud).toBe("fixture-app");
    expect(await authenticator.signCount()).toBeGreaterThan(before);
  });

  test("is what an app that requires one asks for after a code, and lets the person in", async ({
    page,
    authenticator,
  }) => {
    test.setTimeout(180_000);
    await page.addInitScript(() => {
      PublicKeyCredential.isConditionalMediationAvailable = async () => false;
    });
    await keyAdded(page, who.strict);
    expect(await authenticator.credentials()).toHaveLength(1);
    const before = await authenticator.signCount();

    await page.goto(`${RELYING_PARTY}/passkey/login`);
    await expect(page).toHaveURL(
      new RegExp(`^${PROVIDER}/\\?returnTo=.*&reauth=1&passkey=1$`, "u"),
    );
    const methods = view(page, "methods");
    await expect(methods).toContainText(
      "Passkey app lets a key in only with its passkey.",
    );
    await expect(methods.locator("[data-method]")).toHaveCount(1);
    await methods.locator("[data-method='passkey']").click();
    await expect(
      page.getByRole("heading", { name: "Passkey app wants to know you." }),
    ).toBeVisible({ timeout: 20_000 });
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    const arrived = await arrival(page, who.strict.user);
    expect(arrived.aud).toBe("fixture-passkey");
    expect(await authenticator.signCount()).toBeGreaterThan(before);
  });

  test("signs a person in by autofill, with no press", async ({
    page,
    authenticator,
  }) => {
    test.setTimeout(180_000);
    await keyAdded(page, who.autofill);
    await signedOutHere(page);
    const before = await authenticator.signCount();

    await page.goto(`${RELYING_PARTY}/login`);
    const arrived = await arrival(page, who.autofill.user);
    expect(arrived.email).toBe(who.autofill.email);
    expect(await authenticator.signCount()).toBeGreaterThan(before);
  });

  test("made here is not offered on another host: the authenticator holds it, the page's allow list does not match", async ({
    page,
    authenticator,
  }) => {
    test.setTimeout(180_000);
    await keyAdded(page, who.elsewhere);
    await signedOutHere(page);
    const [held] = await authenticator.credentials();
    expect(held?.rpId).toBe("localhost");
    const before = await authenticator.signCount();

    await page.goto("http://other.localhost:8787/health");
    const asked = (rpId: string) =>
      page.evaluate(async (id) => {
        try {
          await navigator.credentials.get({
            publicKey: {
              challenge: new Uint8Array(32),
              rpId: id,
              userVerification: "required",
              timeout: 4_000,
            },
          });
          return "offered";
        } catch (cause) {
          return (cause as Error).name;
        }
      }, rpId);
    expect(await asked("other.localhost")).toBe("NotAllowedError");
    expect(await asked("localhost")).toBe("SecurityError");

    await page.goto("http://other.localhost:8787/");
    await view(page, "methods").locator("[data-method='passkey']").click();
    await expect(page.getByText(/is invalid for this domain/u)).toBeVisible({
      timeout: 20_000,
    });
    expect(await authenticator.signCount()).toBe(before);
    expect(
      (await (await page.request.get(`${PROVIDER}/api/session`)).json()) as {
        authenticated: boolean;
      },
    ).toEqual({ authenticated: false });
  });
});
