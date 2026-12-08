import type { Env } from "../env";

export function siteOf(env: Env): { issuer: string; build: string } {
  return { issuer: env.PUBLIC_ORIGIN, build: env.BUILD ?? "dev" };
}
