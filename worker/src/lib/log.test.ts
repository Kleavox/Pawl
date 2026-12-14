import { readdirSync, readFileSync } from "node:fs";
import { URL } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";

import { logFailure } from "./log";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("logFailure", () => {
  it("logs the tag and the name of the cause, and nothing of its message", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    logFailure("[tag]", new TypeError("detail for owner@product.test"));

    expect(logged.mock.calls).toEqual([["[tag]", "TypeError"]]);
  });

  it("names what is not an error only as unknown", () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});

    logFailure("[tag]", "detail for owner@product.test");
    logFailure("[tag]", { message: "detail for owner@product.test" });
    logFailure("[tag]", undefined);

    expect(logged.mock.calls).toEqual([
      ["[tag]", "unknown"],
      ["[tag]", "unknown"],
      ["[tag]", "unknown"],
    ]);
  });
});

function sources(directory: URL, found: URL[] = []): URL[] {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = new URL(
      entry.isDirectory() ? `${entry.name}/` : entry.name,
      directory,
    );
    if (entry.isDirectory()) sources(path, found);
    else if (
      /\.ts$/u.test(entry.name) &&
      !/\.(test|testkit)\.ts$/u.test(entry.name)
    )
      found.push(path);
  }
  return found;
}

const GENERIC = ["cause", "failure", "error", "reason", "err", "exception"];

function shown(args: string): string {
  return args
    .replaceAll(/refusalOf\([^)]*\)/gu, "")
    .replaceAll(/"[^"]*"|'[^']*'/gu, "")
    .replaceAll(/`([^`]*)`/gu, (_whole, inner: string) =>
      [...inner.matchAll(/\$\{([^}]*)\}/gu)].map((one) => one[1]).join(" "),
    );
}

function offencesIn(text: string): string[] {
  const caught = [
    ...text.matchAll(/catch\s*\(\s*(\w+)/gu),
    ...text.matchAll(/onError\(\s*(?:async\s*)?\(\s*(\w+)/gu),
  ].map((match) => match[1]!);
  const names = new RegExp(
    String.raw`\b(?:${[...new Set([...GENERIC, ...caught])].join("|")})\b`,
    "u",
  );
  return [
    ...text.matchAll(/console\.(?:error|warn|info|debug|log)\(([^;]*?)\);/gu),
  ]
    .filter((call) => names.test(shown(call[1]!)))
    .map((call) => call[0]);
}

describe("what the worker writes to its log", () => {
  it("never hands a caught value to the console, whose message could carry an address, a token or a key", () => {
    const offences: string[] = [];
    for (const file of sources(new URL("../", import.meta.url))) {
      if (file.pathname.endsWith("/lib/log.ts")) continue;
      for (const call of offencesIn(readFileSync(file, "utf8"))) {
        offences.push(`${file.pathname.split("/src/")[1]}: ${call}`);
      }
    }
    expect(offences).toEqual([]);
  });

  it("finds a caught value under any name, and lets the name-only forms through", () => {
    expect(
      offencesIn(`try {} catch (problem) { console.error("[x]", problem); }`),
    ).toHaveLength(1);
    expect(
      offencesIn(`try {} catch (e) { console.warn("[x]", e.message); }`),
    ).toHaveLength(1);
    expect(
      offencesIn(
        `app.onError(async (thrown, c) => { console.error("[x]", thrown); });`,
      ),
    ).toHaveLength(1);
    expect(
      offencesIn(`try {} catch (cause) { logFailure("[x]", cause); }`),
    ).toEqual([]);
    expect(
      offencesIn(
        `try {} catch (cause) { console.warn("[x]", refusalOf(cause)); }`,
      ),
    ).toEqual([]);
    expect(offencesIn(`console.error("[error]", reference, name);`)).toEqual(
      [],
    );
  });
});
