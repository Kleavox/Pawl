import { describe, expect, it } from "vitest";

import { sharedFavicon } from "./index";

describe("sharedFavicon", () => {
  it("emits the Ratchet mark, with the signal colour and none of the old lime", () => {
    const emitted: { fileName: string; source: string }[] = [];
    const generate = sharedFavicon().generateBundle as unknown as (this: {
      emitFile(file: { fileName: string; source: string }): void;
    }) => void;
    generate.call({ emitFile: (file) => emitted.push(file) });
    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.fileName).toBe("favicon.svg");
    expect(emitted[0]!.source).toContain("#ff5a1f");
    expect(emitted[0]!.source).not.toMatch(/#a3e635/iu);
    expect(emitted[0]!.source.match(/<path\b/gu)).toHaveLength(2);
  });
});
