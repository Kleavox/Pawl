import { shortDay } from "../when";

export type Trust = "first_party" | "outside";

export type Access = "everyone" | "owner" | "listed";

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
  access: Access;
  allowedEmails: string[];
  requirePasskey: boolean;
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
  access: Access;
  people: string;
  requirePasskey: boolean;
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
  access: "everyone",
  people: "",
  requirePasskey: false,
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
    access: app.access,
    people: app.allowedEmails.join("\n"),
    requirePasskey: app.requirePasskey,
  };
}

function linesOf(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
}

function scopesOf(draft: Draft): string[] {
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

export function accessLine(app: RegisteredClient): string | null {
  if (app.access === "owner") return "owner only";
  return app.access === "listed" ? `${app.allowedEmails.length} listed` : null;
}

export function settingsOf(draft: Draft) {
  const backchannel = draft.backchannel.trim();
  return {
    name: draft.title.trim(),
    homepage: draft.address.trim() === "" ? null : originFrom(draft.address),
    redirectUris: [draft.returnTo.trim(), ...linesOf(draft.more)],
    postLogoutRedirectUris: linesOf(draft.postLogout),
    backchannelLogoutUri: backchannel === "" ? null : backchannel,
    allowedScopes: scopesOf(draft),
    access: draft.access,
    allowedEmails: draft.access === "listed" ? linesOf(draft.people) : [],
    requirePasskey: draft.requirePasskey,
  };
}
