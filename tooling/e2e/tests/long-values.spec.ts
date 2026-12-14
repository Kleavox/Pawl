import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test, type Page } from "@playwright/test";

import {
  expectDigits,
  openSection,
  PROBE_PASSWORD,
  PROVIDER,
  RELYING_PARTY,
  goKey,
  skipOffer,
  view,
} from "./pass-account";
import { person, seed, sqlBatch, type Person } from "./support/accounts";
import { arrival } from "./support/client";
import { dejaVu, fontsStand } from "./support/fonts";
import { still } from "./support/motion";

const repo = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
);

const stamp = Date.now().toString(36);

const LONG: Person = {
  ...person("longvalues", { role: "ADMIN" }),
  user: `lv${stamp}`.padEnd(24, "x").slice(0, 24),
  email: `${stamp}${"w".repeat(52 - stamp.length)}@example.com`,
};

const CLIENT_NAME = "QuarterlyReconciliationDashboardSuiteXYZ";

const CLIENT = `long-${stamp}`;

const REFUSED_NAME = "RefusedQuarterlyReconciliationSuiteXYZAB";

const REFUSED = `refused-${stamp}`;

const DEVICE =
  "Firefox/ESR-Unstable-Nightly-Debug-Build-on-WindowsServer-DataCenter-Evaluation-Edition";

const PLACE = "Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch, GB";

const CHALLENGE = "a".repeat(43);

const authorizeFor = (client: string): string =>
  `/oauth/authorize?client_id=${client}` +
  `&redirect_uri=${encodeURIComponent(`${RELYING_PARTY}/outside/callback`)}` +
  `&response_type=code&scope=${encodeURIComponent("openid profile email")}` +
  `&state=s&nonce=n&code_challenge=${CHALLENGE}&code_challenge_method=S256`;

const AUTHORIZE = authorizeFor(CLIENT);

test.beforeAll(async () => {
  test.setTimeout(180_000);
  expect(LONG.email).toHaveLength(64);
  expect(LONG.user).toHaveLength(24);
  expect(CLIENT_NAME).toHaveLength(40);
  expect(REFUSED_NAME).toHaveLength(40);
  await seed([LONG]);
  for (const [id, name, rule] of [
    [CLIENT, CLIENT_NAME, []],
    [REFUSED, REFUSED_NAME, ["--allow-email", "nobody@example.org"]],
  ] as const) {
    execFileSync(
      "cargo",
      [
        "run",
        "-q",
        "-p",
        "cli",
        "--",
        "client",
        "register",
        "--local",
        "--id",
        id,
        "--name",
        name,
        "--trust",
        "outside",
        "--redirect-uri",
        `${RELYING_PARTY}/outside/callback`,
        "--public",
        ...rule,
      ],
      { cwd: repo, stdio: ["ignore", "ignore", "inherit"] },
    );
  }
  const now = new Date();
  const later = (ms: number): string =>
    `'${new Date(now.getTime() + ms).toISOString()}'`;
  sqlBatch([
    `INSERT INTO sessions (id, user_id, auth_version, created_at, authenticated_at, last_seen_at, expires_at, ends_at, device, place) SELECT 'long-device-${stamp}', id, auth_version, '${now.toISOString()}', '${now.toISOString()}', '${now.toISOString()}', ${later(3_600_000)}, ${later(7 * 86_400_000)}, '${DEVICE}', '${PLACE}' FROM users WHERE email = '${LONG.email}'`,
  ]);
});

test.afterAll(() => {
  sqlBatch([
    `DELETE FROM oauth_clients WHERE id IN ('${CLIENT}', '${REFUSED}')`,
  ]);
});

interface Overflow {
  where: string;
  panels: string[];
}

async function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const describe = (el: Element): string =>
      `${el.tagName.toLowerCase()}${el.getAttribute("data-view-panel") ? `[${el.getAttribute("data-view-panel")}]` : ""}${el.getAttribute("data-detail") ? `[detail ${el.getAttribute("data-detail")}]` : ""}${el.getAttribute("data-part") ? `[${el.getAttribute("data-part")}]` : ""} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
    const found: string[] = [];
    const frames = [
      ...document.querySelectorAll<HTMLElement>('[data-part="focus-frame"]'),
    ];
    for (const frame of frames) frame.style.display = "none";
    const roots = [
      ...document.querySelectorAll<HTMLElement>("[data-view-panel]"),
      ...document.querySelectorAll<HTMLElement>("[data-detail]"),
    ].filter((el) => el.offsetWidth > 0);
    for (const root of roots) {
      if (root.scrollWidth > root.offsetWidth) {
        found.push(
          `${describe(root)} ${root.scrollWidth} > ${root.offsetWidth}`,
        );
      }
      for (const el of root.querySelectorAll("*")) {
        if (!(el instanceof HTMLElement)) continue;
        if (el.offsetWidth === 0 || el.scrollWidth <= el.offsetWidth) continue;
        if (getComputedStyle(el).textOverflow === "ellipsis") continue;
        found.push(`${describe(el)} ${el.scrollWidth} > ${el.offsetWidth}`);
      }
    }
    for (const frame of frames) frame.style.removeProperty("display");
    return found;
  });
}

async function titleBlockStands(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    for (const cell of document.querySelectorAll<HTMLElement>("[data-cell]")) {
      if (cell.scrollWidth > cell.offsetWidth) {
        found.push(
          `cell ${cell.getAttribute("data-cell")} ${cell.scrollWidth} > ${cell.offsetWidth}`,
        );
      }
      for (const value of cell.querySelectorAll<HTMLElement>("[data-value]")) {
        const style = getComputedStyle(value);
        if (
          style.textOverflow !== "ellipsis" ||
          style.overflowX !== "hidden" ||
          style.whiteSpace !== "nowrap"
        ) {
          found.push(
            `value of ${cell.getAttribute("data-cell")} does not truncate with an ellipsis`,
          );
        }
      }
    }
    return found;
  });
}

async function refusedButtons(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const card = document.querySelector<HTMLElement>("[data-detail]")!;
    const frame = card.getBoundingClientRect();
    const controls = [
      ...card.querySelectorAll<HTMLElement>("button, a"),
    ].filter((el) => /^(Use another key|Back to )/u.test(el.textContent ?? ""));
    if (controls.length !== 2) found.push(`${controls.length} controls`);
    for (const el of controls) {
      const box = el.getBoundingClientRect();
      const name = (el.textContent ?? "").trim().slice(0, 20);
      if (box.left < frame.left - 0.5 || box.right > frame.right + 0.5) {
        found.push(`${name} leaves the card`);
      }
      if (el.scrollWidth > el.offsetWidth) found.push(`${name} spills`);
    }
    const [one, two] = controls.map((el) => el.getBoundingClientRect());
    if (
      one !== undefined &&
      two !== undefined &&
      one.left < two.right &&
      two.left < one.right &&
      one.top < two.bottom &&
      two.top < one.bottom
    ) {
      found.push("the two controls overlap");
    }
    return found;
  });
}

async function truncated(page: Page, cell: string): Promise<boolean> {
  return page.evaluate((id) => {
    const value = document.querySelector<HTMLElement>(
      `[data-cell="${id}"] [data-value]`,
    );
    return value !== null && value.scrollWidth > value.offsetWidth;
  }, cell);
}

async function listed(page: Page, name: string, text: string): Promise<void> {
  const panel = view(page, name);
  const wanted = panel.getByText(text).first();
  for (let turned = 0; turned < 8; turned += 1) {
    if ((await wanted.count()) > 0) return;
    const next = panel.getByRole("button", { name: "Next page" });
    if (
      (await next.count()) === 0 ||
      (await next.getAttribute("aria-disabled")) === "true"
    )
      break;
    await next.click();
  }
  await expect(wanted).toBeAttached({ timeout: 20_000 });
}

async function inside(
  page: Page,
  where: string,
  seen: Overflow[],
): Promise<void> {
  await still(page).catch(() => undefined);
  seen.push({ where, panels: await overflowing(page) });
  const cells = await titleBlockStands(page);
  if (cells.length > 0)
    seen.push({ where: `${where}, title block`, panels: cells });
}

const SIZES = [
  { name: "1440 x 900", width: 1440, height: 900 },
  { name: "390 x 844", width: 390, height: 844 },
] as const;

for (const size of SIZES) {
  test(`a 64-character email, a 24-character username, a 40-character app and a long device wrap inside their panels at ${size.name} in CI's fonts`, async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    sqlBatch([`DELETE FROM oauth_grants WHERE client_id = '${CLIENT}'`]);
    const context = await browser.newContext({
      viewport: { width: size.width, height: size.height },
    });
    const wide = await dejaVu(context);
    if (!wide) {
      test.info().annotations.push({
        type: "fonts",
        description:
          "DejaVu is not on this machine (set DEJAVU_DIR); the bundled fonts were measured instead",
      });
    }
    const page = await context.newPage();
    const seen: Overflow[] = [];
    await skipOffer(page);

    await page.goto(`${PROVIDER}${AUTHORIZE}`);
    await expect(view(page, "methods")).toBeVisible({ timeout: 30_000 });
    if (wide) {
      const faces = await fontsStand(page);
      expect(faces, "the substituted fonts loaded").toContain("loaded");
      expect(faces).not.toContain("error");
    }
    await inside(page, "ways in, for the long app", seen);
    expect(
      await truncated(page, "client"),
      "the long app's name is cut with an ellipsis in the title block",
    ).toBe(true);
    for (const fixed of ["title", "dwg-no", "sheet", "privacy", "terms"]) {
      expect(
        await truncated(page, fixed),
        `the fixed ${fixed} cell of the title block is shown whole`,
      ).toBe(false);
    }

    await view(page, "methods").locator("[data-method='email']").click();
    await expect(view(page, "email")).toBeVisible();
    await view(page, "email").getByLabel("Email").fill(LONG.email);
    await inside(page, "email, the 64-character address", seen);
    await view(page, "email")
      .getByRole("button", { name: "Send code" })
      .click();
    await expect(view(page, "code")).toBeVisible();
    await inside(page, "code, sent to the 64-character address", seen);
    await expectDigits(page, 0);
    await page.keyboard.press("Escape");
    await expect(view(page, "email")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(view(page, "methods")).toBeVisible();
    await still(page);

    await view(page, "methods").locator("[data-method='password']").click();
    const form = view(page, "password");
    await form.locator('input[name="email"]').fill(LONG.email);
    await form.locator('input[name="password"]').fill(PROBE_PASSWORD);
    await inside(page, "password, the 64-character address", seen);
    await goKey(page).click();

    await expect(
      page.getByRole("button", { name: "Allow", exact: true }),
    ).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /^Not / }).hover();
    await page.waitForFunction(
      () =>
        getComputedStyle(
          document.querySelector(
            "#consent [data-kind='ghost'] > [aria-hidden='true']",
          )!,
        ).translate !== "none",
    );
    await inside(
      page,
      "consent, with the long app, address and username, the pointer on Switch",
      seen,
    );
    await page.getByRole("button", { name: "Allow", exact: true }).click();
    await arrival(page, LONG.user).catch(() => undefined);

    await page.goto(`${PROVIDER}/key/profile`);
    await expect(view(page, "profile")).toBeVisible({ timeout: 30_000 });
    await expect(
      view(page, "profile").getByText(LONG.email).first(),
    ).toBeAttached();
    await inside(page, "profile", seen);
    const shows = {
      Devices: DEVICE,
      Apps: CLIENT_NAME,
      Security: "Recent sign-ins",
      Registry: CLIENT_NAME,
    } as const;
    for (const section of [
      "Devices",
      "Apps",
      "Security",
      "Registry",
    ] as const) {
      await openSection(page, section);
      await listed(page, section.toLowerCase(), shows[section]);
      await inside(page, section.toLowerCase(), seen);
    }

    await page.goto(
      `${PROVIDER}/oauth/logout?client_id=${CLIENT}&post_logout_redirect_uri=${encodeURIComponent(`${RELYING_PARTY}/`)}`,
    );
    await inside(page, "sign out, asked by the long app", seen);
    await page.goto(`${PROVIDER}/${"x".repeat(300)}`);
    await inside(page, "404, a 300-character path", seen);
    await page.goto(
      `${PROVIDER}/oauth/authorize?client_id=${"c".repeat(300)}&redirect_uri=${encodeURIComponent(`http://127.0.0.1:9/${"d".repeat(300)}`)}`,
    );
    await inside(page, "400, a 300-character client and address", seen);
    await page.goto(`${PROVIDER}${authorizeFor(REFUSED)}`);
    await expect(
      page.getByRole("heading", {
        name: `${REFUSED_NAME} doesn't let this key in.`,
      }),
    ).toBeVisible({ timeout: 30_000 });
    await inside(
      page,
      "refused, a 40-character app and a 64-character address",
      seen,
    );
    expect(
      await refusedButtons(page),
      "the refused page's two controls sit inside its card",
    ).toEqual([]);

    expect(
      seen.filter((each) => each.panels.length > 0),
      "no panel or card spills past its own width",
    ).toEqual([]);
    expect(seen.length).toBeGreaterThan(12);
    await context.close();
  });
}

interface Seen {
  label: string;
  lines: number;
  split: string[];
  labelWidth: number;
  gap: number | null;
  valueSpill: number;
  rowSpill: number;
  cardSpill: number;
  valueRight: number;
  sentRight: number;
  rowRight: number;
}

async function consentRows(page: Page): Promise<Seen[]> {
  return page.evaluate(() => {
    const word = /\S+/gu;
    return [
      ...document.querySelectorAll<HTMLElement>("li[data-enter='row']"),
    ].map((row) => {
      const label = row.querySelector<HTMLElement>("div > p")!;
      const value = row.children[1] as HTMLElement;
      const sent = row.children[2] as HTMLElement;
      const card = row.closest<HTMLElement>("[data-detail]")!;
      const text = label.firstChild!;
      const split: string[] = [];
      for (const found of (text.textContent ?? "").matchAll(word)) {
        const range = document.createRange();
        range.setStart(text, found.index);
        range.setEnd(text, found.index + found[0].length);
        const tops = new Set(
          [...range.getClientRects()].map((box) => Math.round(box.top)),
        );
        if (tops.size > 1) split.push(found[0]);
      }
      const own = row.getBoundingClientRect();
      const filled = (value.textContent ?? "").trim() !== "";
      return {
        label: (label.textContent ?? "").trim(),
        lines: Math.round(
          label.offsetHeight / parseFloat(getComputedStyle(label).lineHeight),
        ),
        split,
        labelWidth: label.offsetWidth,
        gap: filled
          ? value.getBoundingClientRect().left -
            label.getBoundingClientRect().right
          : null,
        valueSpill: value.scrollWidth - value.offsetWidth,
        rowSpill: row.scrollWidth - row.offsetWidth,
        cardSpill: card.scrollWidth - card.offsetWidth,
        valueRight: value.getBoundingClientRect().right - own.right,
        sentRight: sent.getBoundingClientRect().right - own.right,
        rowRight: own.right - card.getBoundingClientRect().right,
      };
    });
  });
}

test("the consent rows keep their labels whole beside a 64-character email and a 24-character username at 390 x 844", async ({
  browser,
}) => {
  test.setTimeout(120_000);
  sqlBatch([`DELETE FROM oauth_grants WHERE client_id = '${CLIENT}'`]);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  await dejaVu(context);
  const page = await context.newPage();
  await skipOffer(page);
  await page.goto(`${PROVIDER}${AUTHORIZE}`);
  await expect(view(page, "methods")).toBeVisible({ timeout: 30_000 });
  await view(page, "methods").locator("[data-method='password']").click();
  const form = view(page, "password");
  await form.locator('input[name="email"]').fill(LONG.email);
  await form.locator('input[name="password"]').fill(PROBE_PASSWORD);
  await goKey(page).click();
  await expect(
    page.getByRole("button", { name: "Allow", exact: true }),
  ).toBeVisible({ timeout: 30_000 });
  await still(page);
  const rows = await consentRows(page);
  expect(rows.map((row) => row.label)).toEqual([
    "Your username",
    "Your email",
    `A private ID, only for ${CLIENT_NAME}`,
  ]);
  for (const row of rows.slice(0, 2)) {
    expect(row.lines, `${row.label} stays on one line`).toBe(1);
    expect(row.split, `${row.label} has no word cut in two`).toEqual([]);
    expect(
      row.gap,
      `${row.label} has the value to its right, not over it`,
    ).toBeGreaterThanOrEqual(0);
    expect(
      row.valueSpill,
      `${row.label}'s value wraps in its column`,
    ).toBeLessThanOrEqual(0);
  }
  for (const row of rows) {
    expect(
      row.rowSpill,
      `${row.label}: the row fits the card`,
    ).toBeLessThanOrEqual(0);
    expect(
      row.cardSpill,
      `${row.label}: nothing spills past the card`,
    ).toBeLessThanOrEqual(0);
    expect(
      row.valueRight,
      `${row.label}: the value ends inside the row`,
    ).toBeLessThanOrEqual(0.5);
    expect(
      row.sentRight,
      `${row.label}: the SENT mark ends inside the row`,
    ).toBeLessThanOrEqual(0.5);
    expect(
      row.rowRight,
      `${row.label}: the row ends inside the card`,
    ).toBeLessThanOrEqual(0.5);
  }
  await context.close();
});
