import { describe, expect, it } from "vitest";

import { agoOf, dayOf, whenOf } from "./when";

const NOW = new Date(2026, 11, 6, 15, 30);

describe("a day", () => {
  it("names the day and the month, and the year only when it is not this one", () => {
    expect(dayOf(new Date(2026, 9, 12).toISOString(), NOW)).toBe("12 Oct");
    expect(dayOf(new Date(2025, 9, 12).toISOString(), NOW)).toBe("12 Oct 2025");
  });

  it("says -- for what is not a date", () => {
    expect(dayOf("never", NOW)).toBe("--");
    expect(whenOf("never", NOW)).toBe("--");
    expect(agoOf("never", NOW)).toBe("--");
  });
});

describe("a moment", () => {
  it("says today or yesterday with the time, and the day after that", () => {
    expect(whenOf(new Date(2026, 11, 6, 9, 12).toISOString(), NOW)).toBe(
      "today 09:12",
    );
    expect(whenOf(new Date(2026, 11, 5, 23, 5).toISOString(), NOW)).toBe(
      "yesterday 23:05",
    );
    expect(whenOf(new Date(2026, 11, 3, 9, 12).toISOString(), NOW)).toBe(
      "3 Dec",
    );
  });
});

describe("how long ago", () => {
  it.each([
    [new Date(2026, 11, 6, 15, 29, 40), "now"],
    [new Date(2026, 11, 6, 15, 29), "1 minute ago"],
    [new Date(2026, 11, 6, 14, 10), "1 hour ago"],
    [new Date(2026, 11, 6, 10, 0), "5 hours ago"],
    [new Date(2026, 11, 4, 15, 30), "2 days ago"],
  ])("reads %s as %s", (at, words) => {
    expect(agoOf(at.toISOString(), NOW)).toBe(words);
  });
});
