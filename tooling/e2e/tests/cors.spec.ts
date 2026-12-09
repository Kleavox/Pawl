import { expect, test } from "@playwright/test";

import { PROVIDER, RELYING_PARTY, signIn } from "./pass-account";
import { person, seed } from "./support/accounts";
import { signedInAs } from "./support/client";

const spa = person("spa");

const REFRESH = "grant_type=refresh_token&refresh_token=not-a-token";
const FORM = { "content-type": "application/x-www-form-urlencoded" };
const BASIC = `Basic ${Buffer.from("fixture-secret:fixture-secret-value").toString("base64")}`;

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed([spa]);
});

test("a browser app exchanges its own code at the token endpoint, and its server verifies what came back", async ({
  page,
}) => {
  await signIn(page, spa);
  const answers: { url: string; allowed: string | undefined }[] = [];
  page.on("response", (response) => {
    if (response.url() === `${PROVIDER}/oauth/token`) {
      answers.push({
        url: response.url(),
        allowed: response.headers()["access-control-allow-origin"],
      });
    }
  });
  await page.goto(`${RELYING_PARTY}/spa/login`);
  await expect(signedInAs(page, spa.user)).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('h1[data-via="browser"]')).toHaveCount(1);
  await expect(page.locator("[data-access]")).toHaveText("yes");
  expect(answers).toEqual([
    { url: `${PROVIDER}/oauth/token`, allowed: RELYING_PARTY },
  ]);
});

test("only a public client's registered origin is let in; a confidential client's answers carry no CORS header", async ({
  request,
}) => {
  const asked = (origin: string) => ({
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": "POST",
      "access-control-request-headers": "authorization",
    },
  });
  const registered = await request.fetch(
    `${PROVIDER}/oauth/token`,
    asked(RELYING_PARTY),
  );
  expect(registered.status()).toBe(204);
  expect(registered.headers()["access-control-allow-origin"]).toBe(
    RELYING_PARTY,
  );
  expect(registered.headers()["access-control-allow-methods"]).toBe("POST");
  const stranger = await request.fetch(
    `${PROVIDER}/oauth/token`,
    asked("http://127.0.0.1:9"),
  );
  expect(stranger.headers()["access-control-allow-origin"]).toBeUndefined();

  const post = (headers: Record<string, string>, body: string) =>
    request.post(`${PROVIDER}/oauth/token`, {
      headers: { ...FORM, origin: RELYING_PARTY, ...headers },
      data: body,
    });
  const open = await post({}, `${REFRESH}&client_id=fixture-outside`);
  expect(open.status()).toBe(400);
  expect(open.headers()["access-control-allow-origin"]).toBe(RELYING_PARTY);
  const closed = await post({ authorization: BASIC }, REFRESH);
  expect(closed.status()).toBe(400);
  expect(closed.headers()["access-control-allow-origin"]).toBeUndefined();
  expect(closed.headers().vary).toContain("Origin");
});

test("a page's own fetch reads a public client's answer and is refused a confidential client's", async ({
  page,
}) => {
  await page.goto(`${RELYING_PARTY}/`);
  const fetched = (headers: Record<string, string>, body: string) =>
    page.evaluate(
      async ({ url, headers: sent, body: text }) => {
        try {
          const response = await fetch(url, {
            method: "POST",
            headers: sent,
            body: text,
          });
          return { status: response.status };
        } catch (cause) {
          return { blocked: (cause as Error).name };
        }
      },
      {
        url: `${PROVIDER}/oauth/token`,
        headers: { ...FORM, ...headers },
        body,
      },
    );
  expect(await fetched({}, `${REFRESH}&client_id=fixture-outside`)).toEqual({
    status: 400,
  });
  expect(await fetched({ authorization: BASIC }, REFRESH)).toEqual({
    blocked: "TypeError",
  });
});
