import type { Framing } from "@pawl/ui";

import { framingOf, sectionOf, type PassView } from "./flow";

const VIEW_AT: Readonly<Record<string, PassView>> = {
  "/": "methods",
  "/verify": "verify",
  "/reset": "reset",
  "/challenge": "challenge",
  "/link-oauth": "link",
  "/welcome": "welcome",
  "/key/profile": "profile",
  "/key/devices": "devices",
  "/key/apps": "apps",
  "/key/security": "security",
  "/key/registry": "registry",
};

export const PATHS = Object.keys(VIEW_AT);

const KEY_PATHS = PATHS.filter((path) => path.startsWith("/key/"));

export interface Place {
  view: PassView;
  framing: Framing;
  section: number | null;
}

export function placeOf(path: string): Place | null {
  const view = VIEW_AT[path];
  if (view === undefined) return null;
  return { view, framing: framingOf(view), section: sectionOf(view) };
}

export function pathOf(view: PassView): string {
  const section = sectionOf(view);
  if (section !== null) return KEY_PATHS[section - 1] ?? "/";
  return PATHS.find((path) => VIEW_AT[path] === view) ?? "/";
}
