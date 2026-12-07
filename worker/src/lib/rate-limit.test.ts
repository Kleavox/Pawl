import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../env";
import { migratedDb, type TestDb } from "../oidc/db.testkit";
import { hashToken } from "./crypto";
import { rateLimit } from "./rate-limit";

let db: TestDb;
let env: Env;

beforeEach(() => {
  vi.useFakeTimers({
    now: Date.parse("2026-10-01T00:00:00Z"),
    toFake: ["Date"],
  });
  db = migratedDb();
  env = { DB: db.DB } as unknown as Env;
});

afterEach(() => {
  vi.useRealTimers();
});

function rows(): number {
  return (
    db.sqlite.prepare("SELECT count(*) AS n FROM rate_hits").get() as {
      n: number;
    }
  ).n;
}

describe("rate limit", () => {
  it("lets exactly the limit through in a window, then refuses with the time left", async () => {
    for (let call = 0; call < 3; call += 1) {
      await expect(rateLimit(env, "x", "a", 3, 60)).resolves.toMatchObject({
        allowed: true,
      });
    }
    vi.advanceTimersByTime(20_000);
    await expect(rateLimit(env, "x", "a", 3, 60)).resolves.toEqual({
      allowed: false,
      retryAfter: 40,
    });
  });

  it("starts over in the next window", async () => {
    await rateLimit(env, "x", "a", 1, 60);
    await expect(rateLimit(env, "x", "a", 1, 60)).resolves.toMatchObject({
      allowed: false,
    });
    vi.advanceTimersByTime(60_000);
    await expect(rateLimit(env, "x", "a", 1, 60)).resolves.toMatchObject({
      allowed: true,
    });
  });

  it("counts each scope and each subject apart, and stores no subject in the clear", async () => {
    await rateLimit(env, "x", "a@example.com", 1, 60);
    await expect(
      rateLimit(env, "y", "a@example.com", 1, 60),
    ).resolves.toMatchObject({
      allowed: true,
    });
    await expect(
      rateLimit(env, "x", "b@example.com", 1, 60),
    ).resolves.toMatchObject({
      allowed: true,
    });
    const keys = db.sqlite.prepare("SELECT key FROM rate_hits").all() as {
      key: string;
    }[];
    expect(keys.map((row) => row.key).join(" ")).not.toContain("example.com");
  });

  it("keys an address with a secret of ours, so no stored key can be undone by trying every address", async () => {
    const address = "203.0.113.9";
    env = { DB: db.DB, IP_HASH_SECRET: "one" } as unknown as Env;
    await rateLimit(env, "x", address, 3, 60);
    await rateLimit(env, "x", address, 3, 60);

    const stored = db.sqlite
      .prepare("SELECT key, hits FROM rate_hits")
      .all() as {
      key: string;
      hits: number;
    }[];
    expect(stored).toHaveLength(1);
    expect(stored[0]!.hits).toBe(2);
    expect(stored[0]!.key).not.toContain(await hashToken(address));
    expect(stored[0]!.key).not.toContain(address);

    await rateLimit(
      { DB: db.DB, IP_HASH_SECRET: "two" } as unknown as Env,
      "x",
      address,
      3,
      60,
    );
    expect(rows()).toBe(2);
  });

  it("refuses to count in production without the secret, instead of keying with a name anyone can read", async () => {
    env = { DB: db.DB, ENVIRONMENT: "production" } as unknown as Env;

    await expect(rateLimit(env, "x", "203.0.113.9", 3, 60)).rejects.toThrow(
      "IP_HASH_SECRET is required in production",
    );
    expect(rows()).toBe(0);
  });

  it("forgets a window once it is over", async () => {
    await rateLimit(env, "x", "a", 1, 60);
    await rateLimit(env, "x", "b", 1, 60);
    expect(rows()).toBe(2);
    vi.advanceTimersByTime(60_000);
    await rateLimit(env, "x", "c", 1, 60);
    expect(rows()).toBe(1);
  });

  it("does not lose a count when calls arrive together", async () => {
    const answers = await Promise.all(
      Array.from({ length: 5 }, () => rateLimit(env, "x", "a", 3, 60)),
    );
    expect(answers.filter((answer) => answer.allowed)).toHaveLength(3);
  });
});
