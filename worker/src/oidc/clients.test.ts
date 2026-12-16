import { describe, expect, it } from "vitest";

import type { Env } from "../env";
import { hashToken } from "../lib/crypto";
import {
  accessAllows,
  passkeyMet,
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
  access: "everyone",
  allowedEmails: [],
  requirePasskey: false,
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
        access: "everyone",
        allowed_emails: "[]",
        require_passkey: 0,
      }),
      client.id,
    );
    expect(found).toEqual(client);
  });

  it("reads the rule and the list", async () => {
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
        access: "listed",
        allowed_emails: '["ana@product.test","@team.test"]',
      }),
      client.id,
    );
    expect(found).toMatchObject({
      access: "listed",
      allowedEmails: ["ana@product.test", "@team.test"],
    });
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
        access: "everyone",
        allowed_emails: "[]",
        require_passkey: 0,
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

describe("accessAllows", () => {
  type Rule = Pick<OidcClient, "access" | "allowedEmails">;
  const listed: Rule = {
    access: "listed",
    allowedEmails: ["ana@product.test", "@kleavox.xyz"],
  };
  const person = (email: string, verified = true, role = "USER") => ({
    email,
    verified,
    role,
  });

  it("lets anyone in under everyone, verified or not", () => {
    const open: Rule = { access: "everyone", allowedEmails: [] };
    expect(accessAllows(open, person("a@x.test"))).toBe(true);
    expect(accessAllows(open, person("a@x.test", false))).toBe(true);
    expect(accessAllows(open, person("a@x.test", true, "ADMIN"))).toBe(true);
  });

  it("lets in only an ADMIN under owner, whatever the address", () => {
    const only: Rule = { access: "owner", allowedEmails: [] };
    expect(accessAllows(only, person("a@x.test", true, "ADMIN"))).toBe(true);
    expect(accessAllows(only, person("a@x.test", false, "ADMIN"))).toBe(true);
    expect(accessAllows(only, person("a@x.test", true, "USER"))).toBe(false);
    expect(accessAllows(only, person("a@x.test", true, "admin"))).toBe(false);
    expect(accessAllows(only, person("a@x.test", true, ""))).toBe(false);
  });

  it("lets in a verified exact address, and a verified address at a listed domain", () => {
    expect(accessAllows(listed, person("ana@product.test"))).toBe(true);
    expect(accessAllows(listed, person("anyone@kleavox.xyz"))).toBe(true);
    expect(accessAllows(listed, person("bo@product.test"))).toBe(false);
    expect(accessAllows(listed, person("ana@other.test"))).toBe(false);
  });

  it("matches a domain exactly, never a subdomain or a longer name", () => {
    expect(accessAllows(listed, person("a@sub.kleavox.xyz"))).toBe(false);
    expect(accessAllows(listed, person("a@kleavox.xyz.evil.test"))).toBe(false);
    expect(accessAllows(listed, person("a@evilkleavox.xyz"))).toBe(false);
    expect(accessAllows(listed, person("a@b@kleavox.xyz"))).toBe(true);
    expect(accessAllows(listed, person("kleavox.xyz"))).toBe(false);
    expect(accessAllows(listed, person(""))).toBe(false);
  });

  it("never lets in an unverified address, even one that equals an entry", () => {
    expect(accessAllows(listed, person("ana@product.test", false))).toBe(false);
    expect(accessAllows(listed, person("anyone@kleavox.xyz", false))).toBe(
      false,
    );
  });

  it("ignores the case of the person's address", () => {
    expect(accessAllows(listed, person("Ana@Product.TEST"))).toBe(true);
    expect(accessAllows(listed, person("ANYONE@KLEAVOX.XYZ"))).toBe(true);
  });

  it("does not fold a letter that only looks like one", () => {
    expect(
      accessAllows(listed, person("ana@product.test".replace("a", "\u0430"))),
    ).toBe(false);
    const kelvin: Rule = { access: "listed", allowedEmails: ["kim@x.test"] };
    expect(accessAllows(kelvin, person("\u212Aim@x.test"))).toBe(false);
  });

  it("lets nobody in under a listed rule with no entries", () => {
    const empty: Rule = { access: "listed", allowedEmails: [] };
    expect(accessAllows(empty, person("a@x.test", true, "ADMIN"))).toBe(false);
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

describe("passkeyMet", () => {
  it("asks nothing of a session when the app does not require a passkey", () => {
    for (const proved of ["passkey", "code", "password", null]) {
      expect(passkeyMet({ requirePasskey: false }, proved)).toBe(true);
    }
  });

  it("lets in only a session confirmed by a passkey when the app requires one", () => {
    expect(passkeyMet({ requirePasskey: true }, "passkey")).toBe(true);
    for (const proved of ["code", "password", "google", "github", null]) {
      expect(passkeyMet({ requirePasskey: true }, proved)).toBe(false);
    }
  });
});
