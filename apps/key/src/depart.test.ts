import { NAV_HOLD, NAV_HOLD_PASSKEY } from "@pawl/ui/motion";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const assign = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetModules();
  assign.mockReset();
  vi.stubGlobal("location", {
    href: "https://pawl.example.com/?returnTo=x",
    assign,
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function load(): Promise<typeof import("./depart")> {
  return import("./depart");
}

describe("departTo", () => {
  it("leaves for the address at the hold it is given, and never before", async () => {
    const { departTo } = await load();
    departTo("https://wiki.example.org/callback?code=1", NAV_HOLD);
    vi.advanceTimersByTime(NAV_HOLD - 1);
    expect(assign).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(assign).toHaveBeenCalledExactlyOnceWith(
      "https://wiki.example.org/callback?code=1",
    );
  });

  it("holds a passkey's three teeth for 480 ms and the rest for 240", async () => {
    expect([NAV_HOLD, NAV_HOLD_PASSKEY]).toEqual([240, 480]);
    const { departTo } = await load();
    departTo("/oauth/authorize?client_id=a", NAV_HOLD_PASSKEY);
    vi.advanceTimersByTime(479);
    expect(assign).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(assign).toHaveBeenCalledExactlyOnceWith(
      "https://pawl.example.com/oauth/authorize?client_id=a",
    );
  });

  it("leaves at once when it is given no hold, and adds no fragment for the app to carry", async () => {
    const { departTo } = await load();
    departTo("https://wiki.example.org/");
    vi.advanceTimersByTime(0);
    expect(assign).toHaveBeenCalledExactlyOnceWith("https://wiki.example.org/");
  });

  it("goes once, however many times it is asked while the page is still here", async () => {
    const { departTo } = await load();
    departTo("https://wiki.example.org/", NAV_HOLD);
    departTo("https://wiki.example.org/", NAV_HOLD);
    vi.advanceTimersByTime(NAV_HOLD);
    expect(assign).toHaveBeenCalledOnce();
  });

  it("can go again once the page has stayed for three seconds", async () => {
    const { departTo } = await load();
    departTo("https://wiki.example.org/", NAV_HOLD);
    vi.advanceTimersByTime(3000);
    departTo("https://wiki.example.org/", NAV_HOLD);
    vi.advanceTimersByTime(NAV_HOLD);
    expect(assign).toHaveBeenCalledTimes(2);
  });
});
