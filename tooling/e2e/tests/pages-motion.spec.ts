import { expect, test, type Page } from "@playwright/test";
import { BAR, DUR, NAV_HOLD, NAV_HOLD_ALLOW } from "@pawl/ui/motion";

import { PROVIDER } from "./pass-account";
import { person, seed } from "./support/accounts";
import { isToken, sameEase, type Ease, type Styled } from "./support/motion";
import {
  BAD,
  breakClient,
  consentAddress,
  FAULT,
  mendClient,
  stateOf,
  type Storage,
} from "./support/pages";

const who = {
  member: person("pages"),
  allow: person("allows"),
  deny: person("denies"),
};

let member: Storage;
let allow: Storage;
let deny: Storage;
let consent = "";
let consentAllow = "";
let consentDeny = "";

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  await seed(Object.values(who));
  breakClient();
  member = await stateOf(browser, who.member);
  consent = await consentAddress(browser, member);
  allow = await stateOf(browser, who.allow);
  consentAllow = await consentAddress(browser, allow);
  deny = await stateOf(browser, who.deny);
  consentDeny = await consentAddress(browser, deny);
});

test.afterAll(() => {
  mendClient();
});

const READ = (): Styled[] =>
  document
    .getAnimations()
    .filter((animation) => animation instanceof CSSAnimation)
    .map((animation) => {
      const effect = animation.effect as KeyframeEffect;
      const timing = effect.getTiming();
      const properties = new Set<string>();
      for (const frame of effect.getKeyframes()) {
        for (const key of Object.keys(frame)) {
          if (
            !["offset", "computedOffset", "easing", "composite"].includes(key)
          ) {
            properties.add(key);
          }
        }
      }
      const el = effect.target as Element;
      return {
        name: (animation as CSSAnimation).animationName,
        target:
          el.getAttribute("data-part") ||
          el.getAttribute("data-enter") ||
          el.getAttribute("data-stamp") ||
          (el.hasAttribute("data-sent") ? "sent" : el.tagName.toLowerCase()),
        delay: Number(timing.delay),
        duration: Number(timing.duration),
        iterations: Number.isFinite(timing.iterations)
          ? Number(timing.iterations)
          : -1,
        easing: String(effect.getKeyframes()[0]?.easing ?? timing.easing),
        properties: [...properties],
      };
    });

async function watched(page: Page): Promise<void> {
  await page.addInitScript(
    `window.readStyled = (${READ.toString()}); window.addEventListener("DOMContentLoaded", () => { window.entering = window.readStyled(); });`,
  );
}

async function atLoad(page: Page, address: string): Promise<Styled[]> {
  await watched(page);
  await page.goto(address);
  await page.waitForLoadState("domcontentloaded");
  return page.evaluate(
    () => (window as unknown as { entering: Styled[] }).entering,
  );
}

interface Expected {
  name: string;
  target?: string;
  delay: number;
  duration: number;
  ease: Ease;
}

const same = (found: Styled, want: Expected): boolean =>
  found.name === want.name &&
  (want.target === undefined || found.target === want.target) &&
  found.delay === want.delay &&
  found.duration === want.duration &&
  sameEase(found.easing, want.ease);

function expectEntrance(found: readonly Styled[], wanted: Expected[]): void {
  const listed = found
    .map(
      (each) =>
        `${each.name} on ${each.target} ${each.delay}+${each.duration} ${each.easing}`,
    )
    .join("\n");
  expect(found.length, `the page animates:\n${listed}`).toBeGreaterThan(0);
  for (const each of found) {
    expect(each.iterations, `${each.name} repeats`).toBe(1);
    expect(
      each.properties.filter(
        (name) => !["transform", "opacity"].includes(name),
      ),
      `${each.name} moves more than transform and opacity`,
    ).toEqual([]);
    expect(isToken(each.easing), `${each.name}: ${each.easing}`).toBe(true);
    expect(
      wanted.some((want) => same(each, want)),
      `${each.name} on ${each.target} runs ${each.delay}+${each.duration} ${each.easing}, which no token asks for:\n${listed}`,
    ).toBe(true);
  }
  for (const want of wanted) {
    if (want.target === undefined) continue;
    expect(
      found.some((each) => same(each, want)),
      `no ${want.name} on ${want.target} at ${want.delay}+${want.duration} among:\n${listed}`,
    ).toBe(true);
  }
}

const rows = (count: number): Expected[] =>
  Array.from({ length: count }, (_, index) => ({
    name: "slide-over",
    target: "row",
    delay: BAR.consent.rows[0] + DUR.tick * index,
    duration: BAR.consent.rows[1],
    ease: "out",
  }));

const ENTERING: Expected[] = [
  {
    name: "draw-across",
    target: "line",
    delay: 0,
    duration: BAR.consent.cut[1],
    ease: "out",
  },
  {
    name: "drop-down",
    target: "path",
    delay: BAR.consent.arrows[0],
    duration: BAR.consent.arrows[1],
    ease: "out",
  },
  {
    name: "appear",
    target: "hatch",
    delay: BAR.consent.hatch[0],
    duration: BAR.consent.hatch[1],
    ease: "linear",
  },
  {
    name: "appear",
    target: "buttons",
    delay: BAR.consent.buttons[0],
    duration: BAR.consent.buttons[1],
    ease: "linear",
  },
];

test("consent: the cut line is drawn, the hatching and arrows appear, the rows slide in, then the buttons", async ({
  browser,
}) => {
  const context = await browser.newContext({ storageState: member });
  const page = await context.newPage();
  const found = await atLoad(page, `${PROVIDER}${consent}`);
  const shown = await page.locator('[data-enter="row"]').count();
  expect(shown).toBeGreaterThan(0);
  expectEntrance(found, [...ENTERING, ...rows(shown)]);
  expect(
    found.filter((each) => each.name === "slide-over"),
    "one slide for each row",
  ).toHaveLength(shown);
  await context.close();
});

async function slowed(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.1 });
}

async function deciding(
  page: Page,
  decision: "Allow" | "Deny",
): Promise<{ found: Styled[]; held: number }> {
  const read = page.evaluate(
    () =>
      new Promise<Styled[]>((resolve) => {
        const watcher = new MutationObserver(() => {
          watcher.disconnect();
          requestAnimationFrame(() =>
            resolve(
              (
                window as unknown as { readStyled: () => Styled[] }
              ).readStyled(),
            ),
          );
        });
        watcher.observe(document.documentElement, {
          attributes: true,
          attributeFilter: ["data-decision"],
        });
      }),
  );
  const posted = new Promise<number>((resolve) => {
    page.once("request", (request) => {
      if (request.method() === "POST") resolve(Date.now());
    });
  });
  const clicked = Date.now();
  await page.getByRole("button", { name: decision, exact: true }).click();
  const found = await read;
  return { found, held: (await posted) - clicked };
}

test("consent, allowed: the stamp lands, each row says it was sent, and the post is held for the stamp", async ({
  browser,
}) => {
  const context = await browser.newContext({ storageState: allow });
  const page = await context.newPage();
  await slowed(page);
  await watched(page);
  await page.goto(`${PROVIDER}${consentAllow}`);
  const shown = await page.locator('[data-enter="row"]').count();
  const { found, held } = await deciding(page, "Allow");
  expectEntrance(found, [
    {
      name: "land",
      target: "approved",
      delay: BAR.consent.stamp[0],
      duration: BAR.consent.stamp[1],
      ease: "click",
    },
    ...Array.from({ length: shown }, (_, index) => ({
      name: "slide-over",
      target: "sent",
      delay: BAR.consent.sent[0] + BAR.consent.sentApart * index,
      duration: BAR.consent.sent[1],
      ease: "out" as const,
    })),
    ...ENTERING.slice(0, 3),
  ]);
  expect(held, "the post waits for the stamp").toBeGreaterThanOrEqual(
    NAV_HOLD_ALLOW - 40,
  );
  await context.close();
});

test("consent, denied: the cut line is drawn back, the stamp lands, and the post is held for it", async ({
  browser,
}) => {
  const context = await browser.newContext({ storageState: deny });
  const page = await context.newPage();
  await slowed(page);
  await watched(page);
  await page.goto(`${PROVIDER}${consentDeny}`);
  const { found, held } = await deciding(page, "Deny");
  expectEntrance(found, [
    {
      name: "draw-back",
      target: "line",
      delay: BAR.consent.retract[0],
      duration: BAR.consent.retract[1],
      ease: "in",
    },
    {
      name: "land",
      target: "denied",
      delay: BAR.consent.stamp[0],
      duration: BAR.consent.stamp[1],
      ease: "click",
    },
    ...ENTERING.slice(0, 3),
  ]);
  expect(held, "the post waits for the stamp").toBeGreaterThanOrEqual(
    NAV_HOLD - 40,
  );
  await context.close();
});

const PAGES: {
  name: string;
  address: () => string;
  as: "guest" | "member";
  wanted: Expected[];
}[] = [
  {
    name: "released",
    address: () => "/oauth/logout",
    as: "guest",
    wanted: [
      {
        name: "raise",
        target: "pawl",
        delay: BAR.release.pawl[0],
        duration: BAR.release.pawl[1],
        ease: "out",
      },
      {
        name: "raise",
        target: "spring",
        delay: BAR.release.pawl[0],
        duration: BAR.release.pawl[1],
        ease: "out",
      },
      {
        name: "raise",
        target: "detail-pawl",
        delay: BAR.release.pawl[0],
        duration: BAR.release.pawl[1],
        ease: "out",
      },
      {
        name: "rise",
        target: "edge-pawl",
        delay: BAR.release.pawl[0],
        duration: BAR.release.pawl[1],
        ease: "out",
      },
      {
        name: "coast",
        target: "wheel",
        delay: BAR.release.wheel[0],
        duration: BAR.release.wheel[1],
        ease: "free",
      },
      {
        name: "coast",
        target: "train",
        delay: BAR.release.wheel[0],
        duration: BAR.release.wheel[1],
        ease: "free",
      },
      {
        name: "coast",
        target: "detail-wheel",
        delay: BAR.release.wheel[0],
        duration: BAR.release.wheel[1],
        ease: "free",
      },
    ],
  },
  {
    name: "sign out",
    address: () => "/oauth/logout?client_id=fixture-app",
    as: "member",
    wanted: [
      {
        name: "test-hold",
        target: "pawl",
        delay: BAR.fault.test[0],
        duration: BAR.fault.test[1],
        ease: "out",
      },
      {
        name: "test-hold",
        target: "spring",
        delay: BAR.fault.test[0],
        duration: BAR.fault.test[1],
        ease: "out",
      },
      {
        name: "test-hold",
        target: "detail-pawl",
        delay: BAR.fault.test[0],
        duration: BAR.fault.test[1],
        ease: "out",
      },
      {
        name: "test-rise",
        target: "edge-pawl",
        delay: BAR.fault.test[0],
        duration: BAR.fault.test[1],
        ease: "out",
      },
      {
        name: "test-yield",
        target: "wheel",
        delay: BAR.fault.test[0],
        duration: BAR.fault.test[1],
        ease: "out",
      },
      {
        name: "test-yield",
        target: "train",
        delay: BAR.fault.test[0],
        duration: BAR.fault.test[1],
        ease: "out",
      },
      {
        name: "test-yield",
        target: "detail-wheel",
        delay: BAR.fault.test[0],
        duration: BAR.fault.test[1],
        ease: "out",
      },
    ],
  },
  {
    name: "400",
    address: () => BAD,
    as: "guest",
    wanted: [
      {
        name: "appear",
        target: "cloud",
        delay: BAR.fault.cloud[0],
        duration: BAR.fault.cloud[1],
        ease: "linear",
      },
      {
        name: "pop",
        target: "delta",
        delay: BAR.fault.delta[0],
        duration: BAR.fault.delta[1],
        ease: "click",
      },
    ],
  },
  {
    name: "404",
    address: () => "/no/such/page",
    as: "guest",
    wanted: [
      {
        name: "settle",
        target: "note",
        delay: BAR.fault.note[0],
        duration: BAR.fault.note[1],
        ease: "out",
      },
    ],
  },
  {
    name: "500",
    address: () => FAULT,
    as: "guest",
    wanted: [
      {
        name: "tear-off",
        target: "tear",
        delay: BAR.fault.tear[0],
        duration: BAR.fault.tear[1],
        ease: "in",
      },
    ],
  },
  {
    name: "privacy sheet",
    address: () => "/privacy",
    as: "guest",
    wanted: [
      {
        name: "lay-down",
        target: "sheet",
        delay: BAR.sheet.land[0],
        duration: BAR.sheet.land[1],
        ease: "out",
      },
      {
        name: "nudge",
        target: "under",
        delay: BAR.sheet.nudge[0],
        duration: BAR.sheet.nudge[1],
        ease: "out",
      },
      {
        name: "grow",
        target: "marker",
        delay: 0,
        duration: DUR.in,
        ease: "linear",
      },
    ],
  },
];

for (const each of PAGES) {
  test(`the ${each.name} page plays its entrance once, on transform and opacity, by the tokens`, async ({
    browser,
  }) => {
    const context = await browser.newContext(
      each.as === "member" ? { storageState: member } : {},
    );
    const page = await context.newPage();
    const found = await atLoad(page, `${PROVIDER}${each.address()}`);
    expectEntrance(found, each.wanted);
    await context.close();
  });
}

test("the released page turns Detail D with the pawl and the wheel, and says the pawl is clear, with no script", async ({
  browser,
}) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(`${PROVIDER}/oauth/logout`);
  await expect(page.locator('[data-shows="clear"]')).toHaveCSS("opacity", "1");
  await expect(page.locator('[data-shows="engaged"]')).toHaveCSS(
    "opacity",
    "0",
  );
  await expect(page.locator('[data-shows="clear"]')).toHaveText(
    "PAWL CLEAR · SCALE 2.6 : 1",
  );
  const apart = (): Promise<number> =>
    page.evaluate(() => {
      const on = (m: DOMMatrix, x: number, y: number) =>
        new DOMPoint(x, y).matrixTransform(m);
      const matrix = (el: Element): DOMMatrix => {
        const m = (el as SVGGraphicsElement).getCTM()!;
        return new DOMMatrix([m.a, m.b, m.c, m.d, m.e, m.f]);
      };
      let worst = 0;
      for (const [driver, points] of [
        [
          "pawl",
          [
            [760, 582],
            [900, 540],
          ],
        ],
        [
          "wheel",
          [
            [760, 540],
            [1100, 900],
          ],
        ],
      ] as const) {
        const main = document.querySelector(`[data-part="${driver}"] path`)!;
        const follower = document.querySelector(
          `[data-part="detail-${driver}"]`,
        )!;
        const inner = follower.querySelector("g[transform]")!;
        const scale = (
          inner as SVGGraphicsElement
        ).transform.baseVal.consolidate()!.matrix;
        const magnify = new DOMMatrix([
          scale.a,
          scale.b,
          scale.c,
          scale.d,
          scale.e,
          scale.f,
        ]);
        const there = matrix(inner.querySelector("path")!);
        for (const [x, y] of points) {
          const seen = on(there, x, y);
          const want = on(matrix(main), x, y).matrixTransform(magnify);
          worst = Math.max(worst, Math.hypot(seen.x - want.x, seen.y - want.y));
        }
      }
      return worst;
    });
  await expect.poll(apart, { timeout: 10_000 }).toBeLessThan(0.5);
  await context.close();
});
