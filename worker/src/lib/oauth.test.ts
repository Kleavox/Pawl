import { afterEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { migratedDb } from "../oidc/db.testkit";
import { hashToken } from "./crypto";
import { beginOAuth, finishOAuth, safeReturnTo } from "./oauth";

const env = {
  PUBLIC_ORIGIN: "https://pawl.product.test",
  ROOT_DOMAIN: "product.test",
} as Env;

function oauthEnv() {
  const db = migratedDb();
  return {
    db,
    env: {
      PUBLIC_ORIGIN: "https://pawl.product.test",
      ROOT_DOMAIN: "product.test",
      GOOGLE_CLIENT_ID: "id",
      GOOGLE_CLIENT_SECRET: "secret",
      DB: db.DB,
    } as unknown as Env,
  };
}

describe("OAuth return destinations", () => {
  it("keeps an authorization request or a page of the key on this origin", () => {
    expect(
      safeReturnTo("https://pawl.product.test/oauth/authorize?a=1", env),
    ).toBe("https://pawl.product.test/oauth/authorize?a=1");
    expect(safeReturnTo("/key/devices", env)).toBe(
      "https://pawl.product.test/key/devices",
    );
  });

  it("returns a guest to the page that sent them through the human check, with the token or state its query carries", () => {
    for (const page of ["/reset", "/verify", "/welcome", "/link-oauth"]) {
      const expected = `https://pawl.product.test${page}`;
      expect(safeReturnTo(page, env), page).toBe(expected);
      expect(safeReturnTo(`${expected}?token=abc&x=1`, env), page).toBe(
        `${expected}?token=abc&x=1`,
      );
      expect(safeReturnTo(`${page}?token=abc`, env), page).toBe(
        `${expected}?token=abc`,
      );
      expect(safeReturnTo(`${expected}?token=abc#fragment`, env), page).toBe(
        `${expected}?token=abc`,
      );
      expect(safeReturnTo(`${expected}#fragment`, env), page).toBe(expected);
      expect(safeReturnTo(`https://link.product.test${page}`, env), page).toBe(
        env.PUBLIC_ORIGIN,
      );
    }
  });

  it("accepts only those exact pages, never one near them or the check itself", () => {
    for (const value of [
      "/reset/",
      "/reset/x",
      "/resets",
      "/Reset",
      "/verify.html",
      "/welcome/..//x",
      "/link-oauth/x",
      "/%72eset",
      "/reset%2F",
      "/challenge",
      "/challenge?scope=fresh",
      "/api/challenge",
      "//reset",
      "//attacker.example/reset",
      "/\reset",
    ]) {
      expect(safeReturnTo(value, env), value).toBe(env.PUBLIC_ORIGIN);
    }
  });

  it("keeps the local origin's own port", () => {
    const local = { PUBLIC_ORIGIN: "http://localhost:8787" } as Env;
    expect(safeReturnTo("http://localhost:8787/oauth/authorize", local)).toBe(
      "http://localhost:8787/oauth/authorize",
    );
    expect(safeReturnTo("http://localhost:8788/oauth/authorize", local)).toBe(
      local.PUBLIC_ORIGIN,
    );
  });

  it("sends a sibling subdomain or the root domain home, as it once did not", () => {
    for (const value of [
      "https://link.product.test/files",
      "https://product.test/account",
      "https://link.product.test/oauth/authorize",
    ]) {
      expect(safeReturnTo(value, env), value).toBe(env.PUBLIC_ORIGIN);
    }
  });

  it("sends an external, insecure or disguised destination home", () => {
    for (const value of [
      "https://product.test.attacker.example",
      "https://attacker.example/oauth/x",
      "https://pawl.product.test.attacker.example/oauth/x",
      "http://pawl.product.test/oauth/x",
      "//attacker.example/oauth/x",
      "/\\attacker.example",
      "/%2F%2Fattacker.example",
      "/oauth/../somewhere",
      "/somewhere",
      "javascript:alert(1)",
    ]) {
      expect(safeReturnTo(value, env), value).toBe(env.PUBLIC_ORIGIN);
    }
  });

  it("sends a missing or unreadable destination home", () => {
    expect(safeReturnTo(null, env)).toBe(env.PUBLIC_ORIGIN);
    expect(safeReturnTo("http://[", env)).toBe(env.PUBLIC_ORIGIN);
  });
});

describe("OAuth state cookie binding", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function begun() {
    const made = oauthEnv();
    const response = await beginOAuth(
      new Request("https://pawl.product.test/api/oauth/google"),
      made.env,
      "google",
    );
    const state = new URL(
      response.headers.get("location") ?? "",
    ).searchParams.get("state");
    return { ...made, response, state: state! };
  }

  it("binds the flow to a state cookie matching the URL state", async () => {
    const { response, state, db } = await begun();

    expect(response.status).toBe(302);
    expect(state).toBeTruthy();

    const cookie = response.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`__Secure-oauth=${state}`);
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Secure");
    expect(cookie).toContain("SameSite=Lax");
    expect(cookie).toContain("Path=/api/oauth");
    const rows = db.sqlite.prepare("SELECT key, value FROM ephemeral").all();
    expect(rows).toEqual([
      {
        key: `oauth:${await hashToken(state)}`,
        value: expect.stringContaining('"provider":"google"'),
      },
    ]);
  });

  it("rejects a callback with no state cookie before touching the store", async () => {
    const { env: finishEnv, db } = oauthEnv();
    const prepare = vi.spyOn(db.DB, "prepare");

    const result = await finishOAuth(
      new Request(
        "https://pawl.product.test/api/oauth/callback/google?state=abc&code=xyz",
      ),
      finishEnv,
      "google",
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("location")).toContain(
      "oauthError=oauth_state_expired",
    );
    expect(prepare).not.toHaveBeenCalled();
  });

  it("rejects a callback whose state cookie does not match", async () => {
    const { env: finishEnv, db } = oauthEnv();
    const prepare = vi.spyOn(db.DB, "prepare");

    const result = await finishOAuth(
      new Request(
        "https://pawl.product.test/api/oauth/callback/google?state=abc&code=xyz",
        { headers: { cookie: "__Secure-oauth=different" } },
      ),
      finishEnv,
      "google",
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("location")).toContain(
      "oauthError=oauth_state_expired",
    );
    expect(prepare).not.toHaveBeenCalled();
  });

  it("passes the cookie gate when state matches, then finds no state it did not store", async () => {
    const { env: finishEnv } = oauthEnv();

    const result = await finishOAuth(
      new Request(
        "https://pawl.product.test/api/oauth/callback/google?state=abc&code=xyz",
        { headers: { cookie: "__Secure-oauth=abc" } },
      ),
      finishEnv,
      "google",
    );

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).headers.get("location")).toContain(
      "oauthError=oauth_state_expired",
    );
  });

  it("uses a state once", async () => {
    const { env: finishEnv, state, db } = await begun();
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("offline"));
    const callback = () =>
      finishOAuth(
        new Request(
          `https://pawl.product.test/api/oauth/callback/google?state=${state}&code=xyz`,
          { headers: { cookie: `__Secure-oauth=${state}` } },
        ),
        finishEnv,
        "google",
      );

    const first = (await callback()) as Response;
    expect(first.headers.get("location")).toContain("oauthError=oauth_failed");
    expect(
      db.sqlite.prepare("SELECT COUNT(*) AS n FROM ephemeral").get(),
    ).toEqual({ n: 0 });

    const second = (await callback()) as Response;
    expect(second.headers.get("location")).toContain(
      "oauthError=oauth_state_expired",
    );
  });
});

describe("the email a GitHub sign-in brings", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function emailFrom(
    publicEmail: string | null,
    emails: Array<{ email: string; primary: boolean; verified: boolean }>,
  ) {
    const db = migratedDb();
    const githubEnv = {
      PUBLIC_ORIGIN: "https://pawl.product.test",
      ROOT_DOMAIN: "product.test",
      GITHUB_CLIENT_ID: "id",
      GITHUB_CLIENT_SECRET: "secret",
      DB: db.DB,
    } as unknown as Env;
    const begun = await beginOAuth(
      new Request("https://pawl.product.test/api/oauth/github"),
      githubEnv,
      "github",
    );
    const state = new URL(begun.headers.get("location") ?? "").searchParams.get(
      "state",
    );
    const answers: Record<string, unknown> = {
      "https://github.com/login/oauth/access_token": { access_token: "token" },
      "https://api.github.com/user": {
        id: 7,
        login: "ana",
        email: publicEmail,
      },
      "https://api.github.com/user/emails": emails,
    };
    vi.spyOn(globalThis, "fetch").mockImplementation(async (url) =>
      Response.json(answers[String(url)]),
    );
    const result = await finishOAuth(
      new Request(
        `https://pawl.product.test/api/oauth/callback/github?state=${state}&code=xyz`,
        { headers: { cookie: `__Secure-oauth=${state}` } },
      ),
      githubEnv,
      "github",
    );
    return result instanceof Response
      ? result.headers.get("location")
      : result.profile.email;
  }

  it("never takes the public address on its word: one GitHub has not verified fails", async () => {
    expect(
      await emailFrom("ana@product.test", [
        { email: "ana@product.test", primary: true, verified: false },
      ]),
    ).toContain("oauthError=oauth_failed");
  });

  it("keeps the public address when GitHub has verified it", async () => {
    expect(
      await emailFrom("Ana@Product.test", [
        { email: "main@product.test", primary: true, verified: true },
        { email: "ana@product.test", primary: false, verified: true },
      ]),
    ).toBe("ana@product.test");
  });

  it("takes the verified primary address when the public one is unverified or absent", async () => {
    const emails = [
      { email: "other@product.test", primary: false, verified: true },
      { email: "main@product.test", primary: true, verified: true },
      { email: "ana@product.test", primary: false, verified: false },
    ];
    expect(await emailFrom("ana@product.test", emails)).toBe(
      "main@product.test",
    );
    expect(await emailFrom(null, emails)).toBe("main@product.test");
  });
});
