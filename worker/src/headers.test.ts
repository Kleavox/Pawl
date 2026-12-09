import { Hono } from "hono";
import { describe, expect, it } from "vitest";

import { ownHeaders } from "./headers";

function app() {
  const served = new Hono();
  served.use("*", ownHeaders({ referrerPolicy: "same-origin" }));
  served.get(
    "/page",
    () =>
      new Response("<p>page</p>", {
        headers: {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "public, max-age=0, must-revalidate",
        },
      }),
  );
  served.get("/bare", (context) => context.html("<p>bare</p>"));
  served.get(
    "/kept",
    () =>
      new Response("<p>kept</p>", {
        headers: {
          "content-type": "text/html",
          "cache-control": "no-store, no-transform",
          "content-security-policy": "default-src 'none'",
        },
      }),
  );
  served.get(
    "/hashed",
    () =>
      new Response("<p>hashed</p>", {
        headers: {
          "content-type": "text/html",
          "content-security-policy":
            "default-src 'self'; script-src 'self' 'sha256-abc'; connect-src 'self' https://pawl.example.test",
        },
      }),
  );
  served.get(
    "/public",
    () =>
      new Response("{}", {
        headers: {
          "content-type": "application/json",
          "access-control-allow-origin": "*",
          "cross-origin-resource-policy": "cross-origin",
        },
      }),
  );
  served.get(
    "/framed",
    () =>
      new Response("<p>framed</p>", {
        headers: {
          "content-type": "text/html",
          "content-security-policy":
            "default-src 'none'; frame-ancestors https://other.example.test",
        },
      }),
  );
  served.get("/json", (context) => context.json({ ok: true }));
  served.get("/moved", (context) => context.redirect("/page", 302));
  served.get("/same", () => new Response(null, { status: 304 }));
  return served;
}

const SAFE = {
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
  "referrer-policy": "same-origin",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "x-clacks-overhead": "GNU Terry Pratchett",
  "cross-origin-opener-policy": "same-origin",
  "cross-origin-resource-policy": "same-origin",
};

function safe(response: Response): Record<string, string | null> {
  return Object.fromEntries(
    Object.keys(SAFE).map((name) => [name, response.headers.get(name)]),
  );
}

describe("Pawl's own answers", () => {
  it("send the safe headers on a page and leave its caching to the edge's compression", async () => {
    const response = await app().request("/page");
    expect(safe(response)).toEqual(SAFE);
    expect(response.headers.get("cache-control")).toBe(
      "public, max-age=0, must-revalidate",
    );
    expect(await response.text()).toBe("<p>page</p>");
  });

  it("give a page without a policy none, so a consent form may still redirect to its app", async () => {
    const response = await app().request("/page");
    expect(response.headers.get("content-security-policy")).toBeNull();
  });

  it("add a fresh nonce to a page's own script list, keeping its hashes and its connections", async () => {
    const first = (await app().request("/hashed")).headers.get(
      "content-security-policy",
    )!;
    const second = (await app().request("/hashed")).headers.get(
      "content-security-policy",
    )!;
    const nonce = (policy: string) =>
      /'nonce-([A-Za-z0-9+/]{22}==)'/u.exec(policy)?.[1];
    expect(nonce(first)).toBeDefined();
    expect(nonce(first)).not.toBe(nonce(second));
    expect(first.replace(/'nonce-[^']+'/u, "'nonce-N'")).toBe(
      "default-src 'self'; script-src 'self' 'sha256-abc' 'nonce-N'; connect-src 'self' https://pawl.example.test; frame-ancestors 'none'",
    );
  });

  it("add no caching rule to a page that named none", async () => {
    const response = await app().request("/bare");
    expect(response.headers.get("cache-control")).toBeNull();
  });

  it("keep a page's own policy, opening it only to its own scripts and a nonce", async () => {
    const response = await app().request("/kept");
    expect(response.headers.get("cache-control")).toBe(
      "no-store, no-transform",
    );
    expect(
      response.headers
        .get("content-security-policy")!
        .replace(/'nonce-[^']+'/u, "'nonce-N'"),
    ).toBe(
      "default-src 'none'; script-src 'self' 'nonce-N'; connect-src 'self'; frame-ancestors 'none'",
    );
  });

  it("let no policy name another framer, adding the ban where a policy has none and replacing a wider one", async () => {
    const strip = (policy: string) =>
      policy.replace(/'nonce-[^']+'/u, "'nonce-N'");
    const added = await app().request("/hashed");
    expect(strip(added.headers.get("content-security-policy")!)).toBe(
      "default-src 'self'; script-src 'self' 'sha256-abc' 'nonce-N'; connect-src 'self' https://pawl.example.test; frame-ancestors 'none'",
    );
    const replaced = await app().request("/framed");
    expect(strip(replaced.headers.get("content-security-policy")!)).toBe(
      "default-src 'none'; frame-ancestors 'none'; script-src 'self' 'nonce-N'; connect-src 'self'",
    );
  });

  it("keep a cross-origin resource policy a public answer chose for itself, and keep its CORS header", async () => {
    const response = await app().request("/public");
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "cross-origin",
    );
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("cross-origin-opener-policy")).toBe(
      "same-origin",
    );
  });

  it("send the safe headers on JSON, which keeps its caching", async () => {
    const response = await app().request("/json");
    expect(safe(response)).toEqual(SAFE);
    expect(response.headers.get("cache-control")).toBeNull();
    expect(response.headers.get("content-security-policy")).toBeNull();
    expect(await response.json()).toEqual({ ok: true });
  });

  it("keep a redirect's status and place, and a 304's empty body", async () => {
    const moved = await app().request("/moved");
    expect(moved.status).toBe(302);
    expect(moved.headers.get("location")).toBe("/page");
    expect(safe(moved)).toEqual(SAFE);
    const same = await app().request("/same");
    expect(same.status).toBe(304);
    expect(same.body).toBeNull();
  });
});
