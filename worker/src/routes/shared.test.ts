import { afterEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { safeAudit } from "./shared";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("safeAudit", () => {
  it("logs the name of a failed write and nothing of its message", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const env = {
      IP_HASH_SECRET: "secret",
      DB: {
        prepare: () => {
          throw new TypeError("detail for owner@product.test");
        },
      },
    } as unknown as Env;

    await safeAudit(env, {
      userId: "user-1",
      type: "logout",
      request: new Request("https://pawl.product.test/"),
    });

    expect(logged.mock.calls).toEqual([["[pass audit]", "TypeError"]]);
  });
});
