import { execSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, type Page } from "@playwright/test";
import { deriveAuthVerifier, initCrypto, sha256Base64Url } from "@pawl/crypto";

import {
  confirmByCode,
  goKey,
  openSection,
  PROBE_PASSWORD,
  PROVIDER,
  signIn,
  skipOffer,
  stamp,
  view,
  type PassAccount,
} from "../pass-account";

const worker = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
  "..",
  "worker",
);

const SALT = "AAECAwQFBgcICQoLDA0ODw";

export type Role = "USER" | "ADMIN";

export type Provider = "google" | "github";

export interface Person extends PassAccount {
  role: Role;
  subject: string;
  linked: Provider[];
}

let credential: Promise<string> | undefined;

function verifierHash(): Promise<string> {
  credential ??= (async () => {
    const wasm = createRequire(import.meta.url).resolve(
      "@pawl/crypto/pkg/crypto_bg.wasm",
    );
    await initCrypto(readFileSync(wasm));
    return sha256Base64Url(await deriveAuthVerifier(PROBE_PASSWORD, SALT));
  })();
  return credential;
}

export function person(
  label: string,
  options: { role?: Role; linked?: Provider[] } = {},
): Person {
  const mark = stamp();
  return {
    user: `${label.slice(0, 20 - mark.length)}${mark}`,
    email: `${label}-${mark}@example.com`,
    role: options.role ?? "USER",
    subject: String(parseInt(mark, 36)),
    linked: options.linked ?? [],
  };
}

function quoted(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

export function sqlBatch(statements: string[]): void {
  const scratch = mkdtempSync(path.join(tmpdir(), "pawl-e2e-"));
  const file = path.join(scratch, "batch.sql");
  writeFileSync(file, `${statements.join(";\n")};\n`);
  try {
    execSync(
      `pnpm exec wrangler d1 execute local-pawl --local --file "${file}"`,
      { cwd: worker, stdio: "pipe" },
    );
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

export async function seed(people: Person[]): Promise<void> {
  const hash = await verifierHash();
  const statements = ["DELETE FROM rate_hits", "DELETE FROM otp_failures"];
  for (const each of people) {
    const id = crypto.randomUUID();
    statements.push(
      `INSERT INTO users (id, email, role, email_verified_at, username) VALUES (${quoted(id)}, ${quoted(each.email)}, ${quoted(each.role)}, datetime('now'), ${quoted(each.user)})`,
      `INSERT INTO passwords (user_id, kdf_salt, verifier_hash) VALUES (${quoted(id)}, ${quoted(SALT)}, ${quoted(hash)})`,
      ...each.linked.map(
        (link) =>
          `INSERT INTO identities (id, user_id, provider, provider_subject) VALUES (${quoted(crypto.randomUUID())}, ${quoted(id)}, ${quoted(link)}, ${quoted(each.subject)})`,
      ),
    );
  }
  sqlBatch(statements);
}

export async function passwordHere(
  page: Page,
  who: PassAccount,
): Promise<void> {
  await skipOffer(page);
  await expect(view(page, "methods")).toBeVisible({ timeout: 20_000 });
  await view(page, "methods").locator("[data-method='password']").click();
  const form = view(page, "password");
  await form.locator('input[name="email"]').fill(who.email);
  await form.locator('input[name="password"]').fill(PROBE_PASSWORD);
  await goKey(page).click();
}

export async function keyAdded(page: Page, who: PassAccount): Promise<void> {
  await signIn(page, who);
  await openSection(page, "Security");
  await confirmByCode(page, who, () =>
    view(page, "security")
      .getByRole("button", { name: "Add a passkey" })
      .click(),
  );
  await expect(view(page, "security").getByText("Passkey added.")).toBeVisible({
    timeout: 20_000,
  });
}

export async function signedOutHere(page: Page): Promise<void> {
  await page.evaluate(() =>
    fetch("/api/logout", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
      credentials: "include",
    }),
  );
}

type LinkPurpose = "EMAIL" | "PASSWORD_RESET";

export function linkFor(who: PassAccount, purpose: LinkPurpose): string {
  const token = randomBytes(24).toString("base64url");
  const hash = createHash("sha256").update(token).digest("base64url");
  sqlBatch([
    `UPDATE verification_tokens SET token_hash = ${quoted(hash)} WHERE purpose = ${quoted(purpose)} AND consumed_at IS NULL AND user_id = (SELECT id FROM users WHERE lower(email) = lower(${quoted(who.email)}))`,
  ]);
  const path = purpose === "EMAIL" ? "verify" : "reset";
  return `${PROVIDER}/${path}?token=${token}`;
}

export function confirmationLapsed(who: PassAccount): void {
  sqlBatch([
    `UPDATE sessions SET confirmed_at = NULL, confirmed_by = NULL WHERE user_id = (SELECT id FROM users WHERE lower(email) = lower(${quoted(who.email)}))`,
  ]);
}

export async function freshCheck(page: Page, section: string): Promise<void> {
  const back = encodeURIComponent(`${PROVIDER}/key/${section}`);
  await page.goto(`${PROVIDER}/challenge?scope=fresh&returnTo=${back}`);
  await expect(view(page, section)).toBeVisible({ timeout: 30_000 });
}
