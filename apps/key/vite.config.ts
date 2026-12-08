import { execFileSync } from "node:child_process";

import { reactApp } from "@pawl/vite-config";
import { prerenderPages } from "@pawl/vite-config/prerender";

import { PAGES } from "./src/pages";

function buildOf(): string {
  const named = process.env.GITHUB_SHA;
  if (named) return named.slice(0, 7);
  try {
    return execFileSync(
      "git",
      ["-c", "safe.directory=*", "rev-parse", "--short=7", "HEAD"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
  } catch {
    return "dev";
  }
}

export default reactApp({
  plugins: [
    prerenderPages({
      entry: "src/prerender.tsx",
      pages: PAGES,
    }),
  ],
  define: {
    __PASS__: JSON.stringify({
      siteName: "Pawl",
      build: buildOf(),
    }),
  },
});
