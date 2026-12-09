import { type Browser, type BrowserContext } from "@playwright/test";

import {
  PROVIDER,
  RELYING_PARTY,
  signIn,
  type PassAccount,
} from "../pass-account";
import { sqlBatch } from "./accounts";

export type Storage = Awaited<ReturnType<BrowserContext["storageState"]>>;

export const BROKEN_CLIENT = "broken-client";

export const OUTSIDE_LOGIN = `${RELYING_PARTY}/outside/login`;

const CHALLENGE = "a".repeat(43);

export function breakClient(): void {
  sqlBatch([
    `DELETE FROM oauth_clients WHERE id = '${BROKEN_CLIENT}'`,
    `INSERT INTO oauth_clients (id, name, redirect_uris, allowed_scopes, confidential, trust, sector, approved_at) VALUES ('${BROKEN_CLIENT}', 'Broken', '{', '["openid"]', 1, 'outside', 'broken.test', datetime('now'))`,
  ]);
}

export function mendClient(): void {
  sqlBatch([`DELETE FROM oauth_clients WHERE id = '${BROKEN_CLIENT}'`]);
}

export const FAULT = `/oauth/authorize?client_id=${BROKEN_CLIENT}&redirect_uri=${encodeURIComponent(`${RELYING_PARTY}/callback`)}&response_type=code&scope=openid&state=s&code_challenge=${CHALLENGE}&code_challenge_method=S256`;

export const BAD = `/oauth/authorize?client_id=nobody&redirect_uri=${encodeURIComponent("http://127.0.0.1:9/x")}`;

export async function stateOf(
  browser: Browser,
  who: PassAccount,
): Promise<Storage> {
  const context = await browser.newContext();
  try {
    await signIn(await context.newPage(), who);
    return await context.storageState();
  } finally {
    await context.close();
  }
}

export async function consentAddress(
  browser: Browser,
  state: Storage,
): Promise<string> {
  const context = await browser.newContext({ storageState: state });
  try {
    const page = await context.newPage();
    await page.goto(OUTSIDE_LOGIN);
    await page.waitForURL(/\/oauth\/authorize\?/u);
    return page.url().slice(PROVIDER.length);
  } finally {
    await context.close();
  }
}
