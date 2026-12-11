import { describe, expect, it } from "vitest";

import type { Env } from "../env";
import { hashToken } from "../lib/crypto";
import {
  findClient,
  pkceExempt,
  postLogoutUriAllowed,
  redirectUriAllowed,
  verifyClientSecret,
  type OidcClient,
} from "./clients";

const client: OidcClient = {
  id: "docs-access",
  name: "Docs",
  redirectUris: ["https://team.cloudflareaccess.com/cdn-cgi/access/callback"],
  postLogoutRedirectUris: ["https://team.cloudflareaccess.com/goodbye"],
  allowedScopes: ["openid", "email", "profile"],
  confidential: true,
  firstParty: false,
  sector: "cloudflareaccess.com",
  pkceExemptUntil: null,
};

const registered = client.redirectUris[0] ?? "";

function dbReturning(row: Record<string, unknown> | null): Env {
  const seen: string[] = [];
  return {
    DB: {
      prepare: (sql: string) => {
        seen.push(sql);
        return {
          bind: () => ({ first: async () => row }),
        };
      },
    },
  } as unknown as Env;
}

describe("redirectUriAllowed", () => {
  it("accepts the registered value", () => {
    expect(redirectUriAllowed(client, registered)).toBe(true);
  });

  it("rejects a prefix of the registered value", () => {
    expect(
      redirectUriAllowed(
        client,
        "https://team.cloudflareaccess.com/cdn-cgi/access",
      ),
    ).toBe(false);
  });

  it("rejects an extended value", () => {
    expect(redirectUriAllowed(client, `${registered}/../../evil`)).toBe(false);
  });

  it("rejects a different host that merely contains the registered one", () => {
    expect(
      redirectUriAllowed(
        client,
        "https://team.cloudflareaccess.com.evil.test/cdn-cgi/access/callback",
      ),
    ).toBe(false);
  });

  it("rejects an empty value", () => {
    expect(redirectUriAllowed(client, "")).toBe(false);
  });
});

describe("postLogoutUriAllowed", () => {
  const bye = client.postLogoutRedirectUris[0] ?? "";

  it("accepts a registered address and only that", () => {
    expect(postLogoutUriAllowed(client, bye)).toBe(true);
    for (const near of [
      `${bye}/`,
      `${bye}?a=1`,
      `${bye}#x`,
      bye.toUpperCase(),
      registered,
      "",
    ]) {
      expect(postLogoutUriAllowed(client, near), near).toBe(false);
    }
  });

  it("accepts nothing from a client that registered none", () => {
    expect(
      postLogoutUriAllowed({ ...client, postLogoutRedirectUris: [] }, bye),
    ).toBe(false);
  });
});

describe("findClient", () => {
  it("reads the registered row into a client", async () => {
    const found = await findClient(
      dbReturning({
        id: client.id,
        name: client.name,
        redirect_uris: JSON.stringify(client.redirectUris),
        post_logout_redirect_uris: JSON.stringify(
          client.postLogoutRedirectUris,
        ),
        allowed_scopes: JSON.stringify(client.allowedScopes),
        confidential: 1,
        trust: "outside",
        sector: client.sector,
        pkce_exempt_until: null,
      }),
      client.id,
    );
    expect(found).toEqual(client);
  });

  it("reads the end of a test-suite client's exemption", async () => {
    const found = await findClient(
      dbReturning({
        id: client.id,
        name: client.name,
        redirect_uris: JSON.stringify(client.redirectUris),
        post_logout_redirect_uris: JSON.stringify(
          client.postLogoutRedirectUris,
        ),
        allowed_scopes: JSON.stringify(client.allowedScopes),
        confidential: 1,
        trust: "outside",
        sector: client.sector,
        pkce_exempt_until: "2026-12-18T10:20:30.000Z",
      }),
      client.id,
    );
    expect(found?.pkceExemptUntil).toBe("2026-12-18T10:20:30.000Z");
  });

  it("answers null for a client it cannot serve", async () => {
    expect(await findClient(dbReturning(null), "unknown")).toBeNull();
  });
});

describe("pkceExempt", () => {
  const until = Date.parse("2026-12-18T10:20:30.000Z");
  const exemptUntil = (pkceExemptUntil: string | null) => ({
    ...client,
    pkceExemptUntil,
  });

  it("is true only while the end is still ahead", () => {
    const marked = exemptUntil("2026-12-18T10:20:30.000Z");
    expect(pkceExempt(marked, until - 1)).toBe(true);
    expect(pkceExempt(marked, until)).toBe(false);
    expect(pkceExempt(marked, until + 1)).toBe(false);
  });

  it("is false for a first-party or a public client even with a mark ahead", () => {
    const ahead = "2026-12-18T10:20:30.000Z";
    const marked = exemptUntil(ahead);
    expect(pkceExempt(marked, until - 1)).toBe(true);
    expect(pkceExempt({ ...marked, firstParty: true }, until - 1)).toBe(false);
    expect(pkceExempt({ ...marked, confidential: false }, until - 1)).toBe(
      false,
    );
    expect(
      pkceExempt({ ...marked, confidential: false, firstParty: true }, 0),
    ).toBe(false);
  });

  it("is false with no mark or a mark that does not parse", () => {
    expect(pkceExempt(exemptUntil(null), 0)).toBe(false);
    expect(pkceExempt(exemptUntil("later"), 0)).toBe(false);
    expect(pkceExempt(exemptUntil(""), 0)).toBe(false);
  });
});

describe("verifyClientSecret", () => {
  it("accepts the secret whose hash is stored", async () => {
    const env = dbReturning({ secret_hash: await hashToken("s3cret") });
    expect(await verifyClientSecret(env, client.id, "s3cret")).toBe(true);
  });

  it("rejects any other secret", async () => {
    const env = dbReturning({ secret_hash: await hashToken("s3cret") });
    expect(await verifyClientSecret(env, client.id, "guess")).toBe(false);
  });

  it("rejects every secret for a client that has none", async () => {
    const env = dbReturning({ secret_hash: null });
    expect(await verifyClientSecret(env, client.id, "")).toBe(false);
  });
});
