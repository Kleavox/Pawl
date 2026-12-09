import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Env } from "../env";
import { migratedDb, type TestDb } from "../oidc/db.testkit";
import {
  claimEphemeral,
  getEphemeral,
  putEphemeral,
  takeEphemeral,
} from "./ephemeral";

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

describe("short-lived records", () => {
  it("keeps a value until its time is up", async () => {
    await putEphemeral(env, "k", { scope: "basic" }, 60);
    await expect(getEphemeral(env, "k")).resolves.toEqual({ scope: "basic" });
    vi.advanceTimersByTime(59_999);
    await expect(getEphemeral(env, "k")).resolves.toEqual({ scope: "basic" });
    vi.advanceTimersByTime(1);
    await expect(getEphemeral(env, "k")).resolves.toBeNull();
  });

  it("knows nothing it was not given", async () => {
    await expect(getEphemeral(env, "nope")).resolves.toBeNull();
    await expect(takeEphemeral(env, "nope")).resolves.toBeNull();
  });

  it("hands a value over once", async () => {
    await putEphemeral(env, "k", { provider: "google" }, 60);
    await expect(takeEphemeral(env, "k")).resolves.toEqual({
      provider: "google",
    });
    await expect(takeEphemeral(env, "k")).resolves.toBeNull();
    await expect(getEphemeral(env, "k")).resolves.toBeNull();
  });

  it("will not hand over a value whose time is up", async () => {
    await putEphemeral(env, "k", 1, 10);
    vi.advanceTimersByTime(10_000);
    await expect(takeEphemeral(env, "k")).resolves.toBeNull();
  });

  it("replaces a value put again under the same key", async () => {
    await putEphemeral(env, "k", "first", 10);
    await putEphemeral(env, "k", "second", 60);
    vi.advanceTimersByTime(30_000);
    await expect(getEphemeral(env, "k")).resolves.toBe("second");
  });

  it("sweeps what has lapsed whenever it writes", async () => {
    await putEphemeral(env, "old", 1, 10);
    vi.advanceTimersByTime(10_000);
    await putEphemeral(env, "new", 2, 10);
    const keys = db.sqlite.prepare("SELECT key FROM ephemeral").all();
    expect(keys).toEqual([{ key: "new" }]);
  });
});

describe("a claim", () => {
  it("goes to the first caller, and to nobody else while it holds", async () => {
    await expect(claimEphemeral(env, "k", 60)).resolves.toBe(true);
    await expect(claimEphemeral(env, "k", 60)).resolves.toBe(false);
    vi.advanceTimersByTime(59_999);
    await expect(claimEphemeral(env, "k", 60)).resolves.toBe(false);
  });

  it("is open again the moment its time is up, and then holds for the new time", async () => {
    await claimEphemeral(env, "k", 60);
    vi.advanceTimersByTime(60_000);
    await expect(claimEphemeral(env, "k", 30)).resolves.toBe(true);
    vi.advanceTimersByTime(29_999);
    await expect(claimEphemeral(env, "k", 30)).resolves.toBe(false);
    vi.advanceTimersByTime(1);
    await expect(claimEphemeral(env, "k", 30)).resolves.toBe(true);
  });

  it("does not extend a claim that is still held", async () => {
    await claimEphemeral(env, "k", 10);
    vi.advanceTimersByTime(9_000);
    await expect(claimEphemeral(env, "k", 600)).resolves.toBe(false);
    vi.advanceTimersByTime(1_000);
    await expect(claimEphemeral(env, "k", 10)).resolves.toBe(true);
  });

  it("is kept apart per key", async () => {
    await expect(claimEphemeral(env, "a", 60)).resolves.toBe(true);
    await expect(claimEphemeral(env, "b", 60)).resolves.toBe(true);
    await expect(claimEphemeral(env, "a", 60)).resolves.toBe(false);
  });

  it("goes to exactly one of many simultaneous callers", async () => {
    const all = await Promise.all(
      Array.from({ length: 12 }, () => claimEphemeral(env, "k", 60)),
    );
    expect(all.filter(Boolean)).toHaveLength(1);
  });
});
