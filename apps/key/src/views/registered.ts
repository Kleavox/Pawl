import { shortDay } from "../when";

export type Trust = "first_party" | "outside";

export type RegisteredClient = {
  id: string;
  name: string;
  homepage: string | null;
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  backchannelLogoutUri: string | null;
  trust: Trust;
  confidential: boolean;
  allowedScopes: string[];
  createdAt: string;
  pkceExemptUntil: string | null;
};

export type Draft = {
  title: string;
  address: string;
  returnTo: string;
  trust: Trust;
  more: string;
  postLogout: string;
  backchannel: string;
  email: boolean;
  profile: boolean;
  confidential: boolean;
  testSuite: boolean;
};

export type Made = { client: RegisteredClient; secret: string | null };

export const EMPTY: Draft = {
  title: "",
  address: "",
  returnTo: "",
  trust: "outside",
  more: "",
  postLogout: "",
  backchannel: "",
  email: true,
  profile: true,
  confidential: true,
  testSuite: false,
};

export function originFrom(address: string): string {
  return address.trim().replace(/\/+$/u, "");
}

export function leadOf(editing: boolean): string {
  return editing ? "Edit app" : "New app";
}

export function draftOf(app: RegisteredClient): Draft {
  return {
    title: app.name,
    address: app.homepage ?? "",
    returnTo: app.redirectUris[0] ?? "",
    trust: app.trust,
    more: app.redirectUris.slice(1).join("\n"),
    postLogout: app.postLogoutRedirectUris.join("\n"),
    backchannel: app.backchannelLogoutUri ?? "",
    email: app.allowedScopes.includes("email"),
    profile: app.allowedScopes.includes("profile"),
    confidential: app.confidential,
    testSuite: false,
  };
}

export function linesOf(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

export function scopesOf(draft: Draft): string[] {
  return [
    "openid",
    ...(draft.email ? ["email"] : []),
    ...(draft.profile ? ["profile"] : []),
  ];
}

export function suiteOffered(draft: Draft): boolean {
  return draft.trust === "outside" && draft.confidential;
}

export function pkceLine(app: RegisteredClient): string | null {
  return app.pkceExemptUntil !== null &&
    Date.parse(app.pkceExemptUntil) > Date.now()
    ? `no PKCE until ${shortDay(app.pkceExemptUntil, "utc")}`
    : null;
}
