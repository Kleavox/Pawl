import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import {
  defineConfig,
  type Plugin,
  type PluginOption,
  type UserConfig,
} from "vite";

const ICONS = [
  "favicon.svg",
  "icon-120.png",
  "icon-192.png",
  "icon-512.png",
] as const;

const iconPath = (name: string) =>
  fileURLToPath(new URL(`./${name}`, import.meta.url));

export function sharedFavicon(): Plugin {
  return {
    name: "favicon",
    configureServer(server) {
      for (const name of ICONS) {
        server.middlewares.use(`/${name}`, (_request, response) => {
          response.setHeader(
            "Content-Type",
            name.endsWith(".svg") ? "image/svg+xml" : "image/png",
          );
          response.end(readFileSync(iconPath(name)));
        });
      }
    },
    generateBundle() {
      for (const name of ICONS) {
        this.emitFile({
          type: "asset",
          fileName: name,
          source: readFileSync(iconPath(name)),
        });
      }
    },
  };
}

export function reactPlugins(): PluginOption[] {
  return [react(), tailwindcss(), sharedFavicon()];
}

export function reactApp(config: UserConfig = {}) {
  const { plugins = [], ...rest } = config;
  return defineConfig({
    plugins: [...reactPlugins(), ...plugins],
    ...rest,
  });
}
