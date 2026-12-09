import { afterEach, describe, expect, it, vi } from "vitest";

import { allowTurnstileScript } from "./trusted-types";

interface Rules {
  createScriptURL: (url: string) => string;
}

function stubFactory(): Array<{ name: string; rules: Rules }> {
  const made: Array<{ name: string; rules: Rules }> = [];
  vi.stubGlobal("trustedTypes", {
    createPolicy: (name: string, rules: Rules) => {
      made.push({ name, rules });
      return {};
    },
  });
  return made;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("the default Trusted Types policy", () => {
  it("lets the one script the human check loads through, and nothing else", () => {
    const made = stubFactory();
    allowTurnstileScript();
    expect(made).toHaveLength(1);
    expect(made[0]!.name).toBe("default");
    const load = made[0]!.rules.createScriptURL;
    const api = "https://challenges.cloudflare.com/turnstile/v0/api.js";
    expect(load(api)).toBe(api);
    expect(load(`${api}?onload=ready&render=explicit`)).toBe(
      `${api}?onload=ready&render=explicit`,
    );
    for (const refused of [
      "https://challenges.cloudflare.com/turnstile/v0/api.js.evil.test/x.js",
      "https://challenges.cloudflare.com.evil.test/turnstile/v0/api.js",
      "https://challenges.cloudflare.com/cdn-cgi/other.js",
      "https://evil.test/turnstile/v0/api.js",
      "/assets/index.js",
      "javascript:alert(1)",
      "",
    ]) {
      expect(() => load(refused), refused).toThrow(TypeError);
    }
  });

  it("lets the page start, and says why, when the policy cannot be made", () => {
    vi.stubGlobal("trustedTypes", {
      createPolicy: () => {
        throw new TypeError('Policy with name "default" already exists.');
      },
    });
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => allowTurnstileScript()).not.toThrow();
    expect(logged).toHaveBeenCalledTimes(1);
    expect(String(logged.mock.calls[0])).toContain("already exists");
  });

  it("does nothing in a browser without Trusted Types", () => {
    vi.stubGlobal("trustedTypes", undefined);
    expect(() => allowTurnstileScript()).not.toThrow();
  });
});
