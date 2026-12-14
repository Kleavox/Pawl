import { expect, test, type Page } from "@playwright/test";

import { expectDigits, PROVIDER, skipOffer, view } from "./pass-account";
import { person } from "./support/accounts";
import {
  apart,
  expectedPose,
  poseOf,
  startSampling,
  stopSampling,
  type Pose,
} from "./support/drawing";

const VIEWPORTS = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
] as const;

interface Sample {
  t: number;
  transform: string;
  framing: string;
}

function speeds(samples: readonly Sample[]): number[] {
  const found: number[] = [];
  for (let index = 1; index < samples.length; index += 1) {
    const before = samples[index - 1]!;
    const now = samples[index]!;
    const dt = now.t - before.t;
    if (dt <= 0) continue;
    found.push(apart(poseOf(before.transform), poseOf(now.transform)) / dt);
  }
  return found;
}

async function reachEmail(page: Page, email: string): Promise<void> {
  await skipOffer(page);
  await page.goto(`${PROVIDER}/`);
  await view(page, "methods").locator("[data-method='email']").click();
  await expect(view(page, "email")).toBeVisible();
  await view(page, "email").getByLabel("Email").fill(email);
  await settle(page);
}

async function settle(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const world = document.querySelector<HTMLElement>("[data-world]")!;
    const sheet = world.querySelector<HTMLElement>("[data-sheet]");
    const layer = window.innerWidth < 700 && sheet !== null ? sheet : world;
    return (
      layer.getAnimations().length === 0 &&
      document
        .getAnimations()
        .every(
          (animation) =>
            animation.id === "dial" ||
            animation.effect?.getTiming().iterations === Infinity ||
            animation.playState === "finished" ||
            animation.playState === "idle",
        )
    );
  });
}

async function midGlide(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const world = document.querySelector<HTMLElement>("[data-world]")!;
    const sheet = world.querySelector<HTMLElement>("[data-sheet]");
    const layer = window.innerWidth < 700 && sheet !== null ? sheet : world;
    const move = layer.getAnimations()[0];
    return move !== undefined && Number(move.currentTime) >= 300;
  });
}

async function holdMidGlide(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const world = document.querySelector<HTMLElement>("[data-world]")!;
    const sheet = world.querySelector<HTMLElement>("[data-sheet]");
    const layer = window.innerWidth < 700 && sheet !== null ? sheet : world;
    const move = layer.getAnimations()[0];
    if (move === undefined || Number(move.currentTime) < 300) return false;
    move.pause();
    return true;
  });
}

for (const size of VIEWPORTS) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test("a step pressed mid-glide continues from the pose the camera is in", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      const who = person("glide");
      await reachEmail(page, who.email);
      const viewport = { width: size.width, height: size.height };
      const near = expectedPose("A", viewport);
      const far = expectedPose("A2", viewport);

      await startSampling(page);
      await view(page, "email")
        .getByRole("button", { name: "Send code" })
        .click();
      await expect(view(page, "code")).toBeVisible();
      await settle(page);
      const push = speeds(await stopSampling(page));

      await startSampling(page);
      await page.keyboard.press("Escape");
      await expect(view(page, "email")).toBeVisible();
      await settle(page);
      const pull = speeds(await stopSampling(page));
      const reference = Math.max(...push, ...pull);
      expect(reference, "the uninterrupted glides moved").toBeGreaterThan(0);

      await startSampling(page);
      await view(page, "email")
        .getByRole("button", { name: "Send code" })
        .click();
      await holdMidGlide(page);
      const pressed = await page.evaluate(() => performance.now());
      await page.keyboard.press("Escape");
      await expect(view(page, "email")).toBeVisible();
      await settle(page);
      const samples = await stopSampling(page);

      const before = [...samples].reverse().find((each) => each.t < pressed)!;
      const heldAt: Pose = poseOf(before.transform);
      expect(
        apart(heldAt, near),
        "the press came after the glide had left A",
      ).toBeGreaterThan(20);
      expect(
        apart(heldAt, far),
        "the press came before the glide reached A2",
      ).toBeGreaterThan(20);

      const peak = Math.max(...speeds(samples));
      expect(
        peak,
        `no frame travelled more than the uninterrupted glides did (${reference.toFixed(3)} px/ms)`,
      ).toBeLessThanOrEqual(reference * 1.35);

      const last = poseOf(samples.at(-1)!.transform);
      expect(apart(last, near), "it ends at the sign-in framing").toBeLessThan(
        0.05,
      );
    });

    test("a digit typed during the push-in lands in the first cell and the camera still arrives", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      const who = person("typed");
      await reachEmail(page, who.email);
      const viewport = { width: size.width, height: size.height };

      await view(page, "email")
        .getByRole("button", { name: "Send code" })
        .click();
      await midGlide(page);
      await page.keyboard.press("7");
      await expectDigits(page, 1);
      await expect(
        view(page, "code").locator("[data-part='cell']").first(),
      ).toHaveValue("7");
      await settle(page);
      const arrived = await page.evaluate(() => {
        const world = document.querySelector<HTMLElement>("[data-world]")!;
        const sheet = world.querySelector<HTMLElement>("[data-sheet]");
        const layer = window.innerWidth < 700 && sheet !== null ? sheet : world;
        return getComputedStyle(layer).transform;
      });
      expect(apart(poseOf(arrived), expectedPose("A2", viewport))).toBeLessThan(
        0.05,
      );
    });
  });
}
