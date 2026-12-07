import { describe, expect, it } from "vitest";
import { safeReturnTo } from "./return-to";

const live = { origin: "https://pawl.example.test" };
const local = { origin: "http://localhost:8787" };

describe("safeReturnTo", () => {
  it("keeps an authorization request on this origin", () => {
    expect(safeReturnTo("/oauth/authorize?x=1", live)).toBe(
      "https://pawl.example.test/oauth/authorize?x=1",
    );
    expect(
      safeReturnTo("https://pawl.example.test/oauth/authorize?x=1", live),
    ).toBe("https://pawl.example.test/oauth/authorize?x=1");
  });

  it("keeps a page of the key on this origin", () => {
    expect(safeReturnTo("/key/devices", live)).toBe(
      "https://pawl.example.test/key/devices",
    );
  });

  it("keeps the local origin's own port", () => {
    expect(safeReturnTo("/oauth/authorize?x=1", local)).toBe(
      "http://localhost:8787/oauth/authorize?x=1",
    );
    expect(
      safeReturnTo("http://localhost:8788/oauth/authorize", local),
    ).toBeNull();
  });

  it("refuses a sibling subdomain, which it once accepted", () => {
    expect(safeReturnTo("https://other.example.test/", live)).toBeNull();
    expect(
      safeReturnTo("https://other.example.test/oauth/authorize", live),
    ).toBeNull();
    expect(safeReturnTo("https://example.test/key/devices", live)).toBeNull();
  });

  it("refuses another host and a host that only starts like this one", () => {
    expect(safeReturnTo("https://attacker.example/oauth/x", live)).toBeNull();
    expect(
      safeReturnTo("https://pawl.example.test.attacker.example/oauth/x", live),
    ).toBeNull();
    expect(safeReturnTo("http://pawl.example.test/oauth/x", live)).toBeNull();
  });

  it("refuses a protocol-relative address", () => {
    expect(safeReturnTo("//evil.example/", live)).toBeNull();
    expect(safeReturnTo("//evil.example/oauth/x", live)).toBeNull();
  });

  it("refuses the tricks the address parser turns into another host", () => {
    for (const trick of [
      "/\\evil.example",
      "/\\evil.example/oauth/x",
      "\\\\evil.example/oauth/x",
      "/\t/evil.example/oauth/x",
      "/\n/evil.example/oauth/x",
      "///evil.example/oauth/x",
      "https:evil.example/oauth/x",
    ]) {
      expect(safeReturnTo(trick, live), JSON.stringify(trick)).toBeNull();
    }
  });

  it("refuses a path that only looks like one of ours", () => {
    expect(safeReturnTo("/%2F%2Fevil.example", live)).toBeNull();
    expect(safeReturnTo("/oauth/../somewhere", live)).toBeNull();
    expect(safeReturnTo("/oauth/%2e%2e/somewhere", live)).toBeNull();
    expect(safeReturnTo("/oauthx/authorize", live)).toBeNull();
    expect(safeReturnTo("/keyboard", live)).toBeNull();
    expect(safeReturnTo("/key", live)).toBeNull();
  });

  it("refuses every other path on this origin", () => {
    for (const path of ["/", "/somewhere", "/api/session", "/notes/privacy"]) {
      expect(safeReturnTo(path, live), path).toBeNull();
    }
  });

  it("refuses a javascript or data address", () => {
    expect(safeReturnTo("javascript:alert(1)", live)).toBeNull();
    expect(safeReturnTo("data:text/html,<script>1</script>", live)).toBeNull();
  });

  it("returns null when nothing was asked for", () => {
    expect(safeReturnTo(null, live)).toBeNull();
    expect(safeReturnTo("", live)).toBeNull();
  });

  it("returns null rather than throwing on a value that is not a url", () => {
    expect(safeReturnTo("http://[", live)).toBeNull();
  });
});
