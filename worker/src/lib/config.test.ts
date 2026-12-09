import { describe, expect, it } from "vitest";

import * as config from "./config";

const cookies = Object.entries(config).filter(([name]) =>
  name.endsWith("_COOKIE"),
);

describe("the cookie names", () => {
  it("are all different, so no cookie can stand in for another", () => {
    const names = cookies.map(([, value]) => value);
    expect(cookies.length).toBeGreaterThanOrEqual(6);
    expect(new Set(names).size).toBe(names.length);
  });

  it("all carry a __Host- or __Secure- prefix and no project name", () => {
    for (const [constant, value] of cookies) {
      expect(value, constant).toMatch(/^__(Host|Secure)-[a-z]+$/u);
      expect(value.toLowerCase(), constant).not.toContain("pawl");
    }
  });
});
