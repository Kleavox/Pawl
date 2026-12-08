import { renderNotesPage } from "@pawl/ui/pages";

import { STATIC_PAGE_POLICY } from "../lib/page-policy";
import { siteOf } from "../lib/site";
import type { PassApp } from "./shared";

const NOTES = ["privacy", "terms"] as const;

export function registerNotesRoutes(app: PassApp): void {
  for (const which of NOTES) {
    app.get(`/notes/${which}`, (context) =>
      context.html(
        renderNotesPage({
          ...siteOf(context.env),
          root: context.env.ROOT_DOMAIN,
          contact: `privacy@${context.env.ROOT_DOMAIN}`,
          which,
        }),
        200,
        { "Content-Security-Policy": STATIC_PAGE_POLICY },
      ),
    );
  }
}
