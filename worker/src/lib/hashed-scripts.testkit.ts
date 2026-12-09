import { FIT_SCRIPT_HASH } from "@pawl/ui/fit-script";
import { expect } from "vitest";

export async function expectScriptsHashed(
  response: Response,
  body: string,
): Promise<void> {
  const policy = response.headers.get("content-security-policy") ?? "";
  const scripts = [...body.matchAll(/<script>([\s\S]*?)<\/script>/gu)].map(
    (found) => found[1] ?? "",
  );
  expect(body.match(/<script/gu) ?? []).toHaveLength(scripts.length);
  expect(scripts.length).toBeGreaterThan(0);
  for (const text of scripts) {
    const digest = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(text),
    );
    expect(policy).toContain(
      `'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`,
    );
  }
  expect(policy).toContain(FIT_SCRIPT_HASH);
  expect(policy).toContain("require-trusted-types-for 'script'");
  expect(policy).not.toMatch(/script-src[^;]*(unsafe|\*|https?:)/u);
}
