export type Trust = "first_party" | "outside";

export type RegisteredClient = {
  id: string;
  name: string;
  homepage: string | null;
  redirectUris: string[];
  trust: Trust;
  confidential: boolean;
  createdAt: string;
};

export type Draft = {
  title: string;
  address: string;
  returnTo: string;
  trust: Trust;
};

export type Made = { client: RegisteredClient; secret: string | null };

export function leadOf(editing: boolean): string {
  return editing ? "Edit app" : "New app";
}
