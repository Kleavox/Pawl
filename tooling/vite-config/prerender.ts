import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Plugin } from "vite";

const SLOT = "<!--app-->";
const HEAD = "<!--head-->";
const SSR_DIR = "dist-ssr";

export interface RenderedPage {
  app: string;
  head?: string;
  attributes?: string;
}

function fill(template: string, slot: string, html: string): string {
  if (!template.includes(slot)) {
    throw new Error(`The page template has no ${slot} slot.`);
  }
  return template.replace(slot, () => html);
}

export function injectApp(template: string, html: string): string {
  return fill(template, SLOT, html);
}

export function injectPage(template: string, page: RenderedPage): string {
  let html = injectApp(template, page.app);
  if (page.head !== undefined) html = fill(html, HEAD, page.head);
  if (page.attributes !== undefined) {
    html = html.replace("<html", () => `<html ${page.attributes}`);
  }
  return html;
}

export function prerenderPages(options: {
  entry: string;
  pages: Record<string, string>;
}): Plugin {
  return {
    name: "prerender-pages",
    config() {
      return {
        environments: {
          ssr: {
            build: {
              outDir: SSR_DIR,
              emptyOutDir: true,
              rollupOptions: { input: { prerender: options.entry } },
            },
          },
        },
        builder: {
          async buildApp(builder) {
            const { ssr, client } = builder.environments;
            if (ssr === undefined || client === undefined) {
              throw new Error(
                "The prerender step needs a client and an ssr build.",
              );
            }
            await builder.build(ssr);
            await builder.build(client);
            const root = builder.config.root;
            const module = (await import(
              pathToFileURL(resolve(root, SSR_DIR, "prerender.js")).href
            )) as { render: (page: string) => RenderedPage };
            const template = readFileSync(
              resolve(root, "dist", "index.html"),
              "utf8",
            );
            for (const [file, page] of Object.entries(options.pages)) {
              const path = resolve(root, "dist", file);
              mkdirSync(dirname(path), { recursive: true });
              writeFileSync(path, injectPage(template, module.render(page)));
            }
            rmSync(resolve(root, SSR_DIR), { recursive: true, force: true });
          },
        },
      };
    },
  };
}
