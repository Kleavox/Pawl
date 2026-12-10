import { renderSheetPage } from "@pawl/ui/pages";

import { STATIC_PAGE_POLICY } from "../lib/page-policy";
import { siteOf } from "../lib/site";
import type { PassApp } from "./shared";

const SHEETS = ["privacy", "terms"] as const;

export function registerNotesRoutes(app: PassApp): void {
  for (const which of SHEETS) {
    app.get(`/${which}`, (context) =>
      context.html(
        renderSheetPage({
          ...siteOf(context.env),
          root: context.env.ROOT_DOMAIN,
          contact: `privacy@${context.env.ROOT_DOMAIN}`,
          which,
        }),
        200,
        { "Content-Security-Policy": STATIC_PAGE_POLICY },
      ),
    );
    app.get(`/notes/${which}`, (context) => context.redirect(`/${which}`, 301));
  }
}
