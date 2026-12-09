import {
  expect,
  type APIRequestContext,
  type BrowserContext,
  type Locator,
  type Page,
  type Request,
} from "@playwright/test";

import {
  PROVIDER,
  RELYING_PARTY,
  signIn,
  type PassAccount,
} from "../pass-account";

export interface Arrival {
  user: string;
  sub: string;
  aud: string;
  sid: string;
  iss: string;
  nonce: string;
  email: string;
  role: string;
  refresh: string;
  idToken: string;
  accessToken: string;
  accessSid: string;
  authTime: number;
}

export interface LogoutRecord {
  valid: boolean;
  reason: string | null;
  receivedAt: string;
  header: { typ?: string; alg?: string; kid?: string } | null;
  claims: {
    iss?: string;
    aud?: string;
    sub?: string;
    sid?: string;
    jti?: string;
    nonce?: string;
    events?: Record<string, unknown>;
  };
}

export const BACKCHANNEL_EVENT =
  "http://schemas.openid.net/event/backchannel-logout";

export function signedInAs(page: Page, user: string): Locator {
  return page.getByRole("heading", { name: `signed in as ${user}` });
}

export function guestError(page: Page): Locator {
  return page.locator("[data-error]");
}

async function field(page: Page, name: string): Promise<string> {
  return (await page.locator(`[data-${name}]`).first().textContent()) ?? "";
}

export async function arrival(page: Page, user: string): Promise<Arrival> {
  await expect(signedInAs(page, user)).toBeVisible({ timeout: 20_000 });
  return {
    user,
    sub: await field(page, "sub"),
    aud: await field(page, "aud"),
    sid: await field(page, "sid"),
    iss: await field(page, "iss"),
    nonce: await field(page, "nonce"),
    email: await field(page, "email"),
    role: await field(page, "role"),
    refresh: await field(page, "refresh"),
    idToken: await field(page, "id-token"),
    accessToken: await field(page, "access-token"),
    accessSid: await field(page, "access-sid"),
    authTime: Number(await field(page, "auth-time")),
  };
}

export async function arrivedAt(
  page: Page,
  who: PassAccount,
): Promise<Arrival> {
  await signIn(page, who);
  await page.goto(`${RELYING_PARTY}/login`);
  return arrival(page, who.user);
}

export async function discovery(
  request: APIRequestContext,
): Promise<Record<string, string>> {
  const found = await request.get(
    `${PROVIDER}/.well-known/openid-configuration`,
  );
  expect(found.status()).toBe(200);
  return (await found.json()) as Record<string, string>;
}

export async function logoutRecords(
  request: APIRequestContext,
): Promise<LogoutRecord[]> {
  const listed = await request.get(`${RELYING_PARTY}/fixture/logout-tokens`, {
    maxRetries: 3,
  });
  expect(listed.status()).toBe(200);
  return (await listed.json()) as LogoutRecord[];
}

export async function logoutFor(
  request: APIRequestContext,
  sid: string,
): Promise<LogoutRecord> {
  let found: LogoutRecord | undefined;
  await expect
    .poll(
      async () => {
        found = (await logoutRecords(request)).find(
          (record) => record.claims.sid === sid,
        );
        return found !== undefined;
      },
      {
        message: `a back-channel logout token for sid ${sid}`,
        timeout: 20_000,
        intervals: [250],
      },
    )
    .toBe(true);
  return found!;
}

const ABSENCE_MS = 3_000;
const ABSENCE_POLL_MS = 250;

export async function noLogoutFor(
  request: APIRequestContext,
  sid: string,
): Promise<void> {
  const until = Date.now() + ABSENCE_MS;
  for (;;) {
    expect(
      (await logoutRecords(request)).filter(
        (record) => record.claims.sid === sid,
      ),
      `no back-channel logout token for sid ${sid}`,
    ).toEqual([]);
    if (Date.now() >= until) return;
    await new Promise((settled) => setTimeout(settled, ABSENCE_POLL_MS));
  }
}

export function documentsFrom(
  page: Page,
  origin: string,
): { url: string; status: number }[] {
  const seen: { url: string; status: number }[] = [];
  page.on("response", (response) => {
    if (
      response.request().resourceType() === "document" &&
      response.url().startsWith(origin)
    ) {
      seen.push({ url: response.url(), status: response.status() });
    }
  });
  return seen;
}

export function chainOf(request: Request): string[] {
  const chain: string[] = [];
  for (
    let step: Request | null = request;
    step !== null;
    step = step.redirectedFrom()
  ) {
    chain.unshift(step.url());
  }
  return chain;
}

export interface Profile {
  subject: string;
  email: string;
  name: string;
}

export async function fakeProvider(
  context: BrowserContext,
  provider: "google" | "github",
  profile: Profile,
): Promise<URL[]> {
  const code = Buffer.from(
    JSON.stringify(
      provider === "google"
        ? {
            sub: profile.subject,
            email: profile.email,
            email_verified: true,
            name: profile.name,
          }
        : {
            id: Number(profile.subject),
            login: profile.name,
            name: profile.name,
            email: profile.email,
          },
    ),
  ).toString("base64url");
  const sentAway: URL[] = [];
  await context.route(
    (url) =>
      url.origin === PROVIDER && url.pathname === `/api/oauth/${provider}`,
    async (route) => {
      const answered = await route.fetch({ maxRedirects: 0 });
      const away = new URL(answered.headers().location ?? "");
      sentAway.push(away);
      const back = new URL(away.searchParams.get("redirect_uri") ?? "");
      back.searchParams.set("code", code);
      back.searchParams.set("state", away.searchParams.get("state") ?? "");
      await route.fulfill({
        response: answered,
        headers: { ...answered.headers(), location: back.toString() },
      });
    },
  );
  return sentAway;
}
