import { readdirSync, readFileSync } from "node:fs";
import { URL } from "node:url";
import { describe, expect, it } from "vitest";

import app from "../app";
import type { Env } from "../env";
import { expectScriptsHashed } from "../lib/hashed-scripts.testkit";

const env = {
  ENVIRONMENT: "production",
  IP_HASH_SECRET: "test-hash-secret",
  PUBLIC_ORIGIN: "https://pass.product.test",
  ROOT_DOMAIN: "product.test",
  FROM_EMAIL: "Product <no-reply@product.test>",
  ASSETS: { fetch: () => Promise.resolve(new Response("asset")) },
} as unknown as Env;

const html = { headers: { accept: "text/html" } };

const SHEETS = [
  ["privacy", "a hash of a hash of your password"],
  ["terms", "Acceptable use"],
] as const;

describe("the sheets of the drawing set", () => {
  it.each(SHEETS)(
    "serves /%s as a page, in full, under the static page policy",
    async (which, line) => {
      const response = await app.request(
        `https://pass.product.test/${which}`,
        html,
        env,
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toContain("text/html");
      const policy = response.headers.get("content-security-policy") ?? "";
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("form-action 'none'");
      const body = await response.text();
      expect(body).toContain(line);
      expect(body).toContain("privacy@product.test");
      await expectScriptsHashed(response, body);
    },
  );

  it.each(["privacy", "terms"])(
    "sends /notes/%s to its sheet with a 301, whatever the query",
    async (which) => {
      for (const query of ["", "?x=1&y=2"]) {
        for (const method of ["GET", "HEAD"]) {
          const response = await app.request(
            `https://pass.product.test/notes/${which}${query}`,
            { method, ...html },
            env,
          );
          const label = `${method} ${which}${query}`;
          expect(response.status, label).toBe(301);
          expect(response.headers.get("location"), label).toBe(`/${which}`);
        }
      }
    },
  );

  it("does not hand /notes/privacy or /notes/terms to the assets", async () => {
    let asked = 0;
    const counting = {
      ...env,
      ASSETS: {
        fetch: () => {
          asked += 1;
          return Promise.resolve(new Response("asset"));
        },
      },
    } as unknown as Env;
    for (const which of ["privacy", "terms"]) {
      await app.request(
        `https://pass.product.test/notes/${which}`,
        html,
        counting,
      );
      await app.request(`https://pass.product.test/${which}`, html, counting);
    }
    expect(asked).toBe(0);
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
      /\.tsx?$/u.test(entry.name) &&
      !/\.(test|testkit)\.tsx?$/u.test(entry.name)
    )
      found.push(path);
  }
  return found;
}

describe("the links to the sheets", () => {
  it("are not written as /notes/privacy, /notes/terms or /notes/${…} in any source but the redirect", () => {
    const roots = [
      "../../../apps/key/src/",
      "../../../packages/ui/src/",
      "../",
    ];
    const offenders = roots
      .flatMap((root) => sources(new URL(root, import.meta.url)))
      .filter((file) =>
        /notes\/(?:privacy|terms|\$\{)/u.test(readFileSync(file, "utf8")),
      )
      .map((file) => file.pathname.split("/").slice(-3).join("/"));
    expect(offenders).toEqual(["src/routes/notes.ts"]);
  });

  it("open in the same tab: no source of the page or the drawing writes _blank or a target=", () => {
    const roots = ["../../../apps/key/src/", "../../../packages/ui/src/"];
    const offenders = roots
      .flatMap((root) => sources(new URL(root, import.meta.url)))
      .filter((file) => /_blank|\btarget=/u.test(readFileSync(file, "utf8")))
      .map((file) => file.pathname.split("/").slice(-3).join("/"));
    expect(offenders).toEqual([]);
  });
});
