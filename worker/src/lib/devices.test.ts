import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { migratedDb, seedUser, type TestDb } from "../oidc/db.testkit";
import { hashToken } from "./crypto";
import { noteDevice } from "./devices";

const ORIGIN = "https://pawl.product.test";
const START = Date.parse("2026-12-06T09:30:15.000Z");
const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";

interface Mail {
  from: string;
  to: string;
  subject: string;
  text?: string;
  html?: string;
}

let db: TestDb;
let env: Env;
let mail: Mail[];
let pending: Promise<unknown>[];
let ctx: ExecutionContext;

function request(
  options: {
    cookie?: string;
    place?: { city: string; country: string };
  } = {},
): Request {
  const made = new Request(`${ORIGIN}/api/login`, {
    method: "POST",
    headers: {
      "user-agent": CHROME,
      ...(options.cookie ? { cookie: options.cookie } : {}),
    },
  });
  if (options.place) {
    Object.defineProperty(made, "cf", { value: options.place });
  }
  return made;
}

async function arrived(): Promise<void> {
  await Promise.all(pending);
}

function cookieValue(setCookie: string | null): string {
  return setCookie!.split(";")[0]!.split("=")[1]!;
}

function devices(userId: string) {
  return db.sqlite
    .prepare("SELECT device_hash FROM known_devices WHERE user_id = ?")
    .all(userId) as Array<{ device_hash: string }>;
}

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ["Date"] });
  db = migratedDb();
  seedUser(db, { id: "u1", email: "ana@product.test", username: "ana" });
  seedUser(db, { id: "u2", email: "budi@product.test", username: "budi" });
  env = {
    ENVIRONMENT: "production",
    PUBLIC_ORIGIN: ORIGIN,
    ROOT_DOMAIN: "product.test",
    FROM_EMAIL: "Pawl <no-reply@product.test>",
    RESEND_API_KEY: "test",
    DB: db.DB,
  } as unknown as Env;
  mail = [];
  pending = [];
  ctx = {
    waitUntil: (promise: Promise<unknown>) => {
      pending.push(promise);
    },
    passThroughOnException: () => undefined,
  } as unknown as ExecutionContext;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: unknown, init?: RequestInit) => {
      mail.push(JSON.parse(String(init?.body)));
      return new Response("{}", { status: 200 });
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("noting the device of a sign-in", () => {
  it("sends nothing for the first sign-in ever, and hands the browser a cookie", async () => {
    const cookie = await noteDevice(env, ctx, request(), "u1", "password");
    await arrived();

    expect(cookie).toMatch(/^__Host-device=/u);
    expect(devices("u1")).toHaveLength(1);
    expect(mail).toEqual([]);
  });

  it("sends one plain email when a new cookie signs in a second time", async () => {
    await noteDevice(env, ctx, request(), "u1", "password");
    await noteDevice(
      env,
      ctx,
      request({ place: { city: "Jakarta", country: "ID" } }),
      "u1",
      "code",
    );
    await arrived();

    expect(devices("u1")).toHaveLength(2);
    expect(mail).toHaveLength(1);
    const [sent] = mail;
    expect(sent).toMatchObject({
      from: "Pawl <no-reply@product.test>",
      to: "ana@product.test",
      subject: "New sign-in to your Pawl key",
    });
    expect(sent).not.toHaveProperty("html");
    const lines = sent!.text!.split("\n");
    expect(lines).toContain("Device: Chrome on Windows");
    expect(lines).toContain("Where: Jakarta, ID");
    expect(lines).toContain("When: 2026-12-06 09:30 UTC+00:00");
    expect(lines).toContain("How: Email code");
    expect(lines).toContain(`${ORIGIN}/key/devices`);
  });

  it("carries no link but the typed-out address of the devices page", async () => {
    await noteDevice(env, ctx, request(), "u1", "google");
    await noteDevice(env, ctx, request(), "u1", "google");
    await arrived();

    expect(mail[0]!.text!.match(/https?:\/\/\S+/gu)).toEqual([
      `${ORIGIN}/key/devices`,
    ]);
  });

  it("says unknown where the request tells neither the device nor the place", async () => {
    await noteDevice(env, ctx, request(), "u1", "passkey");
    const bare = new Request(`${ORIGIN}/api/login`, { method: "POST" });
    await noteDevice(env, ctx, bare, "u1", "passkey");
    await arrived();

    const lines = mail[0]!.text!.split("\n");
    expect(lines).toContain("Device: unknown");
    expect(lines).toContain("Where: unknown");
    expect(lines).toContain("How: Passkey");
  });

  it("sends nothing when the same cookie signs in again", async () => {
    const first = await noteDevice(env, ctx, request(), "u1", "password");
    const cookie = `__Host-device=${cookieValue(first)}`;
    await noteDevice(env, ctx, request(), "u1", "password");
    const again = await noteDevice(
      env,
      ctx,
      request({ cookie }),
      "u1",
      "password",
    );
    await arrived();

    expect(again).toBeNull();
    expect(devices("u1")).toHaveLength(2);
    expect(mail).toHaveLength(1);
  });

  it("sets a cookie of exactly the agreed attributes", async () => {
    const cookie = await noteDevice(env, ctx, request(), "u1", "password");

    expect(cookie).toMatch(
      /^__Host-device=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; Secure; SameSite=Lax; Max-Age=31536000$/u,
    );
  });

  it("makes every cookie from 32 random bytes", async () => {
    const first = cookieValue(
      await noteDevice(env, ctx, request(), "u1", "password"),
    );
    const second = cookieValue(
      await noteDevice(env, ctx, request(), "u2", "password"),
    );

    expect(Buffer.from(first, "base64url")).toHaveLength(32);
    expect(first).not.toBe(second);
  });

  it("keeps the hash of the cookie and not the cookie", async () => {
    const value = cookieValue(
      await noteDevice(env, ctx, request(), "u1", "password"),
    );

    expect(devices("u1")).toEqual([{ device_hash: await hashToken(value) }]);
    expect(
      JSON.stringify(db.sqlite.prepare("SELECT * FROM known_devices").all()),
    ).not.toContain(value);
  });

  it("counts a cookie from another account's sign-in as new, and its first sign-in as no news", async () => {
    const value = cookieValue(
      await noteDevice(env, ctx, request(), "u1", "password"),
    );
    const cookie = `__Host-device=${value}`;

    const given = await noteDevice(
      env,
      ctx,
      request({ cookie }),
      "u2",
      "password",
    );
    await arrived();

    expect(given).toBeNull();
    expect(devices("u2")).toEqual([{ device_hash: await hashToken(value) }]);
    expect(mail).toEqual([]);

    await noteDevice(env, ctx, request(), "u2", "password");
    await arrived();
    expect(mail).toHaveLength(1);
    expect(mail[0]!.to).toBe("budi@product.test");
  });

  it("takes a cookie that is not 32 bytes of base64url for no cookie", async () => {
    for (const bad of [
      "short",
      "x".repeat(43) + "!",
      "a".repeat(200),
      "%E0%A4%A",
    ]) {
      const given = await noteDevice(
        env,
        ctx,
        request({ cookie: `__Host-device=${bad}` }),
        "u1",
        "password",
      );
      expect(given, bad).toMatch(/^__Host-device=[A-Za-z0-9_-]{43};/u);
    }
    expect(devices("u1")).toHaveLength(4);
  });

  it("does not wait for the mail", async () => {
    await noteDevice(env, ctx, request(), "u1", "password");
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => undefined)),
    );

    await expect(
      noteDevice(env, ctx, request(), "u1", "password"),
    ).resolves.toMatch(/^__Host-device=/u);
    expect(pending).toHaveLength(1);
  });

  it("logs a mail that fails and lets the sign-in go on", async () => {
    const failure = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    await noteDevice(env, ctx, request(), "u1", "password");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("no", { status: 500 })),
    );

    await expect(
      noteDevice(env, ctx, request(), "u1", "password"),
    ).resolves.toMatch(/^__Host-device=/u);
    await expect(arrived()).resolves.toBeUndefined();
    expect(failure.mock.calls).toEqual([["[device email]", "Error"]]);
    expect(devices("u1")).toHaveLength(2);
  });
});
