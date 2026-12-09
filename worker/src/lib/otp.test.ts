import { afterEach, describe, expect, it, vi } from "vitest";
import { encodeBase64Url } from "@pawl/crypto";
import { hashSecret, hashToken, hmac } from "./crypto";
import { fakeOtpDb } from "./otp-db.testkit";
import { issueOtp, REST_MS, secondsResting, verifyOtp } from "./otp";

import type { Env } from "../env";

function fakeEnv(): ReturnType<typeof fakeOtpDb> & { env: Env } {
  const made = fakeOtpDb();
  return { ...made, env: { DB: made.DB } as unknown as Env };
}

const MINUTE = 60_000;

function codes(sqlite: ReturnType<typeof fakeOtpDb>["sqlite"]) {
  return sqlite.prepare("SELECT * FROM otp_codes").all() as Array<{
    key: string;
    code_hash: string;
  }>;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("otp", () => {
  it("issues a six digit code", async () => {
    const { env } = fakeEnv();
    expect(await issueOtp(env, "a@example.com")).toMatch(/^\d{6}$/);
  });

  it("accepts the code it issued", async () => {
    const { env } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");
    expect(await verifyOtp(env, "a@example.com", code)).toEqual({
      status: "ok",
    });
  });

  it("keeps a confirmation code apart from a sign-in code for the same address", async () => {
    const { env, sqlite } = fakeEnv();
    const signIn = await issueOtp(env, "a@example.com");
    const confirm = await issueOtp(env, "a@example.com", "confirm");
    expect(codes(sqlite)).toHaveLength(2);
    expect(await verifyOtp(env, "a@example.com", confirm, "confirm")).toEqual({
      status: "ok",
    });
    expect(await verifyOtp(env, "a@example.com", confirm, "confirm")).toEqual({
      status: "expired",
    });
    expect(await verifyOtp(env, "a@example.com", signIn)).toEqual({
      status: "ok",
    });
  });

  it("ignores case and padding in the email", async () => {
    const { env } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");
    expect(await verifyOtp(env, "  A@Example.com ", code)).toEqual({
      status: "ok",
    });
  });

  it("rejects a wrong code and reports the two tries left of three", async () => {
    const { env } = fakeEnv();
    await issueOtp(env, "a@example.com");
    expect(await verifyOtp(env, "a@example.com", "000000")).toEqual({
      status: "wrong",
      attemptsLeft: 2,
      attemptsAllowed: 3,
      restSeconds: REST_MS / 1000,
    });
  });

  it("keeps a real wrong guess when a later guess finds no live code and gives its claim back", async () => {
    vi.useFakeTimers();
    const first = new Date("2026-09-03T00:00:00Z").getTime();
    vi.setSystemTime(first);
    const { env } = fakeEnv();
    await issueOtp(env, "a@example.com");
    expect(await verifyOtp(env, "a@example.com", "000000")).toMatchObject({
      status: "wrong",
      attemptsLeft: 2,
    });
    vi.setSystemTime(first + 11 * MINUTE);
    expect(await verifyOtp(env, "a@example.com", "000000")).toEqual({
      status: "expired",
    });
    await issueOtp(env, "a@example.com");
    expect(
      await verifyOtp(env, "a@example.com", "000000"),
      "the first wrong guess still counts: this is the second, not the first",
    ).toMatchObject({ status: "wrong", attemptsLeft: 1 });
    expect(await verifyOtp(env, "a@example.com", "000000")).toMatchObject({
      status: "rested",
    });
  });

  it("gives back only the claim of a guess that found no code, at any count", async () => {
    vi.useFakeTimers();
    const first = new Date("2026-09-03T00:00:00Z").getTime();
    vi.setSystemTime(first);
    const { env, sqlite } = fakeEnv();
    const failures = (): { failures: number } | undefined =>
      sqlite.prepare("SELECT failures FROM otp_failures").get() as
        { failures: number } | undefined;
    expect(await verifyOtp(env, "a@example.com", "000000")).toEqual({
      status: "expired",
    });
    expect(failures()).toBeUndefined();
    await issueOtp(env, "a@example.com");
    await verifyOtp(env, "a@example.com", "000000");
    await verifyOtp(env, "a@example.com", "000000");
    expect(failures()).toEqual({ failures: 2 });
    vi.setSystemTime(first + 11 * MINUTE);
    await verifyOtp(env, "a@example.com", "000000");
    expect(failures()).toEqual({ failures: 2 });
  });

  it("rests the address on the third wrong code, answering how long, and checks no code while it rests", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-03T00:00:00Z"));
    const { env } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");
    expect(await verifyOtp(env, "a@example.com", "000000")).toMatchObject({
      status: "wrong",
      attemptsLeft: 2,
    });
    vi.setSystemTime(new Date("2026-09-03T00:01:00Z"));
    expect(await verifyOtp(env, "a@example.com", "000000")).toMatchObject({
      status: "wrong",
      attemptsLeft: 1,
    });
    vi.setSystemTime(new Date("2026-09-03T00:02:00Z"));
    expect(await verifyOtp(env, "a@example.com", "000000")).toEqual({
      status: "rested",
      retryAfter: 13 * 60,
    });
    vi.setSystemTime(new Date("2026-09-03T00:05:00Z"));
    expect(
      await verifyOtp(env, "a@example.com", code),
      "the right code is not even looked at while the address rests",
    ).toEqual({ status: "rested", retryAfter: 10 * 60 });
    expect(await secondsResting(env, "a@example.com")).toBe(10 * 60);
  });

  it("does not move the end of the rest when more codes are tried during it", async () => {
    vi.useFakeTimers();
    const first = new Date("2026-09-03T00:00:00Z").getTime();
    vi.setSystemTime(first);
    const { env } = fakeEnv();
    await issueOtp(env, "a@example.com");
    for (let wrong = 0; wrong < 3; wrong += 1) {
      await verifyOtp(env, "a@example.com", "000000");
    }
    vi.setSystemTime(first + 10 * MINUTE);
    await verifyOtp(env, "a@example.com", "000000");
    expect(await secondsResting(env, "a@example.com")).toBe(5 * 60);
  });

  it("rests until fifteen minutes after the first wrong code, whatever came after", async () => {
    vi.useFakeTimers();
    const first = new Date("2026-09-03T00:00:00Z").getTime();
    vi.setSystemTime(first);
    const { env } = fakeEnv();
    await issueOtp(env, "a@example.com");
    await verifyOtp(env, "a@example.com", "000000");
    vi.setSystemTime(first + 10 * MINUTE);
    await issueOtp(env, "a@example.com");
    await verifyOtp(env, "a@example.com", "000000");
    await verifyOtp(env, "a@example.com", "000000");
    expect(await secondsResting(env, "a@example.com")).toBe(5 * 60);
  });

  it("does not give the tries back when a new code is sent", async () => {
    const { env } = fakeEnv();
    await issueOtp(env, "a@example.com");
    await verifyOtp(env, "a@example.com", "000000");
    await verifyOtp(env, "a@example.com", "000000");
    await issueOtp(env, "a@example.com");
    expect(await verifyOtp(env, "a@example.com", "000000")).toMatchObject({
      status: "rested",
    });
    expect(await secondsResting(env, "a@example.com")).not.toBeNull();
  });

  it("clears the count when the right code comes before the third wrong one", async () => {
    const { env } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");
    await verifyOtp(env, "a@example.com", "000000");
    await verifyOtp(env, "a@example.com", "000000");
    expect(await verifyOtp(env, "a@example.com", code)).toEqual({
      status: "ok",
    });
    await issueOtp(env, "a@example.com");
    expect(await verifyOtp(env, "a@example.com", "000000")).toMatchObject({
      status: "wrong",
      attemptsLeft: 2,
    });
  });

  it("works again fifteen minutes after the first wrong code, with a fresh count of three", async () => {
    vi.useFakeTimers();
    const first = new Date("2026-09-03T00:00:00Z").getTime();
    vi.setSystemTime(first);
    const { env } = fakeEnv();
    for (let wrong = 0; wrong < 3; wrong += 1) {
      await issueOtp(env, "a@example.com");
      await verifyOtp(env, "a@example.com", "000000");
    }
    expect(await secondsResting(env, "a@example.com")).toBe(REST_MS / 1000);
    vi.setSystemTime(first + REST_MS - 1000);
    expect(await secondsResting(env, "a@example.com")).toBe(1);
    vi.setSystemTime(first + REST_MS);
    expect(await secondsResting(env, "a@example.com")).toBeNull();
    const code = await issueOtp(env, "a@example.com");
    expect(await verifyOtp(env, "a@example.com", "000000")).toMatchObject({
      status: "wrong",
      attemptsLeft: 2,
    });
    expect(await verifyOtp(env, "a@example.com", code)).toEqual({
      status: "ok",
    });
  });

  it("rests each address and each purpose on its own", async () => {
    const { env } = fakeEnv();
    await issueOtp(env, "a@example.com");
    await issueOtp(env, "b@example.com");
    await issueOtp(env, "a@example.com", "confirm");
    for (let wrong = 0; wrong < 3; wrong += 1) {
      await verifyOtp(env, "a@example.com", "000000");
    }
    expect(await secondsResting(env, "a@example.com")).not.toBeNull();
    expect(await secondsResting(env, "b@example.com")).toBeNull();
    expect(await secondsResting(env, "a@example.com", "confirm")).toBeNull();
    expect(
      await verifyOtp(env, "a@example.com", "000000", "confirm"),
    ).toMatchObject({ status: "wrong", attemptsLeft: 2 });
  });

  it("does not count a code tried when none is waiting, or one that has lapsed", async () => {
    vi.useFakeTimers();
    const issued = new Date("2026-09-03T00:00:00Z").getTime();
    vi.setSystemTime(issued);
    const { env } = fakeEnv();
    for (let tried = 0; tried < 5; tried += 1) {
      expect(await verifyOtp(env, "a@example.com", "000000")).toEqual({
        status: "expired",
      });
    }
    await issueOtp(env, "a@example.com");
    vi.setSystemTime(issued + 11 * MINUTE);
    for (let tried = 0; tried < 5; tried += 1) {
      expect(await verifyOtp(env, "a@example.com", "000000")).toEqual({
        status: "expired",
      });
    }
    expect(await secondsResting(env, "a@example.com")).toBeNull();
    const code = await issueOtp(env, "a@example.com");
    expect(await verifyOtp(env, "a@example.com", "000000")).toMatchObject({
      status: "wrong",
      attemptsLeft: 2,
    });
    expect(await verifyOtp(env, "a@example.com", code)).toEqual({
      status: "ok",
    });
  });

  it("reports expired when no code was issued", async () => {
    const { env } = fakeEnv();
    expect(await verifyOtp(env, "a@example.com", "123456")).toEqual({
      status: "expired",
    });
  });

  it("never invents an attempt count for an expired or rested result", async () => {
    const { env } = fakeEnv();
    const expired = await verifyOtp(env, "a@example.com", "123456");
    expect(expired).not.toHaveProperty("attemptsLeft");

    await issueOtp(env, "b@example.com");
    for (let attempt = 0; attempt < 3; attempt += 1) {
      await verifyOtp(env, "b@example.com", "000000");
    }
    const rested = await verifyOtp(env, "b@example.com", "000000");
    expect(rested).not.toHaveProperty("attemptsLeft");
    expect(rested.status).toBe("rested");
  });

  it("does not store the code in readable form", async () => {
    const { env, sqlite } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");
    expect(JSON.stringify(codes(sqlite))).not.toContain(code);
  });

  it("does not store the email in readable form", async () => {
    const { env, sqlite } = fakeEnv();
    await issueOtp(env, "a@example.com");
    await verifyOtp(env, "a@example.com", "000000");
    expect(
      JSON.stringify([
        ...codes(sqlite),
        ...sqlite.prepare("SELECT * FROM otp_failures").all(),
      ]),
    ).not.toContain("a@example.com");
  });

  it("stores a keyed hash of the code under its own key, so no table of digits can be worked out without the server's secret", async () => {
    const { env, sqlite } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");
    const stored = codes(sqlite)[0]!;
    const keyed = encodeBase64Url(
      await hmac(hashSecret(env), `otp ${stored.key} ${code}`),
    );

    expect(stored.code_hash).toBe(keyed);
    expect(stored.code_hash).not.toBe(await hashToken(code));
    expect(stored.code_hash).not.toBe(await hashToken(`a@example.com:${code}`));
  });

  it("cannot be matched by trying every six digit code against a stolen table without the secret", async () => {
    const { env, sqlite } = fakeEnv();
    env.IP_HASH_SECRET = "the-server-secret";
    const code = await issueOtp(env, "a@example.com");
    const stored = codes(sqlite)[0]!;

    const plain: string[] = [];
    for (let digits = 0; digits < 1000; digits += 1) {
      const guess = String(digits).padStart(6, "0");
      plain.push(
        await hashToken(guess),
        await hashToken(`a@example.com:${guess}`),
        await hashToken(`otp ${stored.key} ${guess}`),
      );
    }
    plain.push(
      await hashToken(code),
      await hashToken(`otp ${stored.key} ${code}`),
    );
    expect(plain).not.toContain(stored.code_hash);
  });

  it("refuses a correct code under a different server secret", async () => {
    const { env } = fakeEnv();
    env.IP_HASH_SECRET = "one";
    const code = await issueOtp(env, "a@example.com");

    const other = { ...env, IP_HASH_SECRET: "two" } as Env;
    expect(await verifyOtp(other, "a@example.com", code)).toMatchObject({
      status: "wrong",
    });
    expect(await verifyOtp(env, "a@example.com", code)).toEqual({
      status: "ok",
    });
  });

  it("will not issue a code in production with no secret, rather than hash it under a name anyone can read", async () => {
    const { env } = fakeEnv();
    env.ENVIRONMENT = "production";

    await expect(issueOtp(env, "a@example.com")).rejects.toThrow(
      "IP_HASH_SECRET is required in production",
    );
  });

  it("refuses a record lifted from one email's key onto another's, even with the right code", async () => {
    const { env, sqlite } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");
    const lifted = codes(sqlite)[0]!.code_hash;
    await issueOtp(env, "b@example.com");
    const bKey = codes(sqlite).find((row) => row.code_hash !== lifted)!.key;
    sqlite
      .prepare("UPDATE otp_codes SET code_hash = ? WHERE key = ?")
      .run(lifted, bKey);

    expect(await verifyOtp(env, "b@example.com", code)).toMatchObject({
      status: "wrong",
    });
  });

  it("accepts the code up to the deadline it was issued with", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-03T00:00:00Z"));
    const { env } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");
    vi.setSystemTime(new Date("2026-09-03T00:09:00Z"));
    expect(await verifyOtp(env, "a@example.com", code)).toEqual({
      status: "ok",
    });
  });

  it("refuses the code once its ten minutes are up", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-09-03T00:00:00Z"));
    const { env } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");
    vi.setSystemTime(new Date("2026-09-03T00:10:01Z"));
    expect(await verifyOtp(env, "a@example.com", code)).toEqual({
      status: "expired",
    });
  });

  it("keeps the first deadline when a wrong code is tried near it", async () => {
    vi.useFakeTimers();
    const issued = new Date("2026-09-03T00:00:00Z").getTime();
    vi.setSystemTime(issued);
    const { env } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");

    vi.setSystemTime(issued + 9 * MINUTE);
    expect(await verifyOtp(env, "a@example.com", "000000")).toEqual({
      status: "wrong",
      attemptsLeft: 2,
      attemptsAllowed: 3,
      restSeconds: REST_MS / 1000,
    });

    vi.setSystemTime(issued + 11 * MINUTE);
    expect(
      await verifyOtp(env, "a@example.com", code),
      "a wrong guess must not buy the code another ten minutes",
    ).toEqual({ status: "expired" });
  });

  it("gives a fresh deadline to a code issued after the first one lapsed", async () => {
    vi.useFakeTimers();
    const issued = new Date("2026-09-03T00:00:00Z").getTime();
    vi.setSystemTime(issued);
    const { env } = fakeEnv();
    await issueOtp(env, "a@example.com");

    vi.setSystemTime(issued + 11 * MINUTE);
    const second = await issueOtp(env, "a@example.com");
    vi.setSystemTime(issued + 20 * MINUTE);
    expect(await verifyOtp(env, "a@example.com", second)).toEqual({
      status: "ok",
    });
  });

  it("counts exactly three wrong guesses even when they arrive together, and looks at no code beyond them", async () => {
    const { env } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");
    const together = await Promise.all(
      Array.from({ length: 9 }, () =>
        verifyOtp(env, "a@example.com", "000000"),
      ),
    );

    const counted = together
      .filter((one) => one.status === "wrong")
      .map((one) => one.attemptsLeft)
      .sort();

    expect(
      counted,
      "a shared read would report the same remaining count to every caller",
    ).toEqual([1, 2]);
    expect(together.filter((one) => one.status === "rested")).toHaveLength(7);
    expect(await verifyOtp(env, "a@example.com", code)).toMatchObject({
      status: "rested",
    });
  });

  it("lets exactly one of two simultaneous correct submissions through", async () => {
    const { env } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");
    const both = await Promise.all([
      verifyOtp(env, "a@example.com", code),
      verifyOtp(env, "a@example.com", code),
    ]);

    expect(both.filter((one) => one.status === "ok")).toHaveLength(1);
    expect(both.filter((one) => one.status === "expired")).toHaveLength(1);
  });

  it("burns the code once it is accepted", async () => {
    const { env } = fakeEnv();
    const code = await issueOtp(env, "a@example.com");
    await verifyOtp(env, "a@example.com", code);
    expect(await verifyOtp(env, "a@example.com", code)).toEqual({
      status: "expired",
    });
  });
});
