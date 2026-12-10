import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const { camTables } = await import("../src/world/geometry.ts");

const { ride, yield: give } = camTables();

writeFileSync(
  resolve(import.meta.dirname, "../src/world/cam.ts"),
  `export const RIDE: readonly number[] = ${JSON.stringify(ride)};\n\nexport const YIELD: readonly number[] = ${JSON.stringify(give)};\n`,
);
