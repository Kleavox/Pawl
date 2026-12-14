import {
  expect,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { BACKLASH_DEG, engaged, TRAIN } from "@pawl/ui/geometry";
import { BAR, MOVE, DUR } from "@pawl/ui/motion";

import { PROVIDER, signIn, skipOffer, view } from "./pass-account";
import { person, seed } from "./support/accounts";
import {
  apartBy,
  dragWheel,
  holdWheel,
  hubText,
  KONAMI,
  pawlLift,
  pressKeys,
  speedOf,
  startTurning,
  STILL_HAND,
  stopTurning,
  tapPawl,
  wheelTurn,
} from "./support/eggs";
import {
  at,
  expectBars,
  expectCamera,
  expectOnlyLawful,
  must,
  settled,
  still,
  test,
  watchAnimations,
  type Motion,
  type Table,
} from "./support/motion";

const who = {
  member: person("eggs"),
  busy: person("eggsbusy"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

const BAR_IN: Table = {
  "egg-bar": [must(BAR.command.rise, "out")],
  "egg-caret": [must(BAR.command.caret)],
};

const BAR_OUT: Table = {
  "egg-bar": [must(BAR.command.drop, "in")],
};

const SNAP: Table = {
  "egg-wheel": [must(BAR.hand.snap, "click")],
  "egg-wheel-ride": [must(BAR.hand.snap)],
  hub: [at(BAR.hand.say)],
};

const KNOCK: Table = {
  "egg-wheel": [must(BAR.hand.knock, "in")],
  hub: [at(BAR.hand.say)],
  "egg-callout": [must(BAR.hand.say, "out")],
};

const SAG: Table = {
  "egg-pawl": [must(BAR.fatigue.flick), must(BAR.fatigue.loose, "out")],
  string: [must(BAR.tag.string, "out")],
  tag: [must(BAR.tag.swing)],
};

const MEND: Table = {
  "egg-pawl": [must(BAR.fatigue.loose, "out")],
  tag: [must(BAR.tag.drop, "in")],
};

const SPIN: Table = {
  "egg-pawl": [must(BAR.spin.lift, "out"), must(BAR.spin.drop)],
  "egg-spin": [must(BAR.spin.wheel, "spin")],
};

const IDLE = BAR.coffee.idle;

const SAYS_HELP =
  /^Commands: Z or ZOOM \(then E or P\), REGEN, UNDO, LINE, QUIT, HELP\.$/u;

async function open(page: Page, path = "/"): Promise<void> {
  await skipOffer(page);
  await page.goto(`${PROVIDER}${path}`);
  await expect(view(page, "methods")).toBeVisible({ timeout: 20_000 });
  await still(page);
}

const commandBar = (page: Page) => page.locator('[data-egg="command"]');

const said = (page: Page) => page.locator('[data-part="command"] ol li');

async function say(page: Page, text: string): Promise<void> {
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

async function framing(page: Page): Promise<string> {
  return page.evaluate(() => document.documentElement.dataset.framing ?? "");
}

async function openBar(page: Page): Promise<void> {
  await page.keyboard.press("Control+9");
  await expect(commandBar(page)).toBeVisible();
  await expect(page.getByLabel("Command")).toBeFocused();
}

async function phoneContext(browser: Browser): Promise<BrowserContext> {
  return browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  });
}

async function wipe(page: Page): Promise<void> {
  const box = (await page.locator('[data-egg="ring"]').boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height - 8);
}

test.describe("E1 · the command line", () => {
  test("opens by Ctrl+9 or by typing a command word, closes by Esc, and keeps what was said until the page goes", async ({
    page,
    motion,
  }) => {
    await open(page);
    let from = motion.mark();
    await openBar(page);
    let seen = await motion.after(from, BAR_IN);
    expectBars(seen, BAR_IN);

    from = motion.mark();
    await page.keyboard.press("Escape");
    await expect(commandBar(page)).toHaveCount(0);
    seen = await motion.after(from, BAR_OUT);
    expectBars(seen, BAR_OUT);

    await page.keyboard.type("help");
    await expect(commandBar(page)).toBeVisible();
    await expect(page.getByLabel("Command")).toHaveValue("help");
    await page.keyboard.press("Enter");
    await expect(said(page).first()).toHaveText("Command: help");
    await expect(said(page).last()).toHaveText(SAYS_HELP);

    await page.keyboard.press("Control+9");
    await expect(commandBar(page)).toHaveCount(0);
    await page.keyboard.press("Control+9");
    await expect(commandBar(page)).toBeVisible();
    await expect(said(page).last()).toHaveText(SAYS_HELP);

    await page.keyboard.press("Escape");
    await expect(commandBar(page)).toHaveCount(0);
    await page.reload();
    await expect(view(page, "methods")).toBeVisible();
    await openBar(page);
    await expect(said(page)).toHaveCount(0);
  });

  test("Z and ZOOM go to the whole sheet and back, REGEN re-inks left to right, UNDO, QUIT and HELP answer", async ({
    page,
    motion,
  }) => {
    await open(page);
    await openBar(page);
    expect(await framing(page)).toBe("A");

    await say(page, "z");
    await expect(said(page).last()).toHaveText(
      /^ZOOM {2}Specify corner of window/u,
    );
    let from = motion.mark();
    await say(page, "e");
    await expect(said(page).last()).toHaveText(
      /^ZOOM {2}Specify corner of window.* e$/u,
    );
    expect(await framing(page)).toBe("WHOLE");
    expectCamera(
      motion.seen.slice(from).filter((each) => each.id === ""),
      {
        duration: MOVE.into.WHOLE,
      },
    );

    await say(page, "zoom p");
    await expect(said(page).last()).toHaveText("** Command cancelled **");
    expect(await framing(page)).toBe("WHOLE");
    await still(page);

    from = motion.mark();
    await say(page, "zoom p");
    await expect.poll(() => framing(page)).toBe("A");
    const back = motion.seen.slice(from).filter((each) => each.id === "");
    expect(back).toHaveLength(1);
    expect(back[0]!.duration).toBeGreaterThanOrEqual(DUR.panMin);
    expect(back[0]!.duration).toBeLessThanOrEqual(DUR.panMax);
    await still(page);

    await say(page, "zoom p");
    await expect(said(page).last()).toHaveText("No previous view.");
    await say(page, "zoom x");
    await expect(said(page).last()).toHaveText(
      "Only Extents and Previous are drawn on this sheet.",
    );

    from = motion.mark();
    await say(page, "regen");
    await expect(said(page).last()).toHaveText("Regenerating model.");
    const inks = motion.seen
      .slice(from)
      .filter((each) => each.id === "egg-regen");
    expect(inks.length).toBeGreaterThan(10);
    const reach = BAR.regen.sweep - BAR.regen.each;
    for (const ink of inks) {
      expect(ink.duration).toBe(BAR.regen.each);
      expect(ink.delay).toBeGreaterThanOrEqual(0);
      expect(ink.delay).toBeLessThanOrEqual(reach);
    }
    expect(
      Math.max(...inks.map((each) => each.delay)),
      "the sweep reaches the right edge",
    ).toBeGreaterThan(reach / 2);
    expect(
      Math.min(...inks.map((each) => each.delay)),
      "the sweep starts at the left edge",
    ).toBeLessThan(reach / 4);

    await say(page, "undo");
    await expect(said(page).last()).toHaveText("Nothing to undo.");
    await say(page, "quit");
    await expect(said(page).last()).toHaveText(
      "Really want to discard all changes to drawing? <N>",
    );
    await expect(view(page, "methods")).toBeVisible();
    await say(page, "help");
    await expect(said(page).last()).toHaveText(SAYS_HELP);
    await say(page, "frob");
    await expect(said(page).last()).toHaveText(
      'Unknown command "FROB". Type HELP.',
    );
  });

  test("LINE draws one straight line between two clicks, Esc cancels it, and it is gone on reload", async ({
    page,
  }) => {
    await open(page);
    await openBar(page);
    await say(page, "line");
    await expect(said(page).last()).toHaveText("LINE  Specify first point:");
    await page.mouse.click(300, 200);
    await expect(said(page).last()).toHaveText("LINE  Specify next point:");
    await page.keyboard.press("Escape");
    await expect(said(page).last()).toHaveText("*Cancel*");
    await expect(commandBar(page)).toBeVisible();
    await expect(page.locator('[data-egg="lines"] line')).toHaveCount(0);

    await page.getByLabel("Command").focus();
    await say(page, "line");
    await page.mouse.click(300, 200);
    await page.mouse.click(520, 420);
    await expect(said(page).last()).toHaveText("LINE  Line drawn.");
    const lines = page.locator('[data-egg="lines"] line');
    await expect(lines).toHaveCount(1);
    const box = await page.evaluate(() => {
      const world = document.querySelector<HTMLElement>("[data-world]")!;
      const rect = world.getBoundingClientRect();
      return { left: rect.left, top: rect.top, width: rect.width };
    });
    const scale = box.width / 2800;
    const first = {
      x1: (300 - box.left) / scale,
      y1: (200 - box.top) / scale,
      x2: (520 - box.left) / scale,
      y2: (420 - box.top) / scale,
    };
    for (const [name, want] of Object.entries(first)) {
      expect(Number(await lines.getAttribute(name)), name).toBeCloseTo(want, 0);
    }
    await page.reload();
    await expect(page.locator('[data-egg="lines"]')).toHaveCount(0);
  });

  test("UNDO takes the last step back", async ({ page }) => {
    test.setTimeout(120_000);
    await signIn(page, who.member);
    await page.getByRole("tab", { name: "04 SECURITY" }).click();
    await expect(view(page, "security")).toBeVisible();
    await still(page);
    await view(page, "security")
      .getByRole("button", { name: "Revisions" })
      .click();
    await expect(view(page, "revisions")).toBeVisible();
    await still(page);
    await openBar(page);
    await say(page, "undo");
    await expect(said(page).last()).toHaveText("UNDO  Back one step.");
    await expect(view(page, "security")).toBeVisible();
  });
});

test.describe("E2 and E3 · turning the wheel by hand", () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test("a full turn by mouse counts to 24, steps the revision letter and keeps it on this device", async ({
    page,
    motion,
  }) => {
    await open(page);
    const rev = page.locator('[data-cell="rev"] [data-value]');
    const before = (await rev.textContent())!;
    expect(before).toMatch(/^A · /u);
    const start = await wheelTurn(page);

    let from = motion.mark();
    await dragWheel(page, 255);
    await expect.poll(() => hubText(page)).toBe("17/24");
    let seen = await motion.after(from, SNAP);
    expectBars(seen, SNAP);
    expect(await rev.textContent()).toBe(before);
    await still(page);
    expect(await wheelTurn(page)).toBeCloseTo(
      ((((start + 17 * 15) % 360) + 540) % 360) - 180,
      1,
    );

    from = motion.mark();
    await dragWheel(page, 105);
    await expect(rev).toHaveText(/^B · /u);
    seen = await motion.after(from, {
      ...SNAP,
      "egg-stamp": [must(BAR.hand.stamp, "click")],
    });
    expectBars(seen, { ...SNAP, "egg-stamp": [must(BAR.hand.stamp, "click")] });
    expect(await page.evaluate(() => localStorage.getItem("pawl.rev"))).toBe(
      "B",
    );
    await page.reload();
    await expect(view(page, "methods")).toBeVisible();
    await expect(page.locator('[data-cell="rev"] [data-value]')).toHaveText(
      /^B · /u,
    );
  });

  test("a turn backwards gives 3 degrees and stops dead; the pawl's reason is said once a page", async ({
    page,
    motion,
  }) => {
    await page.clock.install();
    await open(page);
    const rest = await wheelTurn(page);
    const from = motion.mark();
    await dragWheel(page, -45);
    await expect.poll(() => hubText(page)).toBe("NO");
    const seen = await motion.after(from, KNOCK);
    expectBars(seen, KNOCK);
    const callout = page.locator('[data-egg="callout"]');
    await expect(callout).toHaveText("That is what a pawl is for.");
    await still(page);
    expect(await wheelTurn(page)).toBe(rest);

    const leaving = motion.mark();
    await page.clock.runFor(BAR.hand.hold + 100);
    await expect(callout).toHaveCount(0);
    expectBars(
      motion.seen.slice(leaving).filter((each) => each.id === "egg-callout"),
      { "egg-callout": [must(BAR.hand.unsay, "in")] },
    );
    await expect.poll(() => hubText(page)).not.toBe("NO");

    await dragWheel(page, -45);
    await expect.poll(() => hubText(page)).toBe("NO");
    await expect(callout).toHaveCount(0);
  });
});

async function ready(page: Page): Promise<void> {
  await still(page);
  await page.waitForTimeout(STILL_HAND);
}

async function toMainView(page: Page): Promise<void> {
  await ready(page);
  await page.getByRole("button", { name: "Zoom out" }).click();
  await still(page);
  await page.getByRole("button", { name: "Main view" }).click();
  await ready(page);
}

test.describe("E2 and E3 · the nose and a lifted pawl", () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test("a pull backwards against the seated pawl goes no further than the backlash, and nothing turns forwards", async ({
    page,
  }) => {
    await open(page);
    const rest = await wheelTurn(page);
    await startTurning(page);
    await dragWheel(page, -45);
    await expect.poll(() => hubText(page)).toBe("NO");
    await still(page);
    const samples = await stopTurning(page);
    const offsets = samples.map((each) => apartBy(rest, each.wheel));
    expect(samples.length, "the pull was sampled").toBeGreaterThan(10);
    const deepest = Math.min(...offsets);
    expect(deepest, "not past the face meeting the nose").toBeGreaterThan(
      -BACKLASH_DEG - 0.01,
    );
    expect(deepest, "it did give, to the nose").toBeLessThan(-BACKLASH_DEG / 2);
    expect(Math.max(...offsets), "never forwards").toBeLessThan(0.01);
    expect(offsets.at(-1), "home again").toBeCloseTo(0, 1);
  });

  test("signed in, the pawl is up and the wheel runs left a tooth a second; a press stops it, a hand turns it both ways, and it runs on when let go, the train and Detail D following", async ({
    page,
    motion,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, who.member);
    await toMainView(page);
    const lift = await pawlLift(page);
    expect(engaged(lift), `the pawl is clear at ${lift} degrees`).toBe(false);
    await expect.poll(() => speedOf(page)).toBeCloseTo(-15, 0);

    const from = motion.mark();
    await startTurning(page);
    const hand = await holdWheel(page);
    const rest = await wheelTurn(page);
    expect(await speedOf(page), "a press stops it").toBe(0);
    await hand.turn(-90);
    const back = await wheelTurn(page);
    expect(apartBy(rest, back)).toBeCloseTo(-90, 0);
    await hand.turn(60);
    expect(apartBy(back, await wheelTurn(page))).toBeCloseTo(60, 0);
    await hand.release();
    await expect
      .poll(() => speedOf(page), "it runs on when let go")
      .toBeCloseTo(-15, 0);
    const samples = await stopTurning(page);

    expect(samples.length, "the turns were sampled").toBeGreaterThan(10);
    expect(
      Math.max(...samples.map((each) => Math.abs(apartBy(rest, each.wheel)))),
      "the wheel really turned while it was sampled",
    ).toBeGreaterThan(45);
    for (const each of samples) {
      expect(
        apartBy(lift, each.pawl),
        "the pawl stays where it is",
      ).toBeCloseTo(0, 1);
      expect(apartBy(each.wheel, each.detail), "Detail D follows").toBeCloseTo(
        0,
        1,
      );
      for (const part of ["gear", "pinion", "drive"] as const) {
        expect(
          apartBy(TRAIN[part].ratio * each.wheel, each[part]),
          `the ${part} of the train follows at ${TRAIN[part].ratio}`,
        ).toBeCloseTo(0, 1);
      }
    }
    expect(await hubText(page)).not.toBe("NO");
    await expect(page.locator('[data-egg="callout"]')).toHaveCount(0);
    expect(
      motion.seen
        .slice(from)
        .filter((each) => each.id.startsWith("egg-"))
        .map((each) => each.id),
      "no knock and no click",
    ).toEqual([]);
  });

  test("signed in, a flung wheel runs on, comes to rest and takes up its own turn again, and the pawl never moves", async ({
    page,
    motion,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, who.member);
    await ready(page);
    const lift = await pawlLift(page);
    const from = motion.mark();
    await startTurning(page);
    await dragWheel(page, 60, "mouse", 12);
    const left = await wheelTurn(page);
    await expect.poll(() => speedOf(page)).toBeCloseTo(-15, 0);
    const samples = await stopTurning(page);
    const coasts = motion.seen
      .slice(from)
      .filter((each) => each.id === "egg-coast");
    expect(coasts, "one coast").toHaveLength(1);
    expect(coasts[0]!.duration).toBeLessThanOrEqual(2 * DUR.coast);
    expect(coasts[0]!.iterations).toBe(1);
    expect(
      Math.max(...samples.map((each) => apartBy(left, each.wheel))),
      "it ran on the way it was flung",
    ).toBeGreaterThan(5);
    for (const each of samples) {
      expect(apartBy(lift, each.pawl)).toBeCloseTo(0, 1);
    }
  });

  test("signed in, a tap on the pawl locks the wheel and the next one frees it; signing out drops the pawl for good", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, who.member);
    await toMainView(page);
    await dragWheel(page, 40, "mouse", 3, STILL_HAND);
    await still(page);

    await tapPawl(page, 1);
    await ready(page);
    expect(await pawlLift(page), "the pawl is down").toBeCloseTo(0, 1);
    const seat = await wheelTurn(page);
    expect(
      Math.abs(seat / 15 - Math.round(seat / 15)),
      "in a tooth",
    ).toBeLessThan(0.01);
    expect(await speedOf(page), "and it stands").toBe(0);
    await dragWheel(page, -45);
    await still(page);
    expect(apartBy(seat, await wheelTurn(page)), "locked").toBeCloseTo(0, 1);

    await tapPawl(page, 1);
    await ready(page);
    expect(engaged(await pawlLift(page)), "free again").toBe(false);
    await expect.poll(() => speedOf(page), "and running").toBeCloseTo(-15, 0);

    await page.getByRole("button", { name: "Back to your key" }).click();
    await ready(page);
    await view(page, "profile")
      .getByRole("button", { name: "Sign out" })
      .click();
    await expect(view(page, "released")).toBeVisible({ timeout: 20_000 });
    await still(page);
    expect(await pawlLift(page), "signed out: the pawl is down").toBeCloseTo(
      0,
      1,
    );
    expect(await hubText(page)).toBe("CLOSED");
    await ready(page);
    expect(await speedOf(page), "the pawl stops the wheel").toBe(0);
    const shut = await wheelTurn(page);
    await dragWheel(page, -45);
    await still(page);
    expect(apartBy(shut, await wheelTurn(page))).toBeCloseTo(0, 1);
  });
});

test.describe("E2 and E3 by touch", () => {
  test("a touch drag turns the wheel and counts the teeth", async ({
    browser,
  }) => {
    const context = await phoneContext(browser);
    const page = await context.newPage();
    const motion = await watchAnimations(page);
    await open(page);
    const from = motion.mark();
    await dragWheel(page, 75, "touch");
    await expect.poll(() => hubText(page)).toBe("5/24");
    const seen = await motion.after(from, SNAP);
    expectBars(seen, SNAP);
    expectOnlyLawful(motion.seen);
    await context.close();
  });

  test("a touch drag backwards is stopped by the pawl", async ({ browser }) => {
    const context = await phoneContext(browser);
    const page = await context.newPage();
    await page.clock.install();
    const motion = await watchAnimations(page);
    await open(page);
    const rest = await wheelTurn(page);
    const from = motion.mark();
    await dragWheel(page, -45, "touch");
    await expect.poll(() => hubText(page)).toBe("NO");
    const seen = await motion.after(from, KNOCK);
    expectBars(seen, KNOCK);
    await expect(page.locator('[data-egg="callout"]')).toHaveText(
      "That is what a pawl is for.",
    );
    await still(page);
    expect(await wheelTurn(page)).toBe(rest);
    expectOnlyLawful(motion.seen);
    await context.close();
  });
});

test.describe("E4 · spring fatigue", () => {
  test("seven taps within three seconds tire the spring, a notice is hung, and four seconds later it snaps back", async ({
    page,
    motion,
  }) => {
    await page.clock.install();
    await open(page);
    const notice = page.locator('[data-part="lockout"][data-word="NOTICE"]');
    await expect(notice).toHaveCount(0);

    let from = motion.mark();
    await tapPawl(page, 6);
    await expect(notice).toHaveCount(0);
    await tapPawl(page, 1);
    await expect(notice).toBeVisible();
    await expect(notice).toContainText("REPLACE");
    const seen = await motion.after(from, SAG);
    expectBars(seen, SAG);

    await view(page, "methods").locator("[data-method='email']").click();
    await expect(view(page, "email")).toBeVisible();
    await still(page);
    await page.keyboard.press("Escape");
    await expect(view(page, "methods")).toBeVisible();
    await still(page);

    from = motion.mark();
    await page.clock.runFor(BAR.fatigue.rest + 100);
    const mended = await motion.after(from, MEND);
    expectBars(mended, MEND);
    await expect(notice).toHaveCount(0);
  });

  test("the spring and the lug let a tap through to the pawl under them", async ({
    page,
  }) => {
    await open(page);
    const events = await page.evaluate(() =>
      ["lug", "spring"].map(
        (name) =>
          getComputedStyle(document.querySelector(`[data-part="${name}"]`)!)
            .pointerEvents,
      ),
    );
    expect(events).toEqual(["none", "none"]);
  });

  test("seven taps spread over more than three seconds do not tire it", async ({
    page,
  }) => {
    await page.clock.install();
    await open(page);
    const notice = page.locator('[data-part="lockout"][data-word="NOTICE"]');
    await tapPawl(page, 4);
    await page.clock.runFor(BAR.fatigue.within + 500);
    await tapPawl(page, 3);
    await settled(page);
    await expect(notice).toHaveCount(0);
  });
});

test.describe("E5 · the coffee ring", () => {
  test("three idle minutes leave a ring near the active detail, a click wipes it, and it returns at most once", async ({
    page,
    motion,
  }) => {
    await page.clock.install();
    await open(page);
    const ring = page.locator('[data-egg="ring"]');
    await expect(ring).toHaveCount(0);

    let from = motion.mark();
    await page.clock.fastForward(IDLE);
    await expect(ring).toBeVisible();
    let seen = await motion.after(from, {
      "egg-ring": [must(BAR.coffee.soak, "out")],
    });
    expectBars(seen, { "egg-ring": [must(BAR.coffee.soak, "out")] });
    const near = await page.evaluate(() => {
      const ringBox = document
        .querySelector('[data-egg="ring"]')!
        .getBoundingClientRect();
      const card = document
        .querySelector('[data-detail="A"]')!
        .getBoundingClientRect();
      return (
        ringBox.left < card.right &&
        ringBox.right > card.left &&
        ringBox.top < card.bottom &&
        ringBox.bottom > card.top
      );
    });
    expect(near, "the ring lies on the active detail").toBe(true);

    from = motion.mark();
    await wipe(page);
    seen = await motion.after(from, {
      "egg-ring": [must(BAR.coffee.wipe, "out")],
    });
    expectBars(seen, { "egg-ring": [must(BAR.coffee.wipe, "out")] });
    await expect(ring).toHaveCount(0);

    await page.clock.fastForward(IDLE);
    await expect(ring).toBeVisible();
    await wipe(page);
    await expect(ring).toHaveCount(0);

    await page.clock.fastForward(IDLE);
    await page.clock.fastForward(IDLE);
    await expect(ring).toHaveCount(0);
  });

  test("it never comes while a field has focus", async ({ page }) => {
    await page.clock.install();
    await open(page);
    await view(page, "methods").locator("[data-method='email']").click();
    await expect(view(page, "email").getByLabel("Email")).toBeFocused();
    await still(page);
    await page.clock.fastForward(IDLE);
    await expect(page.locator('[data-egg="ring"]')).toHaveCount(0);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.clock.fastForward(IDLE);
    await expect(page.locator('[data-egg="ring"]')).toBeVisible();
  });
});

function edges(page: Page): Promise<{
  lines: { left: number; right: number };
  disc: { left: number; right: number };
  wheel: { left: number; right: number };
}> {
  return page.evaluate(() => {
    const of = (selector: string): { left: number; right: number } => {
      const box = document.querySelector(selector)!.getBoundingClientRect();
      return { left: box.left, right: box.right };
    };
    return {
      lines: of("[data-projection]"),
      disc: of("[data-disc]"),
      wheel: of('[data-part="wheel"]'),
    };
  });
}

test.describe("E6 and the title block · the projection and the revision sound", () => {
  test("the projection symbol flips the edge view to the other side and back, and REV toggles the sound", async ({
    page,
    motion,
  }) => {
    test.setTimeout(120_000);
    await signIn(page, who.busy);
    await view(page, "profile")
      .getByRole("button", { name: "Sign out" })
      .click();
    await expect.poll(() => framing(page)).toBe("WHOLE");
    await still(page);
    const proj = page.locator('[data-cell="proj"]');
    await expect(proj.locator("[data-value]")).toHaveText("⊕◁");
    await expect(proj).toHaveAttribute("aria-label", /third-angle/u);

    let from = motion.mark();
    await proj.click();
    await expect(proj.locator("[data-value]")).toHaveText("◁⊕");
    await expect(proj).toHaveAttribute("aria-label", /first-angle/u);
    let seen = await motion.after(from, {
      "egg-proj": [must(BAR.proj.slide, "draft")],
    });
    expectBars(seen, { "egg-proj": [must(BAR.proj.slide, "draft")] });
    await still(page);
    const flipped = await edges(page);
    expect(
      flipped.lines.left,
      "the lines stand right of View X",
    ).toBeGreaterThan(flipped.disc.right);
    expect(flipped.lines.right, "and left of the wheel's middle").toBeLessThan(
      (flipped.wheel.left + flipped.wheel.right) / 2,
    );

    from = motion.mark();
    await proj.click();
    await expect(proj.locator("[data-value]")).toHaveText("⊕◁");
    seen = await motion.after(from, {
      "egg-proj": [must(BAR.proj.slide, "draft")],
    });
    expectBars(seen, { "egg-proj": [must(BAR.proj.slide, "draft")] });
    await still(page);
    const home = await edges(page);
    expect(home.lines.right, "the lines stand left of View X").toBeLessThan(
      home.disc.left,
    );

    const rev = page.locator('[data-cell="rev"]');
    await expect(rev).toHaveAttribute("aria-pressed", "false");
    await rev.click();
    await expect(rev).toHaveAttribute("aria-pressed", "true");
    expect(await page.evaluate(() => localStorage.getItem("pawl.sound"))).toBe(
      "on",
    );
    await rev.click();
    await expect(rev).toHaveAttribute("aria-pressed", "false");
    expect(await page.evaluate(() => localStorage.getItem("pawl.sound"))).toBe(
      null,
    );
  });
});

test.describe("E7 · Konami", () => {
  test("up up down down left right left right B A spins the wheel back twice, once a page, and changes nothing", async ({
    page,
    motion,
  }) => {
    await open(page);
    const rest = await wheelTurn(page);
    const lifted = motion.mark();
    await pressKeys(page, KONAMI);
    const seen = await motion.after(lifted, SPIN);
    expectBars(seen, SPIN);
    await expect(view(page, "methods")).toBeVisible();
    await expect.poll(() => wheelTurn(page), { timeout: 10_000 }).toBe(rest);
    await still(page);

    const again = motion.mark();
    await pressKeys(page, KONAMI);
    await settled(page);
    expect(
      motion.seen.slice(again).filter((each) => each.id === "egg-spin"),
    ).toEqual([]);
  });
});

test.describe("E8 · 1 April, in the person's own time zone", () => {
  const cases = [
    { zone: "UTC", now: "2027-04-01T10:00:00Z", on: true },
    { zone: "UTC", now: "2027-04-02T10:00:00Z", on: false },
    { zone: "Pacific/Kiritimati", now: "2027-03-31T12:00:00Z", on: true },
    { zone: "America/Los_Angeles", now: "2027-04-01T05:00:00Z", on: false },
  ] as const;
  for (const each of cases) {
    test(`${each.now} in ${each.zone} is ${each.on ? "" : "not "}not to scale`, async ({
      browser,
    }) => {
      const context = await browser.newContext({ timezoneId: each.zone });
      const page = await context.newPage();
      await page.clock.install({ time: new Date(each.now) });
      await open(page);
      const camera = page.locator("[data-camera]");
      const scale = page.locator('[data-cell="scale"] [data-value]');
      if (each.on) {
        await expect(scale).toHaveText("NTS");
        await expect(camera).toHaveAttribute("data-april", "");
        await expect(camera).toHaveCSS("rotate", "-0.6deg");
        await expect(view(page, "methods")).toBeVisible();
      } else {
        await expect(scale).toHaveText("1 : 1");
        await expect(camera).not.toHaveAttribute("data-april", "");
      }
      await context.close();
    });
  }
});

test.describe("E9 · the console and the headers", () => {
  test("the console says what to do with it, and every answer is clacking", async ({
    page,
  }) => {
    const logged: string[] = [];
    page.on("console", (message) => logged.push(message.text()));
    const answered = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/",
    );
    await open(page);
    const document = await answered;
    expect(document.headers()["x-clacks-overhead"]).toBe("GNU Terry Pratchett");
    const art = logged.find((line) => line.includes("the identity provider"));
    expect(art).toBeDefined();
    expect(art).toContain("PAWL — the identity provider for *.localhost");
    expect(art).toContain("Stop. If someone told you to paste something here,");
    expect(art).toContain("they want your key. Close this console.");
    expect(art).toMatch(/Drawing PWL-001 · REV A · built \S+/u);
    expect(art).toContain('< "GNU Terry Pratchett"');

    const header = await page.evaluate(() =>
      fetch("/.well-known/openid-configuration").then((response) =>
        response.headers.get("x-clacks-overhead"),
      ),
    );
    expect(header).toBe("GNU Terry Pratchett");
  });
});

test.describe("none of them starts while a step animates or a field has focus", () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  async function attempt(
    page: Page,
    motion: Motion,
    before: () => Promise<void>,
  ): Promise<void> {
    const from = motion.mark();
    const hub = await hubText(page);
    await page.keyboard.press("Control+9");
    await page.keyboard.type("help");
    await pressKeys(page, KONAMI);
    await dragWheel(page, 60, "mouse", 3, STILL_HAND);
    await tapPawl(page, 7, before);
    await settled(page);
    await expect(commandBar(page)).toHaveCount(0);
    await expect(
      page.locator('[data-part="lockout"][data-word="NOTICE"]'),
    ).toHaveCount(0);
    expect(await hubText(page)).toBe(hub);
    expect(
      motion.seen.slice(from).filter((each) => each.id.startsWith("egg-")),
      "no egg moved",
    ).toEqual([]);
  }

  test("a field with focus", async ({ page, motion }) => {
    await open(page);
    await view(page, "methods").locator("[data-method='email']").click();
    const field = view(page, "email").getByLabel("Email");
    await expect(field).toBeFocused();
    await still(page);
    await attempt(page, motion, () => field.focus());
    await field.focus();
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(/help/u);
  });

  test("a step in the middle of its animation", async ({ page, motion }) => {
    await page.clock.install();
    await open(page);
    await page.clock.pauseAt(new Date(Date.now() + 60_000));
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Animation.enable");
    await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.01 });
    await view(page, "methods").locator("[data-method='email']").click();
    await page.evaluate(() =>
      document.querySelector<HTMLElement>('[data-cell="proj"]')!.focus(),
    );
    await attempt(page, motion, async () => undefined);

    await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 });
    await page.clock.runFor(2_000);
    await still(page);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await page.keyboard.press("Control+9");
    await expect(commandBar(page)).toBeVisible();
  });
});
