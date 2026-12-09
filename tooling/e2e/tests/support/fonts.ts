import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { type BrowserContext, type Page } from "@playwright/test";

const FILES: Record<string, string> = {
  "archivo-narrow-600": "DejaVuSans-Bold.ttf",
  "archivo-narrow-700": "DejaVuSans-Bold.ttf",
  "ibm-plex-sans-400": "DejaVuSans.ttf",
  "ibm-plex-sans-600": "DejaVuSans-Bold.ttf",
  "ibm-plex-mono-400": "DejaVuSansMono.ttf",
  "ibm-plex-mono-500": "DejaVuSansMono-Bold.ttf",
};

function found(dir: string): string | null {
  return existsSync(path.join(dir, "DejaVuSans.ttf")) ? dir : null;
}

function directory(): string | null {
  const named = process.env.DEJAVU_DIR;
  if (named !== undefined && found(named) !== null) return named;
  const system = found("/usr/share/fonts/truetype/dejavu");
  if (system !== null) return system;
  for (const python of ["python", "python3"]) {
    const asked = spawnSync(
      python,
      [
        "-c",
        "import matplotlib,os;print(os.path.join(os.path.dirname(matplotlib.__file__),'mpl-data','fonts','ttf'))",
      ],
      { encoding: "utf8" },
    );
    if (asked.status === 0) {
      const dir = found(asked.stdout.trim());
      if (dir !== null) return dir;
    }
  }
  return null;
}

export async function dejaVu(context: BrowserContext): Promise<boolean> {
  const dir = directory();
  if (dir === null) return false;
  await context.route("**/fonts/*.woff2", async (route) => {
    const name = path.basename(
      new URL(route.request().url()).pathname,
      ".woff2",
    );
    const file = FILES[name];
    if (file === undefined) {
      await route.continue();
      return;
    }
    await route.fulfill({
      body: readFileSync(path.join(dir, file)),
      contentType: "font/ttf",
      headers: { "cache-control": "no-store" },
    });
  });
  return true;
}

export async function fontsStand(page: Page): Promise<string[]> {
  return page.evaluate(async () => {
    await document.fonts.ready;
    return [...document.fonts].map((face) => face.status);
  });
}
