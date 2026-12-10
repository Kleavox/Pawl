import { expect, test, type Browser } from "@playwright/test";
import { type Framing } from "@pawl/ui/camera";

import { PROVIDER } from "./pass-account";
import { person, seed } from "./support/accounts";
import {
  apart,
  DESKTOPS,
  expectedPose,
  PHONES,
  poseOf,
  watchFrames,
} from "./support/drawing";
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
  member: person("paint"),
  owner: person("paintowner", { role: "ADMIN" }),
};

let member: Storage;
let owner: Storage;
let consent = "";

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  await seed(Object.values(who));
  breakClient();
  member = await stateOf(browser, who.member);
  consent = await consentAddress(browser, member);
  owner = await stateOf(browser, who.owner);
});

test.afterAll(() => {
  mendClient();
});

interface Route {
  name: string;
  path: () => string;
  framing: Framing;
  as: "guest" | "member" | "owner";
}

const ROUTES: Route[] = [
  { name: "sign-in", path: () => "/", framing: "A", as: "guest" },
  {
    name: "verify",
    path: () => `/verify?token=${"v".repeat(30)}`,
    framing: "A",
    as: "guest",
  },
  {
    name: "reset",
    path: () => `/reset?token=${"r".repeat(30)}`,
    framing: "A",
    as: "guest",
  },
  { name: "challenge", path: () => "/challenge", framing: "A", as: "guest" },
  { name: "link", path: () => "/link-oauth", framing: "A", as: "guest" },
  { name: "welcome", path: () => "/welcome", framing: "A", as: "guest" },
  { name: "profile", path: () => "/key/profile", framing: "B", as: "member" },
  { name: "devices", path: () => "/key/devices", framing: "B", as: "member" },
  { name: "apps", path: () => "/key/apps", framing: "B", as: "member" },
  { name: "security", path: () => "/key/security", framing: "B", as: "member" },
  { name: "registry", path: () => "/key/registry", framing: "B", as: "owner" },
  { name: "privacy", path: () => "/privacy", framing: "SHEET", as: "guest" },
  { name: "terms", path: () => "/terms", framing: "SHEET", as: "guest" },
  { name: "404", path: () => "/no/such/page", framing: "OFF", as: "guest" },
  { name: "400", path: () => BAD, framing: "A", as: "guest" },
  { name: "500", path: () => FAULT, framing: "A", as: "guest" },
  {
    name: "released",
    path: () => "/oauth/logout",
    framing: "WHOLE",
    as: "guest",
  },
  {
    name: "consent",
    path: () => consent,
    framing: "C",
    as: "member",
  },
  {
    name: "sign out",
    path: () => "/oauth/logout?client_id=fixture-app",
    framing: "A",
    as: "member",
  },
];

async function atFirstFrame(
  browser: Browser,
  viewport: { width: number; height: number },
): Promise<void> {
  const contexts = {
    guest: await browser.newContext({ viewport }),
    member: await browser.newContext({ viewport, storageState: member }),
    owner: await browser.newContext({ viewport, storageState: owner }),
  };
  try {
    for (const route of ROUTES) {
      const page = await contexts[route.as].newPage();
      const read = await watchFrames(page);
      await page.goto(`${PROVIDER}${route.path()}`);
      await page.waitForFunction(
        () => (window as unknown as { frames: unknown[] }).frames.length >= 24,
      );
      const frames = await read();
      const where = `${route.name} at ${viewport.width} x ${viewport.height}`;
      const first = frames[0]!;
      expect(first.framing, `${where}: the server's framing`).toBe(
        route.framing,
      );
      const want = expectedPose(route.framing, viewport);
      expect(
        apart(poseOf(first.transform), want),
        `${where}: the first frame is ${first.transform}, the camera says ${JSON.stringify(want)}`,
      ).toBeLessThan(0.05);
      for (const frame of frames) {
        expect(frame.moving, `${where}: nothing moves on arrival`).toBe(0);
        expect(
          apart(poseOf(frame.transform), poseOf(first.transform)),
          `${where}: the pose changed after the first frame`,
        ).toBeLessThan(0.01);
      }
      await page.close();
    }
  } finally {
    await Promise.all(Object.values(contexts).map((each) => each.close()));
  }
}

test.describe("every route paints at its framing on the first frame, and nothing glides on arrival", () => {
  for (const viewport of [...DESKTOPS, ...PHONES]) {
    test(`${viewport.width} x ${viewport.height}`, async ({ browser }) => {
      test.setTimeout(120_000);
      await atFirstFrame(browser, viewport);
    });
  }
});
