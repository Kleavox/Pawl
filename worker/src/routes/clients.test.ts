import { beforeEach, describe, expect, it } from "vitest";

import app from "../app";
import type { Env } from "../env";
import { migratedDb, seedClient, type TestDb } from "../oidc/db.testkit";

const ORIGIN = "https://pawl.product.test";

let db: TestDb;
let env: Env;

function ask(path: string, init: RequestInit = {}) {
  return app.request(new Request(`${ORIGIN}${path}`, init), undefined, env);
}

beforeEach(() => {
  db = migratedDb();
  seedClient(db, {
    id: "notes",
    name: "Notes",
    redirectUris: [
      "https://notes.example.test:8443/callback",
      "https://other.example.test/callback",
    ],
    firstParty: true,
  });
  seedClient(db, {
    id: "docs",
    name: "Docs",
    redirectUris: ["http://127.0.0.1:3000/cb"],
    firstParty: false,
  });
  env = {
    ENVIRONMENT: "development",
    PUBLIC_ORIGIN: ORIGIN,
    ROOT_DOMAIN: "product.test",
    DB: db.DB,
    ASSETS: { fetch: async () => new Response("asset") },
  } as unknown as Env;
});

describe("asking who a client is", () => {
  it("answers the name, the host and the origin of the first redirect address", async () => {
    const response = await ask("/api/client?client_id=notes");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      name: "Notes",
      host: "notes.example.test",
      origin: "https://notes.example.test:8443",
    });
  });

  it("answers a loopback client by its host without a port, and its origin over http", async () => {
    const response = await ask("/api/client?client_id=docs");
    expect(await response.json()).toEqual({
      name: "Docs",
      host: "127.0.0.1",
      origin: "http://127.0.0.1:3000",
    });
  });

  it("answers no host and no origin when the redirect address has none, as a custom scheme has not", async () => {
    seedClient(db, {
      id: "mobile",
      name: "Mobile",
      redirectUris: ["com.example.app:/callback"],
      firstParty: false,
    });
    const response = await ask("/api/client?client_id=mobile");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      name: "Mobile",
      host: null,
      origin: null,
    });
  });

  it("answers nothing else about the client", async () => {
    const body = (await (await ask("/api/client?client_id=notes")).json()) as {
      [key: string]: unknown;
    };
    expect(Object.keys(body).sort()).toEqual(["host", "name", "origin"]);
  });

  it.each([
    ["an id nobody registered", "/api/client?client_id=nobody"],
    ["no id", "/api/client"],
    ["an empty id", "/api/client?client_id="],
  ])("answers 404 unknown_client for %s", async (_label, path) => {
    const response = await ask(path);
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: "unknown_client" });
  });

  it("answers 404 for a client that was disabled or not yet approved", async () => {
    db.sqlite
      .prepare(
        "UPDATE oauth_clients SET disabled_at = '2026-12-01' WHERE id = 'notes'",
      )
      .run();
    db.sqlite
      .prepare("UPDATE oauth_clients SET approved_at = NULL WHERE id = 'docs'")
      .run();
    for (const id of ["notes", "docs"]) {
      expect((await ask(`/api/client?client_id=${id}`)).status, id).toBe(404);
    }
  });

  it("gives another site no leave to read it", async () => {
    const response = await ask("/api/client?client_id=notes", {
      headers: { origin: "https://evil.test" },
    });
    expect(response.status).toBe(200);
    for (const [name] of response.headers) {
      expect(name.startsWith("access-control-"), name).toBe(false);
    }
    expect(response.headers.get("cross-origin-resource-policy")).toBe(
      "same-origin",
    );
  });

  it("answers a preflight from another site with no leave either", async () => {
    const response = await ask("/api/client?client_id=notes", {
      method: "OPTIONS",
      headers: {
        origin: "https://evil.test",
        "access-control-request-method": "GET",
      },
    });
    expect(response.headers.get("access-control-allow-origin")).toBeNull();
  });
});
