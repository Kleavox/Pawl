import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Env } from "../env";
import { migratedDb } from "./db.testkit";
import { markerSpent, mintMarker, readMarker, spendMarker } from "./reauth";

const START = Date.parse("2026-12-07T00:00:00.000Z");
const MINUTE = 60 * 1000;
const QUERY = "client_id=notes&state=s-1&prompt=login";
const env = {
  ENVIRONMENT: "production",
  IP_HASH_SECRET: "marker-secret",
} as unknown as Env;

beforeEach(() => {
  vi.useFakeTimers({ now: START, toFake: ["Date"] });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a re-authentication marker", () => {
  it("is the time it was minted, a dot and a 256-bit tag", async () => {
    const marker = await mintMarker(env, START, QUERY);
    expect(marker).toMatch(new RegExp(`^${START}\\.[A-Za-z0-9_-]{43}$`, "u"));
  });

  it("reads back as the time it was minted, for the query it was minted for", async () => {
    const marker = await mintMarker(env, START, QUERY);
    expect(await readMarker(env, marker, QUERY)).toBe(START);
  });

  it("is the same tag for the same time and query, another for any change", async () => {
    const marker = await mintMarker(env, START, QUERY);
    expect(await mintMarker(env, START, QUERY)).toBe(marker);
    expect(await mintMarker(env, START + 1, QUERY)).not.toBe(marker);
    expect(await mintMarker(env, START, `${QUERY}&x=1`)).not.toBe(marker);
  });

  it("is refused for another query, even one differing by a character", async () => {
    const marker = await mintMarker(env, START, QUERY);
    expect(await readMarker(env, marker, `${QUERY}x`)).toBeNull();
    expect(await readMarker(env, marker, "client_id=notes")).toBeNull();
    expect(await readMarker(env, marker, "")).toBeNull();
  });

  it("is refused once its tag is touched", async () => {
    const marker = await mintMarker(env, START, QUERY);
    const [after, tag] = marker.split(".") as [string, string];
    const flipped = `${tag.slice(0, -1)}${tag.endsWith("A") ? "B" : "A"}`;
    expect(await readMarker(env, `${after}.${flipped}`, QUERY)).toBeNull();
    expect(await readMarker(env, `${after}.${tag.slice(1)}`, QUERY)).toBeNull();
    expect(await readMarker(env, `${after}.${tag}A`, QUERY)).toBeNull();
  });

  it("is refused when its time is changed to a later one, which would shorten the proof asked for", async () => {
    const marker = await mintMarker(env, START, QUERY);
    const tag = marker.split(".")[1]!;
    expect(await readMarker(env, `${START + 1}.${tag}`, QUERY)).toBeNull();
    expect(await readMarker(env, `${START - 1}.${tag}`, QUERY)).toBeNull();
  });

  it("is refused when it is not of the shape", async () => {
    const marker = await mintMarker(env, START, QUERY);
    const tag = marker.split(".")[1]!;
    for (const bad of [
      "",
      ".",
      "abc",
      tag,
      `.${tag}`,
      `${START}.`,
      `0${START}.${tag}`,
      `-1.${tag}`,
      `${START}.${tag}.${tag}`,
      `${START} .${tag}`,
      `${"9".repeat(16)}.${tag}`,
    ]) {
      expect(await readMarker(env, bad, QUERY), JSON.stringify(bad)).toBeNull();
    }
  });

  it("is refused under another secret", async () => {
    const marker = await mintMarker(env, START, QUERY);
    const other = { ...env, IP_HASH_SECRET: "another" } as unknown as Env;
    expect(await readMarker(other, marker, QUERY)).toBeNull();
  });

  it("holds for ten minutes and not a millisecond more", async () => {
    const marker = await mintMarker(env, START, QUERY);
    vi.setSystemTime(START + 10 * MINUTE);
    expect(await readMarker(env, marker, QUERY)).toBe(START);
    vi.setSystemTime(START + 10 * MINUTE + 1);
    expect(await readMarker(env, marker, QUERY)).toBeNull();
  });

  it("is refused in production with no secret, rather than made with a known one", async () => {
    const bare = { ENVIRONMENT: "production" } as unknown as Env;
    await expect(mintMarker(bare, START, QUERY)).rejects.toThrow();
    await expect(
      readMarker(bare, `${START}.${"A".repeat(43)}`, QUERY),
    ).rejects.toThrow();
  });
});

describe("spending a re-authentication marker", () => {
  function withDb(): Env {
    return { ...env, DB: migratedDb().DB } as unknown as Env;
  }

  it("lets the first spend through and refuses every other, so one marker yields one code", async () => {
    const live = withDb();
    const marker = await mintMarker(live, START, QUERY);

    expect(await markerSpent(live, marker)).toBe(false);
    expect(await spendMarker(live, marker, QUERY)).toBe(true);
    expect(await markerSpent(live, marker)).toBe(true);
    expect(await spendMarker(live, marker, QUERY)).toBe(false);
  });

  it("lets exactly one of many simultaneous spends through", async () => {
    const live = withDb();
    const marker = await mintMarker(live, START, QUERY);

    const spent = await Promise.all(
      Array.from({ length: 8 }, () => spendMarker(live, marker, QUERY)),
    );

    expect(spent.filter(Boolean)).toHaveLength(1);
  });

  it("claims a marker whose ten minutes ran out between the check and the spend, once only", async () => {
    const live = withDb();
    const marker = await mintMarker(live, START, QUERY);
    expect(await readMarker(live, marker, QUERY)).toBe(START);

    vi.setSystemTime(START + 10 * MINUTE + 1);
    expect(await readMarker(live, marker, QUERY)).toBeNull();
    const spent = await Promise.all([
      spendMarker(live, marker, QUERY),
      spendMarker(live, marker, QUERY),
    ]);

    expect(spent.filter(Boolean)).toHaveLength(1);
    expect(await markerSpent(live, marker)).toBe(true);
    expect(await spendMarker(live, marker, QUERY)).toBe(false);
  });

  it("never yields a code for a marker that is not one, and claims nothing for it", async () => {
    const live = withDb();
    const marker = await mintMarker(live, START, QUERY);
    const tag = marker.split(".")[1]!;

    for (const bad of [
      "",
      "abc",
      tag,
      `${START}.${tag.slice(1)}`,
      `${START + 1}.${tag}`,
      `${START}.${"A".repeat(43)}`,
    ]) {
      expect(await spendMarker(live, bad, QUERY), JSON.stringify(bad)).toBe(
        false,
      );
    }
    expect(await spendMarker(live, marker, `${QUERY}&x=1`)).toBe(false);
    expect(await spendMarker(live, marker, QUERY)).toBe(true);
  });

  it("refuses a marker made under another secret", async () => {
    const live = withDb();
    const foreign = await mintMarker(
      { ...live, IP_HASH_SECRET: "another" } as unknown as Env,
      START,
      QUERY,
    );

    expect(await spendMarker(live, foreign, QUERY)).toBe(false);
  });
});
