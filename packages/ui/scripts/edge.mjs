import { writeFileSync } from "node:fs";
import { resolve } from "node:path";

const { edgeTables } = await import("../src/world/geometry.ts");

const { pawl, spring } = edgeTables();

writeFileSync(
  resolve(import.meta.dirname, "../src/world/edge.ts"),
  `export const PAWL_SPAN: readonly (readonly [number, number])[] = ${JSON.stringify(pawl)};\n\nexport const SPRING_SPAN: readonly (readonly [number, number])[] = ${JSON.stringify(spring)};\n`,
);
