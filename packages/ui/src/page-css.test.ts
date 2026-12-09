import { describe, expect, it } from "vitest";

import { compilePageCss } from "../scripts/page-css.mjs";
import { PAGE_CSS } from "./page-css";

describe("PAGE_CSS", () => {
  it("is the CSS a fresh compile of the theme gives (run pnpm --filter @pawl/ui css:pages)", () => {
    expect(PAGE_CSS).toBe(compilePageCss());
  }, 60_000);

  it("carries the drawing's tokens, its keyframes and the classes of the parts and the world, and nothing of the machine", () => {
    expect(PAGE_CSS).toContain("--color-paper-base");
    expect(PAGE_CSS).toContain("@keyframes land");
    expect(PAGE_CSS).toContain("@keyframes tear-off");
    expect(PAGE_CSS).toContain(".type-heading-m");
    expect(PAGE_CSS).toContain(".bg-signal-soft");
    expect(PAGE_CSS).toContain(".in-data-\\[decision\\=allow\\]\\:block");
    expect(PAGE_CSS).not.toContain("is-wiping");
    expect(PAGE_CSS).not.toContain(".key--go");
  });
});
