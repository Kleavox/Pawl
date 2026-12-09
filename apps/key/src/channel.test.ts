import { afterEach, describe, expect, it, vi } from "vitest";

import { hearVerified, tellVerified } from "./channel";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the channel that tells a waiting tab the link was opened", () => {
  it("delivers the message to a tab that listens", async () => {
    const heard = vi.fn();
    const stop = hearVerified(heard);
    tellVerified();
    await vi.waitFor(() => expect(heard).toHaveBeenCalledOnce());
    stop();
  });

  it("ignores anything but its own message", async () => {
    const heard = vi.fn();
    const stop = hearVerified(heard);
    new BroadcastChannel("pawl").postMessage({ type: "other" });
    new BroadcastChannel("pawl").postMessage("verified");
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(heard).not.toHaveBeenCalled();
    stop();
  });

  it("never turns a verification into a failure when the browser cannot open a channel", () => {
    vi.stubGlobal(
      "BroadcastChannel",
      class {
        constructor() {
          throw new DOMException("not allowed", "SecurityError");
        }
      },
    );
    expect(() => tellVerified()).not.toThrow();
    const stop = hearVerified(() => undefined);
    expect(() => stop()).not.toThrow();
  });

  it("does not throw when there is no BroadcastChannel at all", () => {
    vi.stubGlobal("BroadcastChannel", undefined);
    expect(() => tellVerified()).not.toThrow();
    expect(() => hearVerified(() => undefined)()).not.toThrow();
  });
});
