import { createHash, randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";

import {
  confirmByCode,
  freshAccount,
  goKey,
  openSection,
  PROVIDER,
  RELYING_PARTY,
  signIn,
  view,
} from "./pass-account";

const ADDRESS = `${RELYING_PARTY}/registered`;
const RETURN = `${ADDRESS}/callback`;

function claimsOf(token: string): Record<string, unknown> {
  return JSON.parse(
    Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"),
  ) as Record<string, unknown>;
}

test("an owner registers an app, and the secret shown once signs that app's people in", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const owner = await freshAccount(page, "probeowner", "ADMIN");
  await signIn(page, owner);

  await openSection(page, "Registry");
  await view(page, "registry")
    .getByRole("button", { name: "Register an app" })
    .click();
  await view(page, "registry-name").getByLabel("Name").fill("Registered");
  await view(page, "registry-name").getByLabel("Address").fill(ADDRESS);
  await goKey(page).click();
  await expect(view(page, "registry-trust")).toBeVisible();
  await goKey(page).click();
  const back = view(page, "registry-return").getByLabel("Return address", {
    exact: true,
  });
  await expect(back).toHaveValue(`${ADDRESS}/auth/callback`);
  await back.fill(RETURN);
  await goKey(page).click();
  await expect(view(page, "registry-more")).toBeVisible();
  await goKey(page).click();
  await expect(view(page, "registry-access")).toBeVisible();
  await goKey(page).click();
  await expect(view(page, "registry-who")).toBeVisible();
  await confirmByCode(page, owner, () => goKey(page).click());
  const shown = view(page, "registry-secret");
  await expect(shown).toBeVisible({ timeout: 20_000 });
  const [clientId, secret] = await shown.locator("dd span").allTextContents();
  expect(clientId).toMatch(/^[a-z2-7]{12}$/u);
  expect(secret?.length).toBeGreaterThan(30);

  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const authorize = new URL(`${PROVIDER}/oauth/authorize`);
  for (const [name, value] of Object.entries({
    client_id: clientId!,
    redirect_uri: RETURN,
    response_type: "code",
    scope: "openid email profile",
    state: "registered-state",
    nonce: "registered-nonce",
    code_challenge: challenge,
    code_challenge_method: "S256",
  })) {
    authorize.searchParams.set(name, value);
  }
  page.once("dialog", (dialog) => void dialog.accept());
  await page.goto(authorize.toString());
  await expect(
    page.getByRole("heading", { name: "Registered wants to know you." }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Allow" }).click();
  await expect(page).toHaveURL(new RegExp(`^${RETURN}\\?`, "u"));
  const returned = new URL(page.url());
  expect(returned.searchParams.get("state")).toBe("registered-state");
  expect(returned.searchParams.get("iss")).toBe(PROVIDER);

  const exchange = (password: string) =>
    page.request.post(`${PROVIDER}/oauth/token`, {
      headers: {
        authorization: `Basic ${Buffer.from(`${clientId}:${password}`).toString("base64")}`,
      },
      form: {
        grant_type: "authorization_code",
        code: returned.searchParams.get("code")!,
        redirect_uri: RETURN,
        code_verifier: verifier,
      },
    });
  const wrong = await exchange("not-the-secret");
  expect(wrong.status()).toBe(401);
  const right = await exchange(secret!);
  expect(right.status()).toBe(200);
  const body = (await right.json()) as {
    id_token: string;
    refresh_token?: string;
  };
  const claims = claimsOf(body.id_token);
  expect(claims.aud).toBe(clientId);
  expect(claims.iss).toBe(PROVIDER);
  expect(claims.nonce).toBe("registered-nonce");
  expect(claims.email).toBe(owner.email);
  expect(typeof claims.sid).toBe("string");
  expect(body.refresh_token).toBeTruthy();
});
