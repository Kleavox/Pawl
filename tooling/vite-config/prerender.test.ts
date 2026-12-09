import { describe, expect, it } from "vitest";

import { injectApp, injectPage } from "./prerender";

describe("injectApp", () => {
  it("puts the rendered page where the template's slot is", () => {
    expect(
      injectApp(
        '<body><div id="root"><!--app--></div></body>',
        "<main>m</main>",
      ),
    ).toBe('<body><div id="root"><main>m</main></div></body>');
  });

  it("keeps dollar signs in the page as written", () => {
    expect(injectApp("<!--app-->", "<p>$& $1</p>")).toBe("<p>$& $1</p>");
  });

  it("refuses a template with no slot, so a page is never shipped empty", () => {
    expect(() => injectApp("<body></body>", "<p></p>")).toThrow(/<!--app-->/);
  });
});

describe("injectPage", () => {
  const template =
    '<html lang="en"><head><!--head--></head><body><!--app--></body></html>';

  it("fills the head, the app and the html element's attributes", () => {
    expect(
      injectPage(template, {
        app: "<main>$1</main>",
        head: "<script>a</script>",
        attributes: 'data-framing="B" data-section="2"',
      }),
    ).toBe(
      '<html data-framing="B" data-section="2" lang="en"><head><script>a</script></head><body><main>$1</main></body></html>',
    );
  });

  it("refuses a head with no slot to go in", () => {
    expect(() =>
      injectPage("<html><!--app--></html>", { app: "", head: "<i></i>" }),
    ).toThrow(/<!--head-->/);
  });
});
