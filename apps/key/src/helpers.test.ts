import { describe, expect, it } from "vitest";

import { displayHandle, oauthErrorMessage } from "./helpers";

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
