import { describe, expect, it } from "vitest";

import {
  displayHandle,
  freshChallengeHere,
  freshChallengeUrl,
  oauthErrorMessage,
} from "./helpers";
import { safeReturnTo } from "./return-to";

describe("displayHandle", () => {
  it("returns the username when present", () => {
    expect(displayHandle("ada_lovelace")).toBe("ada_lovelace");
  });

  it("falls back to the email local part", () => {
    expect(displayHandle(null, "norm@example.com")).toBe("norm");
    expect(displayHandle("", "norm@example.com")).toBe("norm");
  });

  it("falls back to a generic label", () => {
    expect(displayHandle(null, null)).toBe("Account");
    expect(displayHandle(undefined, undefined)).toBe("Account");
  });
});

describe("oauthErrorMessage", () => {
  it("sends a provider identity on an unverified account to the email code", () => {
    expect(oauthErrorMessage("email_unverified")).toEqual({
      text: "Verify your email first: sign in with an email code.",
      kind: "error",
    });
  });
});

describe("freshChallengeUrl", () => {
  const origin = "https://pawl.test";

  const returnToOf = (back: string | null, path: string): string | null =>
    new URL(freshChallengeUrl(origin, back, path)).searchParams.get("returnTo");

  it("asks for a fresh check on the challenge page", () => {
    const url = new URL(freshChallengeUrl(origin, null, "/"));
    expect(url.origin + url.pathname).toBe("https://pawl.test/challenge");
    expect(url.searchParams.get("scope")).toBe("fresh");
  });

  it("comes back to the page the person was on when nothing else is waiting", () => {
    expect(returnToOf(null, "/")).toBe("https://pawl.test/");
    expect(returnToOf(null, "/key/profile")).toBe(
      "https://pawl.test/key/profile",
    );
    expect(returnToOf(null, "/key/security")).toBe(
      "https://pawl.test/key/security",
    );
  });

  it("keeps the authorization a person was in the middle of", () => {
    const waiting = "https://pawl.test/oauth/authorize?client_id=notes";
    expect(
      new URL(
        freshChallengeUrl(origin, waiting, "/key/profile"),
      ).searchParams.get("returnTo"),
    ).toBe(waiting);
  });
});

describe("freshChallengeHere", () => {
  const origin = "https://pawl.test";

  it("sends a guest on a page that carries a token through the check and back with the token", () => {
    for (const page of ["/verify", "/reset", "/link-oauth", "/welcome"]) {
      const sent = new URL(
        freshChallengeHere({ origin, pathname: page, search: "?token=abc" }),
      );
      expect(sent.pathname).toBe("/challenge");
      const back = sent.searchParams.get("returnTo");
      expect(back, page).toBe(`${origin}${page}?token=abc`);
      expect(safeReturnTo(back, { origin }), page).toBe(back);
      expect(
        new URL(safeReturnTo(back, { origin }) ?? "").searchParams.get("token"),
        page,
      ).toBe("abc");
    }
  });

  it("keeps the page alone when it has no query", () => {
    const sent = new URL(
      freshChallengeHere({ origin, pathname: "/key/profile", search: "" }),
    );
    expect(sent.searchParams.get("returnTo")).toBe(`${origin}/key/profile`);
  });
});
