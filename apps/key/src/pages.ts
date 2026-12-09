export const PAGE_PATHS = [
  "/",
  "/verify",
  "/reset",
  "/challenge",
  "/link-oauth",
  "/welcome",
  "/key/profile",
  "/key/devices",
  "/key/apps",
  "/key/security",
  "/key/registry",
] as const;

export const PAGES: Record<string, string> = Object.fromEntries(
  PAGE_PATHS.map((path) => [
    path === "/" ? "index.html" : `${path.slice(1)}.html`,
    path,
  ]),
);
