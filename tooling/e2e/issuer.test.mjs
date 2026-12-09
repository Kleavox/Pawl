import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { resolveConfig } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.resolve(here, "..", "..", "apps", "key");
const table = JSON.parse(
  readFileSync(path.join(here, "fixture", "issuers.json"), "utf8"),
);

async function issuerOfApp(root) {
  const before = process.env.ROOT_DOMAIN;
  if (root === null) delete process.env.ROOT_DOMAIN;
  else process.env.ROOT_DOMAIN = root;
  try {
    const config = await resolveConfig(
      {
        root: app,
        configFile: path.join(app, "vite.config.ts"),
        logLevel: "silent",
      },
      "build",
    );
    return JSON.parse(config.define.__PASS__).issuer;
  } finally {
    if (before === undefined) delete process.env.ROOT_DOMAIN;
    else process.env.ROOT_DOMAIN = before;
  }
}

for (const { root, origin } of table) {
  test(`the app's issuer for ROOT_DOMAIN ${JSON.stringify(root)} is ${origin}, the PUBLIC_ORIGIN the CLI renders`, async () => {
    assert.equal(await issuerOfApp(root), origin);
  });
}
