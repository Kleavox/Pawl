import type { SessionIdentity } from "@pawl/protocol";
import type { MiddlewareHandler } from "hono";
import { z } from "zod";

import { requireConfirmed } from "../lib/guard-confirmed";
import { SUPPORTED_SCOPES } from "../oidc/clients";
import {
  disableClient,
  getClient,
  InvalidClient,
  listClients,
  registerClient,
  updateClient,
  type NewClient,
} from "../oidc/registry";
import {
  apiError,
  currentSession,
  firstIssue,
  safeAudit,
  type AppContext,
  type AppEnv,
  type PassApp,
} from "./shared";

const client = z
  .object({
    name: z.string({ error: "Give the client a name." }),
    homepage: z.string().nullable(),
    redirectUris: z.array(z.string(), {
      error: "Give the client its redirect addresses.",
    }),
    postLogoutRedirectUris: z.array(z.string()),
    backchannelLogoutUri: z.string().nullable(),
    confidential: z.boolean(),
    trust: z.enum(["first_party", "outside"], {
      error: "Trust is first_party or outside.",
    }),
    allowedScopes: z.array(z.string()),
    testSuite: z.boolean(),
    access: z.enum(["everyone", "owner", "listed"], {
      error: "Access is everyone, owner or listed.",
    }),
    allowedEmails: z.array(z.string()),
    requirePasskey: z.boolean(),
  })
  .strict();

const registration = client
  .partial()
  .required({ name: true, redirectUris: true });
const changes = client.omit({ trust: true }).partial();

const DEFAULTS: Omit<NewClient, "name" | "redirectUris"> = {
  homepage: null,
  postLogoutRedirectUris: [],
  backchannelLogoutUri: null,
  confidential: true,
  trust: "outside",
  allowedScopes: SUPPORTED_SCOPES,
};

async function owner(context: AppContext): Promise<SessionIdentity | Response> {
  const session = await currentSession(context);
  if (!session) {
    return apiError(context, 401, "unauthorized", "Sign in first.");
  }
  if (session.identity.role !== "ADMIN") {
    return apiError(
      context,
      403,
      "forbidden",
      "Only the owner can manage clients.",
    );
  }
  return session;
}

const ownerOnly: MiddlewareHandler<AppEnv> = async (context, next) => {
  const session = await owner(context);
  if (session instanceof Response) return session;
  await next();
};

async function json(context: AppContext): Promise<unknown> {
  try {
    return await context.req.json();
  } catch {
    return undefined;
  }
}

function invalid(context: AppContext, cause: unknown): Response {
  if (cause instanceof InvalidClient) {
    return apiError(context, 400, "invalid_input", cause.message);
  }
  throw cause;
}

export function registerRegistryRoutes(app: PassApp): void {
  app.get("/api/registry/clients", async (context) => {
    const session = await owner(context);
    if (session instanceof Response) return session;
    context.header("Cache-Control", "no-store");
    return context.json({ clients: await listClients(context.env) });
  });

  app.post(
    "/api/registry/clients",
    ownerOnly,
    requireConfirmed(),
    async (context) => {
      const session = await owner(context);
      if (session instanceof Response) return session;
      const body = registration.safeParse(await json(context));
      if (!body.success) {
        return apiError(context, 400, "invalid_input", firstIssue(body.error));
      }
      try {
        const { id, secret } = await registerClient(
          context.env,
          { ...DEFAULTS, ...body.data },
          session.identity.id,
        );
        await safeAudit(context.env, {
          userId: session.identity.id,
          type: "client_registered",
          request: context.req.raw,
          metadata: {
            id,
            trust: body.data.trust ?? DEFAULTS.trust,
            testSuite: body.data.testSuite ?? false,
          },
        });
        context.header("Cache-Control", "no-store");
        return context.json(
          { client: await getClient(context.env, id), secret },
          201,
        );
      } catch (cause) {
        return invalid(context, cause);
      }
    },
  );

  app.patch(
    "/api/registry/clients/:id",
    ownerOnly,
    requireConfirmed(),
    async (context) => {
      const session = await owner(context);
      if (session instanceof Response) return session;
      const id = context.req.param("id");
      const body = changes.safeParse(await json(context));
      if (!body.success) {
        return apiError(context, 400, "invalid_input", firstIssue(body.error));
      }
      try {
        if (!(await updateClient(context.env, id, body.data))) {
          return apiError(context, 404, "not_found", "No client has that id.");
        }
      } catch (cause) {
        return invalid(context, cause);
      }
      await safeAudit(context.env, {
        userId: session.identity.id,
        type: "client_updated",
        request: context.req.raw,
        metadata: { id, fields: Object.keys(body.data) },
      });
      return context.json({ client: await getClient(context.env, id) });
    },
  );

  app.delete(
    "/api/registry/clients/:id",
    ownerOnly,
    requireConfirmed(),
    async (context) => {
      const session = await owner(context);
      if (session instanceof Response) return session;
      const id = context.req.param("id");
      if (!(await disableClient(context.env, id))) {
        return apiError(context, 404, "not_found", "No client has that id.");
      }
      await safeAudit(context.env, {
        userId: session.identity.id,
        type: "client_disabled",
        request: context.req.raw,
        metadata: { id },
      });
      return context.body(null, 204);
    },
  );
}
