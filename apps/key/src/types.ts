import type { Identity } from "@pawl/protocol";
export type { DeviceSession } from "@pawl/protocol";

export type Mode = "login" | "register" | "forgot";

export interface SessionResponse {
  authenticated: boolean;
  user?: Identity;
  expiresAt?: string;
}

export interface OAuthProviders {
  google: boolean;
  github: boolean;
}

export interface ConnectedApp {
  clientId: string;
  name: string;
  homepage: string | null;
  sector: string;
  scopes: string[];
  createdAt: string;
}

export interface Passkey {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface SignIn {
  rev: string;
  place: string | null;
  method: "password" | "code" | "google" | "github" | "passkey";
  at: string;
}
