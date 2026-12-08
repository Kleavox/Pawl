import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AWAY_KEY, forgetAway, peekAway, rememberAway } from "./away";

const NOW = Date.parse("2026-12-07T09:00:00Z");

beforeEach(() => {
  sessionStorage.clear();
});

afterEach(() => {
  sessionStorage.clear();
});

describe("leaving for a provider and coming back", () => {
  it("remembers who it left for, in this tab only", () => {
    rememberAway("github", NOW);
    expect(AWAY_KEY).toBe("pawl.away");
    expect(peekAway(NOW + 1000)).toBe("github");
    expect(localStorage.getItem(AWAY_KEY)).toBeNull();
  });

  it("reads it without taking it, until it is forgotten", () => {
    rememberAway("google", NOW);
    expect(peekAway(NOW + 1000)).toBe("google");
    expect(peekAway(NOW + 2000)).toBe("google");
    forgetAway();
    expect(peekAway(NOW + 3000)).toBeNull();
  });

  it("does not take a return that is more than ten minutes old for one", () => {
    rememberAway("google", NOW);
    expect(peekAway(NOW + 10 * 60 * 1000)).toBe("google");
    expect(peekAway(NOW + 10 * 60 * 1000 + 1)).toBeNull();
  });

  it("knows nothing when nothing was left, or the entry is not its own", () => {
    expect(peekAway(NOW)).toBeNull();
    sessionStorage.setItem(AWAY_KEY, "not json");
    expect(peekAway(NOW)).toBeNull();
    sessionStorage.setItem(
      AWAY_KEY,
      JSON.stringify({ provider: "other", at: NOW }),
    );
    expect(peekAway(NOW)).toBeNull();
  });
});
