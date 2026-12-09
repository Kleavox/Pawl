import { beforeEach, describe, expect, it } from "vitest";

import app from "../app";
import type { Env } from "../env";
import { hashToken } from "../lib/crypto";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";

const ORIGIN = "https://pawl.product.test";
const EMAIL = "ana@product.test";

let db: TestDb;
let env: Env;

const ctx = {
  waitUntil: () => undefined,
  passThroughOnException: () => undefined,
} as unknown as ExecutionContext;

function post(path: string, body: unknown, cookie?: string) {
  return app.request(
    new Request(`${ORIGIN}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: ORIGIN,
        "cf-connecting-ip": "203.0.113.9",
        ...(cookie ? { cookie } : {}),
      },
      body: JSON.stringify(body),
    }),
    undefined,
    env,
    ctx,
  );
}

async function throughTheCheck(sentFrom: string) {
  const response = await post("/api/challenge", {
    token: "passed",
    scope: "fresh",
    returnTo: `${ORIGIN}${sentFrom}`,
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { returnTo: string };
  const cookie = (response.headers.getSetCookie()[0] ?? "").split(";")[0]!;
  return { returnTo: new URL(body.returnTo), cookie };
}

async function seedToken(
  userId: string,
  purpose: "EMAIL" | "PASSWORD_RESET",
  raw: string,
) {
  db.sqlite
    .prepare(
      `INSERT INTO verification_tokens (id, user_id, purpose, token_hash, expires_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(
      crypto.randomUUID(),
      userId,
      purpose,
      await hashToken(raw),
      new Date(Date.now() + 600_000).toISOString(),
    );
}

beforeEach(() => {
  db = migratedDb();
  env = {
    ENVIRONMENT: "development",
    PUBLIC_ORIGIN: ORIGIN,
    ROOT_DOMAIN: "product.test",
    FROM_EMAIL: "Pawl <no-reply@product.test>",
    DB: db.DB,
    ASSETS: { fetch: async () => new Response("asset") },
  } as unknown as Env;
});

describe("a guest sent through the human check", () => {
  it("comes back to the verification page with the token, and can finish verifying", async () => {
    seedUser(db, { id: "u1", email: EMAIL, username: "ana", verified: false });
    await seedToken(
      "u1",
      "EMAIL",
      "verify-token-111111111111111111111111111111",
    );

    const back = await throughTheCheck(
      "/verify?token=verify-token-111111111111111111111111111111",
    );

    expect(back.returnTo.pathname).toBe("/verify");
    expect(back.returnTo.searchParams.get("token")).toBe(
      "verify-token-111111111111111111111111111111",
    );
    const verified = await post(
      "/api/verify-email",
      { token: back.returnTo.searchParams.get("token") },
      back.cookie,
    );
    expect(verified.status).toBe(200);
    expect(
      db.sqlite
        .prepare("SELECT email_verified_at FROM users WHERE id = 'u1'")
        .get(),
    ).toEqual({ email_verified_at: expect.any(String) });
  });

  it("comes back to the reset page with the token, and can finish resetting", async () => {
    seedUser(db, { id: "u1", email: EMAIL, username: "ana" });
    await seedToken(
      "u1",
      "PASSWORD_RESET",
      "reset-token-1111111111111111111111111111111",
    );

    const back = await throughTheCheck(
      "/reset?token=reset-token-1111111111111111111111111111111",
    );

    expect(back.returnTo.pathname).toBe("/reset");
    expect(back.returnTo.searchParams.get("token")).toBe(
      "reset-token-1111111111111111111111111111111",
    );
    const reset = await post(
      "/api/password/reset",
      {
        token: back.returnTo.searchParams.get("token"),
        credential: { salt: "s".repeat(22), authVerifier: "v".repeat(43) },
      },
      back.cookie,
    );
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ ok: true });
  });

  it("keeps the query of the link and welcome pages too", async () => {
    for (const page of [
      "/link-oauth?token=t-1",
      "/welcome?returnTo=%2Foauth%2Fauthorize%3Fx%3D1",
    ]) {
      const back = await throughTheCheck(page);
      expect(`${back.returnTo.pathname}${back.returnTo.search}`).toBe(page);
    }
  });

  it("is still sent home from any other page, whatever its query", async () => {
    for (const page of [
      "/challenge?scope=fresh",
      "/somewhere?token=abc",
      "/reset/x?token=abc",
    ]) {
      const back = await throughTheCheck(page);
      expect(back.returnTo.href, page).toBe(`${ORIGIN}/`);
    }
  });
});
