import { findClient } from "../oidc/clients";
import { apiError, type PassApp } from "./shared";

function parsed(address: string | undefined): URL | null {
  try {
    return address === undefined ? null : new URL(address);
  } catch {
    return null;
  }
}

function webOrigin(address: URL | null): string | null {
  return address?.protocol === "https:" || address?.protocol === "http:"
    ? address.origin
    : null;
}

export function registerClientRoutes(app: PassApp): void {
  app.get("/api/client", async (context) => {
    const client = await findClient(
      context.env,
      context.req.query("client_id") ?? "",
    );
    if (!client) {
      return apiError(context, 404, "unknown_client", "Unknown client.");
    }
    const first = parsed(client.redirectUris[0]);
    return context.json({
      name: client.name,
      host: first?.hostname || null,
      origin: webOrigin(first),
    });
  });
}
