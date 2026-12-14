import { expect, type Browser, type Page } from "@playwright/test";

import {
  backKey,
  confirmByCode,
  openSection,
  PROVIDER,
  signIn,
  view,
} from "./pass-account";
import { confirmationLapsed, keyAdded, person, seed } from "./support/accounts";
import { test } from "./support/authenticator";
import { still } from "./support/motion";

const who = {
  plain: person("plain"),
  coded: person("coded"),
  keyed: person("keyed"),
  backed: person("backed"),
  framedDesk: person("framedesk"),
  framedPhone: person("framephone"),
  quick: person("quickexit"),
  popped: person("popback"),
};

test.beforeAll(async () => {
  test.setTimeout(120_000);
  await seed(Object.values(who));
});

interface Seen {
  revokes: number[];
  confirms: number[];
}

function watch(page: Page): Seen {
  const seen: Seen = { revokes: [], confirms: [] };
  page.on("response", (response) => {
    const { pathname } = new URL(response.url());
    if (pathname === "/api/sessions/revoke-all") {
      seen.revokes.push(response.status());
    } else if (/^\/api\/confirm\/(otp|passkey)\/verify$/u.test(pathname)) {
      seen.confirms.push(response.status());
    }
  });
  return seen;
}

async function otherDevice(
  browser: Browser,
  who: { user: string; email: string },
) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, who);
  return { context, page };
}

async function aliveElsewhere(page: Page): Promise<boolean> {
  const session = await page.request.get(`${PROVIDER}/api/session`);
  return ((await session.json()) as { authenticated: boolean }).authenticated;
}

test("a password does not confirm: the server asks for a passkey or a code", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(page, who.plain);
  const asked = await page.request.post(`${PROVIDER}/api/sessions/revoke-all`, {
    data: { keepCurrent: true },
  });
  expect(asked.status()).toBe(409);
  expect(await asked.json()).toMatchObject({
    code: "confirmation_required",
    needs: ["passkey", "code"],
  });
  expect(await aliveElsewhere(page)).toBe(true);
});

test("a stale confirmation asks for a code, then the original action completes exactly once", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.coded);
  const other = await otherDevice(browser, who.coded);
  const seen = watch(page);

  await openSection(page, "Devices");
  await expect(view(page, "devices").locator("li")).toHaveCount(2);
  await confirmByCode(page, who.coded, () =>
    view(page, "devices")
      .getByRole("button", { name: "Sign out everywhere else" })
      .click(),
  );
  await expect(
    view(page, "devices").getByText("Signed out everywhere else."),
  ).toBeVisible({ timeout: 20_000 });
  expect(seen.revokes, "refused once, then done once").toEqual([409, 200]);
  expect(seen.confirms).toEqual([200]);
  expect(await aliveElsewhere(other.page)).toBe(false);
  expect(await aliveElsewhere(page)).toBe(true);
  await other.context.close();
});

test("a stale confirmation asks for a passkey too, and the original action completes exactly once", async ({
  page,
  browser,
  authenticator,
}) => {
  test.setTimeout(300_000);
  await keyAdded(page, who.keyed);
  const other = await otherDevice(browser, who.keyed);
  const before = await authenticator.signCount();
  confirmationLapsed(who.keyed);
  const seen = watch(page);

  await openSection(page, "Devices");
  await expect(view(page, "devices").locator("li")).toHaveCount(2);
  await view(page, "devices")
    .getByRole("button", { name: "Sign out everywhere else" })
    .click();
  const asked = view(page, "catch");
  await expect(asked).toBeVisible({ timeout: 20_000 });
  await expect(asked).toContainText(
    "This one needs a fresh check. Good for 5 minutes.",
  );
  await asked.getByRole("button", { name: "Use a passkey" }).click();
  await expect(
    view(page, "devices").getByText("Signed out everywhere else."),
  ).toBeVisible({ timeout: 20_000 });

  expect(seen.revokes, "refused once, then done once").toEqual([409, 200]);
  expect(seen.confirms).toEqual([200]);
  expect(await authenticator.signCount()).toBeGreaterThan(before);
  expect(await aliveElsewhere(other.page)).toBe(false);
  expect(await aliveElsewhere(page)).toBe(true);
  await other.context.close();
});

test("going back from the catch sends nothing, and the action does not run behind it", async ({
  page,
  browser,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.backed);
  const other = await otherDevice(browser, who.backed);
  const seen = watch(page);

  await openSection(page, "Devices");
  await expect(view(page, "devices").locator("li")).toHaveCount(2);
  await view(page, "devices")
    .getByRole("button", { name: "Sign out everywhere else" })
    .click();
  await expect(view(page, "catch")).toBeVisible({ timeout: 20_000 });
  await backKey(page, "catch").click();
  await expect(view(page, "devices")).toBeVisible();
  await expect(view(page, "devices").locator("li")).toHaveCount(2);
  expect(seen.revokes).toEqual([409]);
  expect(seen.confirms).toEqual([]);
  expect(await aliveElsewhere(other.page)).toBe(true);
  await other.context.close();
});

interface Size {
  width: number;
  height: number;
}

function outsideOf(
  page: Page,
  selectors: Record<string, string>,
  size: Size,
): Promise<string[]> {
  return page.evaluate(
    ({ selectors, size }) => {
      const outside: string[] = [];
      for (const [name, selector] of Object.entries(selectors)) {
        const found = [...document.querySelectorAll(selector)];
        if (found.length === 0) outside.push(`${name}: not in the page`);
        for (const el of found) {
          const { left, top, right, bottom } = el.getBoundingClientRect();
          if (
            left < 0 ||
            top < 0 ||
            right > size.width ||
            bottom > size.height
          ) {
            outside.push(
              `${name}: ${JSON.stringify({ left, top, right, bottom })}`,
            );
          }
        }
      }
      return outside;
    },
    { selectors, size },
  );
}

const framingOf = (page: Page): Promise<string> =>
  page.evaluate(() => document.documentElement.dataset.framing ?? "");

const CONTROLS = (panel: string): Record<string, string> => ({
  [`${panel} card`]: ["button", "a", "input", "h1", "h2", "p"]
    .map((tag) => `[data-view-panel="${panel}"] ${tag}`)
    .join(", "),
});

const PARTS: Record<string, string> = {
  pin: '[data-part="pin"] circle',
  rod: '[data-part="edge-pin"] [data-shaft]',
  pawl: '[data-part="pawl"]',
};

const SIZES = [
  { name: "desktop", width: 1440, height: 900, window: 900, who: "framedDesk" },
  { name: "phone", width: 390, height: 844, window: 290, who: "framedPhone" },
] as const;

for (const size of SIZES) {
  test.describe(`the catch's framing on a ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });

    test("keeps the pin, the rod, the pawl and every control in the window once the camera rests, in both steps, and goes back to B", async ({
      page,
    }) => {
      test.setTimeout(240_000);
      const window = { width: size.width, height: size.window };
      const screen = { width: size.width, height: size.height };
      await signIn(page, who[size.who]);
      await openSection(page, "Security");
      await still(page);
      expect(await framingOf(page)).toBe("B");
      await view(page, "security")
        .getByRole("button", { name: "Add a passkey" })
        .click();
      await expect(view(page, "catch")).toBeVisible({ timeout: 20_000 });
      await still(page);
      expect(await framingOf(page)).toBe("LOCK");
      const parts = { ...PARTS };
      if (size.name === "desktop") {
        await page.evaluate(() => {
          for (const each of document.querySelectorAll(
            '[data-part="item-balloon"]',
          )) {
            if (each.textContent === "8") each.setAttribute("data-eight", "");
          }
        });
        parts["balloon 8"] = "[data-eight] circle";
      }
      expect(await outsideOf(page, parts, window), "the parts").toEqual([]);
      expect(
        await outsideOf(page, CONTROLS("catch"), screen),
        "the choice",
      ).toEqual([]);

      await view(page, "catch")
        .getByRole("button", { name: "Email me a code" })
        .click();
      await expect(view(page, "code")).toBeVisible({ timeout: 20_000 });
      await still(page);
      expect(
        await outsideOf(page, CONTROLS("code"), screen),
        "the code step",
      ).toEqual([]);

      await backKey(page, "code").click();
      await expect(view(page, "security")).toBeVisible();
      await still(page);
      expect(await framingOf(page)).toBe("B");
      await view(page, "security")
        .getByRole("button", { name: "Add a passkey" })
        .click();
      await expect(view(page, "catch")).toBeVisible({ timeout: 20_000 });
      await still(page);
      expect(await framingOf(page)).toBe("LOCK");
      expect(await outsideOf(page, parts, window), "the parts again").toEqual(
        [],
      );

      await backKey(page, "catch").click();
      await expect(view(page, "security")).toBeVisible();
      await still(page);
      expect(await framingOf(page)).toBe("B");
    });
  });
}

test("leaving the catch before the camera has arrived leaves neither the pin nor the rod behind", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.quick);
  await openSection(page, "Security");
  await still(page);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Animation.enable");
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.1 });
  await view(page, "security")
    .getByRole("button", { name: "Add a passkey" })
    .click();
  await expect(view(page, "catch")).toBeVisible({ timeout: 20_000 });
  const waiting = await page.evaluate(() =>
    document
      .getAnimations()
      .filter((each) => each.id === "pin" || each.id === "rod")
      .map(
        (each) =>
          Number(each.currentTime) < Number(each.effect!.getTiming().delay),
      ),
  );
  expect(
    waiting,
    "the pin and the rod are still waiting for the camera",
  ).toEqual([true, true]);
  await page.keyboard.press("Escape");
  await expect(view(page, "security")).toBeVisible();
  await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 });
  await still(page);
  expect(await framingOf(page)).toBe("B");
  const opacity = await page.evaluate(() =>
    ["pin", "edge-pin"].map(
      (name) =>
        getComputedStyle(document.querySelector(`[data-part="${name}"]`)!)
          .opacity,
    ),
  );
  expect(opacity, "the pin and the rod are not shown").toEqual(["0", "0"]);
});

test("the browser's Back out of the catch takes the pin and the rod out, and the pawl answers a tap as it does anywhere else", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await signIn(page, who.popped);
  await openSection(page, "Security");
  await still(page);
  await view(page, "security")
    .getByRole("button", { name: "Add a passkey" })
    .click();
  await expect(view(page, "catch")).toBeVisible({ timeout: 20_000 });
  await still(page);
  const shown = (): Promise<string[]> =>
    page.evaluate(() =>
      ["pin", "edge-pin"].map(
        (name) =>
          getComputedStyle(document.querySelector(`[data-part="${name}"]`)!)
            .opacity,
      ),
    );
  expect(await shown(), "the pin and the rod are in").toEqual(["1", "1"]);

  await page.goBack();
  await expect(view(page, "catch")).toBeHidden();
  await still(page);
  expect(await framingOf(page)).toBe("B");
  expect(await shown(), "the pin and the rod are out").toEqual(["0", "0"]);

  const watching = page.evaluate(
    () =>
      new Promise<{ nodded: boolean; pin: string[] }>((resolve) => {
        const opacities: string[] = [];
        let nodded = false;
        const until = performance.now() + 800;
        const look = (): void => {
          if (document.getAnimations().some((each) => each.id === "egg-pawl")) {
            nodded = true;
          }
          for (const name of ["pin", "edge-pin"]) {
            opacities.push(
              getComputedStyle(document.querySelector(`[data-part="${name}"]`)!)
                .opacity,
            );
          }
          if (performance.now() < until) requestAnimationFrame(look);
          else resolve({ nodded, pin: opacities });
        };
        look();
      }),
  );
  await page.locator('[data-part="pawl"]').first().dispatchEvent("click");
  const seen = await watching;
  expect(seen.nodded, "the tap nods the pawl").toBe(true);
  expect(
    seen.pin.filter((opacity) => opacity !== "0"),
    "the pin and the rod stay out while the pawl moves",
  ).toEqual([]);
});
