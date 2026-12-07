import { Hono } from "hono";

import { ownHeaders } from "./headers";
import { registerAccountRoutes } from "./routes/account";
import { registerAuthRoutes } from "./routes/auth";
import { registerConfirmRoutes } from "./routes/confirm";
import { registerGrantRoutes } from "./routes/grants";
import { registerOAuthRoutes } from "./routes/oauth";
import { registerOtpRoutes } from "./routes/otp";
import { registerOidcRoutes } from "./routes/oidc";
import { registerPasskeyRoutes } from "./routes/passkeys";
import { registerRegistryRoutes } from "./routes/registry";
import { apiError, type AppEnv } from "./routes/shared";
import { registerWellKnownRoutes } from "./routes/well-known";

const MIGRATED_TABLES = [
  "users",
  "identities",
  "verification_tokens",
  "auth_events",
  "passwords",
  "sessions",
  "passkeys",
  "webauthn_challenges",
  "known_devices",
  "settings",
  "otp_codes",
  "ephemeral",
  "rate_hits",
  "oauth_clients",
  "oauth_grants",
  "oauth_codes",
  "oauth_refresh_tokens",
  "session_clients",
];

const app = new Hono<AppEnv>();

app.onError((cause, context) => {
  console.error("[pass]", cause);
  if (/no such table/i.test(String(cause))) {
    return context.json(
      {
        code: "service_not_ready",
        message: "Pass database migrations have not been applied.",
      },
      503,
    );
  }
  return context.json(
    {
      code: "internal_error",
      message: "Pass could not complete the request.",
    },
    500,
  );
});

app.use("*", ownHeaders({ referrerPolicy: "same-origin" }));

app.use("/api/*", async (context, next) => {
  if (!["POST", "PUT", "PATCH", "DELETE"].includes(context.req.method)) {
    return next();
  }

  const contentType = context.req.header("content-type") ?? "";
  if (!contentType.toLowerCase().startsWith("application/json")) {
    return apiError(
      context,
      415,
      "unsupported_media_type",
      "Use application/json.",
    );
  }

  const origin = context.req.header("origin");
  const requestOrigin = new URL(context.req.url).origin;
  const trustedOrigins = new Set([context.env.PUBLIC_ORIGIN, requestOrigin]);

  if (
    (origin && !trustedOrigins.has(origin)) ||
    (!origin && context.env.ENVIRONMENT === "production")
  ) {
    return apiError(context, 403, "invalid_origin", "Request origin rejected.");
  }

  const referer = context.req.header("referer");
  if (
    context.env.ENVIRONMENT === "production" &&
    referer &&
    !referer.startsWith(context.env.PUBLIC_ORIGIN) &&
    !referer.startsWith(requestOrigin)
  ) {
    return apiError(
      context,
      403,
      "invalid_referer",
      "Cross-site request blocked.",
    );
  }

  return next();
});

app.get("/health", (context) =>
  context.json({ service: "pawl", status: "ok" }),
);

app.get("/ready", async (context) => {
  const result = await context.env.DB.prepare(
    `SELECT COUNT(*) AS total
     FROM sqlite_master
     WHERE type = 'table'
       AND name IN (${MIGRATED_TABLES.map((name) => `'${name}'`).join(", ")})`,
  ).first<{ total: number }>();
  const ready = result?.total === MIGRATED_TABLES.length;
  return context.json(
    { service: "pawl", status: ready ? "ready" : "migration_required" },
    ready ? 200 : 503,
  );
});

registerOAuthRoutes(app);
registerGrantRoutes(app);
registerAccountRoutes(app);
registerRegistryRoutes(app);
registerAuthRoutes(app);
registerConfirmRoutes(app);
registerPasskeyRoutes(app);
registerOtpRoutes(app);
registerWellKnownRoutes(app);
registerOidcRoutes(app);

app.all("*", async (context) => {
  const request = context.req.raw;
  const asset = await context.env.ASSETS.fetch(request);
  const page =
    ["GET", "HEAD"].includes(request.method) &&
    (request.headers.get("accept") ?? "").includes("text/html");
  if (asset.status !== 404 || !page) return asset;
  return context.env.ASSETS.fetch(
    new Request(new URL("/", request.url), request),
  );
});

export default app;
