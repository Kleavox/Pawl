import { describe, expect, it } from "vitest";

import { ISSUER_REL, webfinger } from "./webfinger";

const BASE = {
  hosts: ["example.com", "pawl.example.com"],
  issuer: "https://pawl.example.com",
};

function asked(query: string) {
  return webfinger({
    ...BASE,
    url: new URL(`https://example.com/.well-known/webfinger${query}`),
  });
}

describe("WebFinger (RFC 7033)", () => {
  it("points an account on Pawl's hosts at the OpenID Connect issuer, as section 3.1 shows", async () => {
    const response = asked(
      `?resource=${encodeURIComponent("acct:carol@example.com")}&rel=${encodeURIComponent(ISSUER_REL)}`,
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/jrd+json");
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "cross-origin",
    );
    expect(await response.json()).toEqual({
      subject: "acct:carol@example.com",
      links: [{ rel: ISSUER_REL, href: "https://pawl.example.com" }],
    });
  });

  it("matches the host however it is written", async () => {
    for (const resource of [
      "acct:carol@EXAMPLE.COM",
      "ACCT:carol@example.com",
      "acct:carol@pawl.example.com",
      "acct:carol%40home@example.com",
      "https://example.com/people/carol",
      "https://Example.com:443/",
    ]) {
      const response = asked(`?resource=${encodeURIComponent(resource)}`);
      expect(response.status, resource).toBe(200);
    }
  });

  it("is unable to match a resource elsewhere or of another kind", async () => {
    for (const resource of [
      "acct:carol@elsewhere.example",
      "https://elsewhere.example/",
      "mailto:carol@example.com",
    ]) {
      const response = asked(`?resource=${encodeURIComponent(resource)}`);
      expect(response.status, resource).toBe(404);
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(response.headers.get("cross-origin-resource-policy")).toBe(
        "cross-origin",
      );
    }
  });

  it("calls a request bad when the resource is missing, doubled or malformed", async () => {
    for (const query of [
      "",
      "?resource=",
      "?resource=acct:a@example.com&resource=acct:b@example.com",
      "?resource=acct:nobody",
      "?resource=carol",
      `?resource=${encodeURIComponent("https://")}`,
    ]) {
      const response = asked(query);
      expect(response.status, query).toBe(400);
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
    }
  });
});
