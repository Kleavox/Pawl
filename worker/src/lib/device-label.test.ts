import { describe, expect, it } from "vitest";
import { sessionClient } from "../routes/shared";
import { deviceLabel, placeLabel } from "./device-label";

const AGENTS: Array<[string, string]> = [
  [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36",
    "Chrome on Windows",
  ],
  [
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
    "Edge on Windows",
  ],
  [
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
    "Safari on macOS",
  ],
  [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1",
    "Safari on iOS",
  ],
  [
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0.0.0 Mobile/15E148 Safari/604.1",
    "Chrome on iOS",
  ],
  [
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
    "Chrome on Android",
  ],
  [
    "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
    "Firefox on Linux",
  ],
  ["curl/8.0", "Browser"],
];

describe("device label", () => {
  it.each(AGENTS)("reads %s", (agent, label) => {
    expect(deviceLabel(agent)).toBe(label);
  });

  it("says nothing when there is no agent", () => {
    expect(deviceLabel(null)).toBeNull();
    expect(deviceLabel("")).toBeNull();
  });

  it("is never longer than 60 characters", () => {
    expect(deviceLabel("x".repeat(5000))!.length).toBeLessThanOrEqual(60);
  });
});

describe("place label", () => {
  it("joins the city and the country", () => {
    expect(placeLabel({ city: "Jakarta", country: "ID" })).toBe("Jakarta, ID");
  });

  it("gives the country alone when the city is unknown", () => {
    expect(placeLabel({ country: "ID" })).toBe("ID");
  });

  it("gives nothing when Cloudflare says nothing, as when run locally", () => {
    expect(placeLabel(undefined)).toBeNull();
    expect(placeLabel({})).toBeNull();
  });
});

describe("what a session remembers of its client", () => {
  it("is a device and a place and never an address", () => {
    const request = new Request("https://pawl.test/api/login", {
      headers: {
        "user-agent": AGENTS[0]![0],
        "cf-connecting-ip": "203.0.113.7",
      },
    });
    Object.defineProperty(request, "cf", {
      value: { city: "Jakarta", country: "ID" },
    });
    const client = sessionClient(request);
    expect(client).toEqual({
      device: "Chrome on Windows",
      place: "Jakarta, ID",
    });
    expect(JSON.stringify(client)).not.toContain("203.0.113.7");
  });

  it("is empty for a request with no agent and no location", () => {
    expect(sessionClient(new Request("https://pawl.test/"))).toEqual({
      device: null,
      place: null,
    });
  });
});
