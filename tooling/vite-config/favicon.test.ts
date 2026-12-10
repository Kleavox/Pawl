import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { sharedFavicon } from "./index";

type Emitted = { fileName: string; source: string | Uint8Array };

function emit(): Emitted[] {
  const emitted: Emitted[] = [];
  const generate = sharedFavicon().generateBundle as unknown as (this: {
    emitFile(file: Emitted): void;
  }) => void;
  generate.call({ emitFile: (file) => emitted.push(file) });
  return emitted;
}

describe("sharedFavicon", () => {
  it("emits the Ratchet mark, with the signal colour and none of the old lime", () => {
    const [favicon] = emit();
    expect(favicon!.fileName).toBe("favicon.svg");
    const source = Buffer.from(favicon!.source).toString();
    expect(source).toContain("#ff5a1f");
    expect(source).not.toMatch(/#a3e635/iu);
    expect(source.match(/<path\b/gu)).toHaveLength(2);
  });

  it("emits the three PNG icons beside it, each stamped with the hash of the favicon it was drawn from", () => {
    const emitted = emit();
    expect(emitted.map(({ fileName }) => fileName)).toEqual([
      "favicon.svg",
      "icon-120.png",
      "icon-192.png",
      "icon-512.png",
    ]);
    const stamp = `Source\0${createHash("sha256")
      .update(readFileSync(new URL("./favicon.svg", import.meta.url)))
      .digest("hex")}`;
    for (const [size, { source }] of [
      [120, emitted[1]!],
      [192, emitted[2]!],
      [512, emitted[3]!],
    ] as const) {
      const png = Buffer.from(source as Uint8Array);
      expect(png.subarray(1, 4).toString(), String(size)).toBe("PNG");
      expect(png.readUInt32BE(16), `${size} wide`).toBe(size);
      expect(png.readUInt32BE(20), `${size} high`).toBe(size);
      expect(png.includes(stamp), `${size} stamp`).toBe(true);
    }
  });
});
