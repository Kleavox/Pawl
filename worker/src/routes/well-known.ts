import { securityTxt } from "../lib/security-txt";
import { webfinger } from "../lib/webfinger";
import type { PassApp } from "./shared";

export function registerWellKnownRoutes(app: PassApp): void {
  app.get("/.well-known/security.txt", (context) =>
    context.text(
      securityTxt({
        contact: `privacy@${context.env.ROOT_DOMAIN}`,
        canonical: `${new URL(context.req.url).origin}/.well-known/security.txt`,
        now: new Date(),
      }),
      200,
      { "content-type": "text/plain; charset=utf-8" },
    ),
  );

  app.get("/.well-known/webfinger", (context) =>
    webfinger({
      url: new URL(context.req.url),
      hosts: [
        context.env.ROOT_DOMAIN,
        new URL(context.env.PUBLIC_ORIGIN).hostname,
      ],
      issuer: context.env.PUBLIC_ORIGIN,
    }),
  );
}
