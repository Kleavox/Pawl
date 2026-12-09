import { describe, expect, it, vi } from "vitest";

import { greetConsole } from "./console";

const FACTS = {
  issuer: "https://pawl.example.test",
  letter: "D",
  build: "3ff810f",
};

describe("the console art", () => {
  it("prints once, as one block", () => {
    const log = vi.fn();
    greetConsole(FACTS, log);
    expect(log).toHaveBeenCalledTimes(1);
    expect(log.mock.calls[0]).toHaveLength(1);
  });

  it("draws the ratchet beside the plain-words warning and the build revision", () => {
    const log = vi.fn();
    greetConsole(FACTS, log);
    const text = String(log.mock.calls[0]![0]);
    const lines = text.split("\n");
    expect(lines).toHaveLength(10);
    expect(lines[0]).toBe("        ____");
    expect(lines[1]).toBe(
      String.raw`     _/ /\ \_         PAWL — the identity provider for *.example.test`,
    );
    expect(lines[3]).toBe(
      String.raw`   | <   ()   > |     Stop. If someone told you to paste something here,`,
    );
    expect(lines[4]).toBe(
      String.raw`    \ \/\  /\/ /      they want your key. Close this console.`,
    );
    expect(lines[6]).toBe(
      "        ‾‾‾‾          Drawing PWL-001 · REV D · built 3ff810f",
    );
    expect(lines[7]).toBe("");
    expect(lines[8]).toContain("x-clacks-overhead");
    expect(lines[9]).toBe('< "GNU Terry Pratchett"');
  });

  it("keeps the right-hand text in one column", () => {
    const log = vi.fn();
    greetConsole(FACTS, log);
    const lines = String(log.mock.calls[0]![0]).split("\n");
    const column = (line: string): number =>
      line.search(/(?:PAWL|Stop\.|they want|Drawing)/u);
    expect([1, 3, 4, 6].map((at) => column(lines[at]!))).toEqual([
      22, 22, 22, 22,
    ]);
  });

  it("takes the revision it is given", () => {
    const log = vi.fn();
    greetConsole({ ...FACTS, letter: "AB", build: "dev" }, log);
    expect(String(log.mock.calls[0]![0])).toContain("REV AB · built dev");
  });

  it("carries no sound, colour or vending text", () => {
    const log = vi.fn();
    greetConsole(FACTS, log);
    const text = String(log.mock.calls[0]![0]);
    expect(text).not.toMatch(/%c|4-2-3-1|vending|bay/u);
  });
});
