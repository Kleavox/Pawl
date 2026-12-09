import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { offerDue, OFFER_KEY, snoozeOffer } from "./offer";
import { passkeysAvailable } from "./passkeys";

vi.mock("./passkeys", () => ({ passkeysAvailable: vi.fn() }));

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.parse("2026-12-07T09:00:00Z");

beforeEach(() => {
  localStorage.clear();
  vi.mocked(passkeysAvailable).mockReset().mockReturnValue(true);
});

afterEach(() => {
  localStorage.clear();
});

describe("when a passkey is offered", () => {
  it("is offered on a device that has never been asked", () => {
    expect(offerDue(NOW)).toBe(true);
  });

  it("is not offered where the browser has no passkeys", () => {
    vi.mocked(passkeysAvailable).mockReturnValue(false);
    expect(offerDue(NOW)).toBe(false);
  });

  it("sets the key to thirty days from now when asked later", () => {
    snoozeOffer(NOW);
    expect(OFFER_KEY).toBe("pawl.passkey-offer");
    expect(localStorage.getItem(OFFER_KEY)).toBe(String(NOW + 30 * DAY));
  });

  it("is not offered again within thirty days of Not now, and is on the day after", () => {
    snoozeOffer(NOW);
    expect(offerDue(NOW + DAY)).toBe(false);
    expect(offerDue(NOW + 30 * DAY - 1)).toBe(false);
    expect(offerDue(NOW + 30 * DAY)).toBe(true);
  });

  it("is offered when what is stored cannot be read as a time", () => {
    localStorage.setItem(OFFER_KEY, "soon");
    expect(offerDue(NOW)).toBe(true);
  });

  it("is not offered, and nothing breaks, when storage is refused", () => {
    const refuse = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new DOMException("refused", "SecurityError");
      });
    expect(offerDue(NOW)).toBe(true);
    refuse.mockRestore();
    const keep = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new DOMException("refused", "SecurityError");
      });
    expect(() => snoozeOffer(NOW)).not.toThrow();
    keep.mockRestore();
  });
});
