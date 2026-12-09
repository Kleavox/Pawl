import type { DeployEnvironment } from "@pawl/protocol";

export interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  ENVIRONMENT: DeployEnvironment;
  BUILD?: string;
  PUBLIC_ORIGIN: string;
  ROOT_DOMAIN: string;
  FROM_EMAIL: string;
  RESEND_API_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  IP_HASH_SECRET?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GITHUB_CLIENT_ID?: string;
  GITHUB_CLIENT_SECRET?: string;
  OIDC_KEY_A?: string;
  OIDC_KEY_B?: string;
  OIDC_KEY_C?: string;
  OIDC_SUB_SECRET?: string;
  AUTHORIZE_RATE_LIMIT?: RateLimit;
  TOKEN_RATE_LIMIT?: RateLimit;
  SIGNIN_RATE_LIMIT?: RateLimit;
  SIGNIN_TRY_LIMIT?: RateLimit;
  SIGNIN_FAILURE_LIMIT?: RateLimit;
}
