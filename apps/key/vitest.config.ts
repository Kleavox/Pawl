import { defineConfig } from "vitest/config";

export default defineConfig({
  define: {
    __PASS__: JSON.stringify({
      siteName: "Fixture",
      issuer: "https://pawl.example.com",
      build: "3ff810f",
    }),
  },
  test: {
    environment: "jsdom",
    testTimeout: 20_000,
    setupFiles: ["./src/test-setup.ts"],
  },
});
