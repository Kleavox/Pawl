import { FIT_SCRIPT } from "@pawl/ui/fit-script";
import { renderToStaticMarkup, renderToString } from "react-dom/server";

import { KeyPage } from "./KeyPage";
import { placeOf } from "./routes";
import { PASS } from "./site";

export function render(page: string): {
  app: string;
  head: string;
  attributes: string;
} {
  const place = placeOf(page);
  if (place === null) throw new Error(`There is no page at ${page}.`);
  return {
    app: renderToString(<KeyPage siteName={PASS.siteName} path={page} />),
    head: renderToStaticMarkup(
      <script dangerouslySetInnerHTML={{ __html: FIT_SCRIPT }} />,
    ),
    attributes:
      place.section === null
        ? `data-framing="${place.framing}"`
        : `data-framing="${place.framing}" data-section="${place.section}"`,
  };
}
