import { expect, mergeTests, type Page } from "@playwright/test";
import { durationOf } from "@pawl/ui/camera";
import { BAR, CELL_GAP, DUR, MOVE } from "@pawl/ui/motion";

import {
  expectDigits,
  openSection,
  RELYING_PARTY,
  setCode,
  signIn,
  skipOffer,
  typeCode,
  view,
} from "./pass-account";
import { keyAdded, person, seed, signedOutHere } from "./support/accounts";
import { test as authenticated } from "./support/authenticator";
import { arrival, fakeProvider } from "./support/client";
import {
  at,
  expectBars,
  expectCamera,
  late,
  merge,
  must,
  still,
  test as recorded,
  type Table,
} from "./support/motion";

const test = mergeTests(recorded, authenticated);

const who = {
  code: person("flow"),
  phoneCode: person("phoneflow"),
  passkey: person("sweep"),
  google: person("away", { linked: ["google"] }),
  account: person("acts"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

const RIDE = must(BAR.tooth.wheel);
const FALL = must([BAR.tooth.wheel[0] + BAR.tooth.wheel[1], DUR.tick]);

const TOOTH: Table = {
  wheel: [must(BAR.tooth.wheel, "click")],
  "wheel-ride": [RIDE],
  "wheel-fall": [FALL],
  "wheel-fall-yield": [FALL],
  hub: [must(BAR.tooth.hub)],
  "panel-out": [must(BAR.tooth.out, "in")],
  "panel-in": [must(BAR.tooth.in, "out")],
  rack: [must(BAR.tooth.rack, "click")],
  focus: [must(BAR.tooth.focus)],
};

const PUSH: Table = {
  wheel: [must(BAR.tooth.wheel, "click")],
  "wheel-ride": [RIDE],
  "wheel-fall": [FALL],
  "wheel-fall-yield": [FALL],
  hub: [must(BAR.tooth.hub)],
  "panel-out": [must(BAR.push.out, "in")],
  "panel-in": [must(BAR.push.in, "out")],
  rack: [must(BAR.tooth.rack, "click")],
  cell: Array.from({ length: 6 }, (_, index) =>
    must([BAR.push.cells + CELL_GAP * index, DUR.in], "out"),
  ),
  focus: [must(BAR.push.focus)],
  dial: [must(BAR.push.dial)],
};

const DIGIT: Table = {
  digit: [must(BAR.digit.pop)],
  wheel: [must(BAR.digit.wheel, "click")],
};

const LAST_DIGIT: Table = {
  digit: [must(BAR.digit.pop)],
  wheel: [must(BAR.digit.wheel, "click")],
  "wheel-fall": [must(BAR.digit.pawl)],
};

const SLIP: Table = {
  wheel: [must([0, DUR.slip])],
  shake: [must(BAR.slip.shake)],
  cloud: [at(BAR.slip.cloud, "out")],
  delta: [at(BAR.slip.delta, "click")],
  banner: [at(BAR.slip.banner, "out")],
  digits: [must(BAR.slip.digits)],
  focus: [must(BAR.slip.focus)],
};

const ENGAGE: Table = {
  wheel: [must(BAR.engage.wheel, "click")],
  "wheel-fall": [must([BAR.engage.wheel[0] + BAR.engage.wheel[1], DUR.tick])],
  hub: [must(BAR.engage.hub)],
  holder: [must(BAR.engage.holder)],
  stamp: [must([BAR.engage.stamp, DUR.stamp], "click")],
};

const TAIL = BAR.passkey.tail;

const WAIT: Table = {
  wheel: [must(BAR.wait.creep, "out")],
  "wheel-ride": [must(BAR.wait.creep)],
  tap: Array.from({ length: BAR.wait.taps }, (_, index) =>
    at([BAR.wait.lift[1] + BAR.wait.gap * index, BAR.wait.tap]),
  ),
};

const SWEEP: Table = {
  wheel: [must(BAR.passkey.sweep)],
  "wheel-ride": [must(BAR.passkey.sweep)],
  "wheel-fall": [must([BAR.passkey.clicks.at(-1)!, DUR.tick])],
  rack: BAR.passkey.clicks.map((click) =>
    late([click, BAR.passkey.rack], DUR.tick, "click"),
  ),
  hub: [must(BAR.passkey.hub)],
  holder: [must([BAR.engage.holder[0] + TAIL, BAR.engage.holder[1]])],
  stamp: [must([BAR.engage.stamp + TAIL, DUR.stamp], "click")],
};

const LEAVE: Table = {
  pawl: [must(BAR.leave.pawl, "out")],
  panel: [must(BAR.leave.dim)],
};

const TAB: Table = {
  wheel: [0, 1].map((step) => must([DUR.tooth * step, DUR.tooth], "click")),
  "wheel-ride": [0, 1].map((step) => must([DUR.tooth * step, DUR.tooth])),
  "wheel-fall": [must([2 * DUR.tooth, DUR.tick])],
  hub: [must(BAR.tab.hub)],
  "panel-out": [must(BAR.tab.out, "in")],
  "panel-in": [must(BAR.tab.in, "out")],
};

const RISE = durationOf("B", "LOCK");
const LOWER = durationOf("LOCK", "B");

const CATCH_IN: Table = {
  pin: [must([RISE + BAR.pin.in[0], BAR.pin.in[1]], "click")],
  rod: [must([RISE + BAR.pin.in[0], BAR.pin.in[1]], "click")],
  hub: [must(BAR.pin.hub)],
};

const CATCH_OUT: Table = {
  pin: [must(BAR.pin.out, "in")],
  rod: [must(BAR.pin.out, "in")],
};

function pinCentres(page: Page): Promise<{
  pin: number;
  rod: number;
  opacity: { pin: string; rod: string };
}> {
  return page.evaluate(() => {
    const middle = (el: Element): number => {
      const box = el.getBoundingClientRect();
      return box.top + box.height / 2;
    };
    const pin = document.querySelector('[data-part="pin"]')!;
    const rod = document.querySelector('[data-part="edge-pin"]')!;
    return {
      pin: middle(pin.querySelector("circle")!),
      rod: middle(rod.querySelector("[data-shaft]")!),
      opacity: {
        pin: getComputedStyle(pin).opacity,
        rod: getComputedStyle(rod).opacity,
      },
    };
  });
}

const STRIKE: Table = {
  strike: [must([0, BAR.rows.strike], "out")],
  fold: [must([BAR.rows.strike, BAR.rows.fold], "in")],
  slide: [at([BAR.rows.strike, BAR.rows.fold], "in")],
};

const RELEASE: Table = {
  pawl: [must(BAR.release.pawl, "out")],
  wheel: [must(BAR.release.wheel, "free")],
  hub: [must(BAR.release.hub)],
  strike: [must(BAR.release.strike)],
};

function noCamera(seen: readonly { id: string }[]): void {
  expect(
    seen.filter((record) => record.id === ""),
    "the camera does not move",
  ).toEqual([]);
}

const SIZES = [
  { name: "desktop", width: 1440, height: 900, as: "code" },
  { name: "phone", width: 390, height: 844, as: "phoneCode" },
] as const;

for (const size of SIZES) {
  test.describe(size.name, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test("an email code: the tooth, the push-in, each digit, the slip and the hand-off", async ({
      page,
      motion,
    }) => {
      test.setTimeout(180_000);
      const mine = who[size.as];
      const { email } = mine;
      await skipOffer(page);
      await page.goto(`${RELYING_PARTY}/login`);
      await expect(view(page, "methods")).toBeVisible({ timeout: 20_000 });
      await still(page);

      let from = motion.mark();
      await view(page, "methods").locator("[data-method='email']").click();
      let seen = await motion.after(from, TOOTH);
      expectBars(seen, TOOTH);
      noCamera(seen);
      await expect(view(page, "email")).toBeVisible();
      await still(page);

      await view(page, "email").getByLabel("Email").fill(email);
      from = motion.mark();
      await view(page, "email")
        .getByRole("button", { name: "Send code" })
        .click();
      seen = await motion.after(from, PUSH);
      expectBars(seen, PUSH);
      expectCamera(seen, { duration: MOVE.pairs["A>A2"] });
      await expect(view(page, "code")).toBeVisible();
      await still(page);

      from = motion.mark();
      await page.keyboard.press("0");
      seen = await motion.after(from, DIGIT);
      expectBars(seen, DIGIT);
      noCamera(seen);
      await expectDigits(page, 1);
      await still(page);
      await typeCode(page, "0000");
      await expectDigits(page, 5);
      await still(page);

      from = motion.mark();
      await page.keyboard.press("1");
      seen = await motion.after(from, merge(LAST_DIGIT, SLIP));
      expectBars(seen, merge(LAST_DIGIT, SLIP));
      noCamera(seen);
      await expectDigits(page, 0);
      await still(page);

      setCode(email);
      from = motion.mark();
      await typeCode(page, "123456");
      const handed = merge(DIGIT, LAST_DIGIT, ENGAGE);
      seen = await motion.after(from, handed);
      expectBars(seen, handed);
      expectCamera(seen, {
        duration: MOVE.into.WHOLE,
        delay: BAR.engage.camera,
      });
      await arrival(page, mine.user);
    });
  });
}

test("a passkey: the wait, the three-tooth sweep and the hand-off", async ({
  page,
  motion,
  authenticator,
}) => {
  test.setTimeout(240_000);
  await page.addInitScript(() => {
    PublicKeyCredential.isConditionalMediationAvailable = async () => false;
  });
  await keyAdded(page, who.passkey);
  expect(await authenticator.credentials()).toHaveLength(1);
  await signedOutHere(page);
  await page.goto(`${RELYING_PARTY}/login`);
  await expect(view(page, "methods")).toBeVisible({ timeout: 20_000 });
  await still(page);

  const from = motion.mark();
  await view(page, "methods").locator("[data-method='passkey']").click();
  const both = merge(WAIT, SWEEP);
  const seen = await motion.after(from, both);
  expectBars(seen, both);
  expectCamera(seen, {
    duration: MOVE.into.WHOLE,
    delay: BAR.engage.camera + TAIL,
  });
  await arrival(page, who.passkey.user);
});

test("Google: the pawl lifts and the panel dims as the person leaves", async ({
  page,
  context,
  motion,
}) => {
  await fakeProvider(context, "google", {
    subject: who.google.subject,
    email: who.google.email,
    name: "Motion Google",
  });
  await skipOffer(page);
  await page.goto(`${RELYING_PARTY}/login`);
  await expect(view(page, "methods")).toBeVisible({ timeout: 20_000 });
  await still(page);

  const from = motion.mark();
  await view(page, "methods").locator("[data-method='google']").click();
  const seen = await motion.after(from, LEAVE);
  expectBars(seen, LEAVE);
  noCamera(seen);
  await arrival(page, who.google.user);
});

test("the account: a tab, the safety catch, a row struck and folded, and the release", async ({
  page,
  browser,
  motion,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.account);
  const elsewhere = await browser.newContext();
  await signIn(await elsewhere.newPage(), who.account);
  await openSection(page, "Devices");
  await still(page);
  await openSection(page, "Profile");
  await still(page);

  let from = motion.mark();
  await openSection(page, "Apps");
  let seen = await motion.after(from, TAB);
  expectBars(seen, TAB);
  noCamera(seen);
  await still(page);

  await openSection(page, "Security");
  await still(page);
  from = motion.mark();
  await view(page, "security")
    .getByRole("button", { name: "Add a passkey" })
    .click();
  await expect(view(page, "catch")).toBeVisible({ timeout: 20_000 });
  seen = await motion.after(from, CATCH_IN);
  expectBars(seen, CATCH_IN);
  expectCamera(seen, { duration: RISE });
  await still(page);
  const inside = await pinCentres(page);
  expect(inside.opacity, "the pin and the rod are shown").toEqual({
    pin: "1",
    rod: "1",
  });
  expect(
    Math.abs(inside.pin - inside.rod),
    "the rod lies at the end-on pin's own y",
  ).toBeLessThan(0.5);

  from = motion.mark();
  await page.keyboard.press("Escape");
  await expect(view(page, "security")).toBeVisible();
  seen = await motion.after(from, CATCH_OUT);
  expectBars(
    seen.filter((record) => record.id === "pin" || record.id === "rod"),
    CATCH_OUT,
  );
  expectCamera(seen, { duration: LOWER });
  await still(page);
  expect((await pinCentres(page)).opacity, "both are out again").toEqual({
    pin: "0",
    rod: "0",
  });

  await openSection(page, "Devices");
  await expect(view(page, "devices").locator("[data-sign-out]")).toHaveCount(1);
  await still(page);
  from = motion.mark();
  await view(page, "devices").locator("[data-sign-out]").click();
  seen = await motion.after(from, STRIKE);
  expectBars(seen, STRIKE);
  await expect(view(page, "devices").locator("li")).toHaveCount(1);
  await elsewhere.close();
  await still(page);

  await openSection(page, "Profile");
  await still(page);
  from = motion.mark();
  await view(page, "profile").getByRole("button", { name: "Sign out" }).click();
  seen = await motion.after(from, RELEASE);
  expectBars(seen, RELEASE);
  expectCamera(seen, { duration: MOVE.into.WHOLE, delay: BAR.release.camera });
});
