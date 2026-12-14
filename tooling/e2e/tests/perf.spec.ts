import { expect, type CDPSession, type Page } from "@playwright/test";

import {
  expectDigits,
  openSection,
  PROVIDER,
  RELYING_PARTY,
  setCode,
  signIn,
  skipOffer,
  typeCode,
  view,
} from "./pass-account";
import { person, seed } from "./support/accounts";
import { arrival } from "./support/client";
import { settled, still, test } from "./support/motion";

const BUDGET_MS = 500;

const RATE = 4;

const FIRST_FRAME_MS = 1_500;

interface Long {
  kind: "frame" | "paint";
  origin: string;
  start: number;
  duration: number;
}

const who = {
  code: person("perf"),
  account: person("perfacct"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

test.use({ viewport: { width: 390, height: 844 } });

async function throttled(page: Page): Promise<CDPSession> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: RATE });
  return cdp;
}

async function watchLong(page: Page): Promise<Long[]> {
  const found: Long[] = [];
  await page.exposeFunction("noteFrame", (frame: Long) => {
    found.push(frame);
  });
  await page.addInitScript(() => {
    const note = (frame: unknown): void => {
      void (
        window as unknown as { noteFrame: (frame: unknown) => Promise<void> }
      ).noteFrame(frame);
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        note({
          kind: "frame",
          origin: location.origin,
          start: entry.startTime,
          duration: entry.duration,
        });
      }
    }).observe({ type: "long-animation-frame", buffered: true });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.name === "first-contentful-paint") {
          note({
            kind: "paint",
            origin: location.origin,
            start: entry.startTime,
            duration: 0,
          });
        }
      }
    }).observe({ type: "paint", buffered: true });
  });
  return found;
}

function note(step: string, worst: number): void {
  test.info().annotations.push({
    type: "long-animation-frame",
    description: `${step}: worst ${Math.round(worst)} ms at ${RATE}x`,
  });
}

async function worstSince(
  page: Page,
  long: Long[],
  step: string,
  run: () => Promise<void>,
): Promise<void> {
  const first = await page.evaluate(() => performance.now());
  await run();
  await settled(page).catch(() => undefined);
  const worst = Math.max(
    0,
    ...long
      .filter(
        (frame) =>
          frame.kind === "frame" &&
          frame.origin === PROVIDER &&
          frame.start + frame.duration >= first,
      )
      .map((frame) => frame.duration),
  );
  note(step, worst);
  expect(
    worst,
    `${step} at ${RATE}x CPU: the worst long animation frame`,
  ).toBeLessThanOrEqual(BUDGET_MS);
}

async function arrived(
  page: Page,
  long: Long[],
  run: () => Promise<void>,
): Promise<void> {
  await run();
  await settled(page);
  const painted = long.find(
    (frame) => frame.kind === "paint" && frame.origin === PROVIDER,
  );
  expect(painted, "the page painted").toBeDefined();
  const frames = long.filter(
    (frame) => frame.kind === "frame" && frame.origin === PROVIDER,
  );
  const first = Math.max(
    0,
    ...frames
      .filter((frame) => frame.start < painted!.start)
      .map((frame) => frame.duration),
  );
  const after = Math.max(
    0,
    ...frames
      .filter((frame) => frame.start >= painted!.start)
      .map((frame) => frame.duration),
  );
  note("the cold first frame, before anything is painted", first);
  note("the arrival, after the first paint", after);
  expect(
    after,
    `the arrival at ${RATE}x CPU, after the first paint: the worst long animation frame`,
  ).toBeLessThanOrEqual(BUDGET_MS);
  expect(first, `the cold first frame at ${RATE}x CPU`).toBeLessThanOrEqual(
    FIRST_FRAME_MS,
  );
}

test("at 4x CPU on a phone: the arrival, the push-in, a slip and the hand-off stay inside the frame budget", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await throttled(page);
  const long = await watchLong(page);
  const { email } = who.code;
  await skipOffer(page);

  await arrived(page, long, async () => {
    await page.goto(`${RELYING_PARTY}/login`);
    await expect(view(page, "methods")).toBeVisible({ timeout: 60_000 });
    await still(page);
  });

  await view(page, "methods").locator("[data-method='email']").click();
  await expect(view(page, "email")).toBeVisible();
  await view(page, "email").getByLabel("Email").fill(email);
  await still(page);

  await worstSince(page, long, "the push-in", async () => {
    await view(page, "email")
      .getByRole("button", { name: "Send code" })
      .click();
    await expect(view(page, "code")).toBeVisible({ timeout: 60_000 });
    await still(page);
  });

  await worstSince(page, long, "a slip", async () => {
    await typeCode(page, "000000");
    await expectDigits(page, 0);
    await still(page);
  });

  setCode(email);
  await worstSince(page, long, "the hand-off", async () => {
    await typeCode(page, "123456");
    await arrival(page, who.code.user);
  });
});

test("at 4x CPU on a phone: the release stays inside the frame budget", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await throttled(page);
  const long = await watchLong(page);
  await signIn(page, who.account);
  await openSection(page, "Profile");
  await still(page);

  await worstSince(page, long, "the release", async () => {
    await view(page, "profile")
      .getByRole("button", { name: "Sign out" })
      .click();
    await expect(view(page, "released")).toBeVisible({ timeout: 60_000 });
    await still(page);
  });
});

test.describe("on a desktop", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("at 4x CPU on 1440 x 900: every glide of explore, to every view and back, stays inside the frame budget", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    await throttled(page);
    const long = await watchLong(page);
    await page.goto(`${PROVIDER}/`);
    await expect(view(page, "methods")).toBeVisible({ timeout: 60_000 });
    await still(page);
    const whole = page.getByRole("button", { name: "Zoom out", exact: true });
    const regions = page.locator("[data-region]");

    await worstSince(page, long, "entering explore", async () => {
      await whole.click();
      await expect(regions).toHaveCount(9);
      await still(page);
    });
    for (const name of [
      "Main view",
      "Detail D",
      "View X",
      "Parts list",
      "Section C–C",
      "Notes",
      "Revisions",
      "Detail B",
    ]) {
      await worstSince(page, long, `the glide to ${name}`, async () => {
        await page.getByRole("button", { name, exact: true }).click();
        await still(page);
      });
      await worstSince(page, long, `the glide back from ${name}`, async () => {
        await whole.click();
        await still(page);
      });
    }
    await worstSince(page, long, "leaving explore", async () => {
      await page.getByRole("button", { name: "Detail A", exact: true }).click();
      await expect(view(page, "methods")).toBeVisible();
      await expect(regions).toHaveCount(0);
      await still(page);
    });
  });
});
