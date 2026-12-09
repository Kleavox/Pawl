import { defineConfig } from "@playwright/test";

const PROVIDER = "http://localhost:8787";
const RELYING_PARTY = "http://127.0.0.1:8790";

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  maxFailures: process.env.CI ? 5 : 0,
  timeout: 45_000,
  reporter: process.env.CI ? "github" : "list",
  use: {
    baseURL: PROVIDER,
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: `pnpm exec wrangler dev --config ../../.wrangler/local/e2e.json --port 8787 --persist-to ../../worker/.wrangler/state`,
      url: `${PROVIDER}/health`,
      reuseExistingServer: false,
      timeout: 90_000,
    },
    {
      command: `pnpm exec wrangler dev --config fixture/app.jsonc --port 8790 --ip 127.0.0.1 --persist-to .wrangler/state`,
      url: `${RELYING_PARTY}/health`,
      reuseExistingServer: false,
      timeout: 90_000,
    },
  ],
});
