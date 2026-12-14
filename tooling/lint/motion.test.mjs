import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { findMotionOffences } from "./motion.mjs";

const roots = [];

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

function tree(files) {
  const root = mkdtempSync(join(tmpdir(), "motion-"));
  roots.push(root);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(root, name, ".."), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
}

function rulesOf(files) {
  const root = tree(files);
  return findMotionOffences(root, Object.keys(files)).map(
    (offence) => `${offence.file}: ${offence.rule}`,
  );
}

const DURATION = "duration literal outside motion.ts and theme.css";
const TIMER = "timer or animation with a literal duration outside motion.ts";

test("finds a cubic-bezier written outside the token files", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.tsx": `const curve = "cubic-bezier(.2,.9,.1,1.15)";`,
    }),
    ["apps/key/src/a.tsx: cubic-bezier outside motion.ts and theme.css"],
  );
});

test("finds a duration written in milliseconds, in seconds, as a property or as a Tailwind class", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.css": `.x { transition: opacity 120ms; }`,
      "apps/key/src/b.ts": `el.animate(frames, { duration: 240, fill: "both" });`,
      "apps/key/src/c.ts": `el.animate(frames, { delay: 80 });`,
      "apps/key/src/d.css": `.x { transition: opacity .3s; }`,
      "apps/key/src/e.css": `.x { animation: slide 1s ease; }`,
      "apps/key/src/f.css": `.x { animation: slide 0.25s ease; }`,
      "apps/key/src/g.tsx": `const cls = "transition duration-150 delay-75";`,
      "apps/key/src/h.tsx": `const cls = "duration-[560ms]";`,
    }),
    [
      `apps/key/src/a.css: ${DURATION}`,
      `apps/key/src/b.ts: ${DURATION}`,
      `apps/key/src/c.ts: ${DURATION}`,
      `apps/key/src/d.css: ${DURATION}`,
      `apps/key/src/e.css: ${DURATION}`,
      `apps/key/src/f.css: ${DURATION}`,
      `apps/key/src/g.tsx: ${DURATION}`,
      `apps/key/src/h.tsx: ${DURATION}`,
    ],
  );
});

test("does not take a unit that only ends in s for a duration", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.css": `.x { height: 100svh; width: 50dvw; }`,
      "apps/key/src/b.tsx": `const cls = "h-[100svh] duration-(--dur-tick) delay-(--enter-rows)";`,
      "apps/key/src/c.ts": `const names = ["h1s", "item2s", "a-3s", "item_2s", "row_1s_total"];`,
      "apps/key/src/d.tsx": `const cls = "animate-[fade_var(--dur-in)_linear]";`,
    }),
    [],
  );
});

test("finds a duration inside a Tailwind arbitrary value written with underscores", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.tsx": `const cls = "animate-[fade_0.3s_linear]";`,
    }),
    [`apps/key/src/a.tsx: ${DURATION}`],
  );
});

test("finds a timer whose delay is a number, on one line or after a long callback", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.ts": `setTimeout(() => done(), 1500);`,
      "apps/key/src/b.ts": [
        `const tick = setInterval(() => {`,
        `  step(read(1, 2), { at: [3, 4] });`,
        `}, 1_000);`,
      ].join("\n"),
    }),
    [`apps/key/src/a.ts: ${TIMER}`, `apps/key/src/b.ts: ${TIMER}`],
  );
});

test("finds a delay that is arithmetic on literals", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.ts": `setTimeout(() => done(), 5 * 60 * 1000);`,
      "apps/key/src/b.ts": `setInterval(tick, 1_000 * 2);`,
      "apps/key/src/c.ts": `setTimeout(() => done(), 0.5 * 60);`,
      "apps/key/src/d.ts": `setTimeout(done, (15 + 5) * 1000);`,
    }),
    [
      `apps/key/src/a.ts: ${TIMER}`,
      `apps/key/src/b.ts: ${TIMER}`,
      `apps/key/src/c.ts: ${TIMER}`,
      `apps/key/src/d.ts: ${TIMER}`,
    ],
  );
});

test("reads the delay where it is, the second argument, not the last", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.ts": `setTimeout(done, 250, "later");`,
      "apps/key/src/b.ts": `setTimeout(done, NAV_HOLD, 300);`,
      "apps/key/src/c.ts": `setTimeout(done);`,
    }),
    [`apps/key/src/a.ts: ${TIMER}`],
  );
});

test("finds a duration given to animate as a number", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.ts": `part.animate(frames, 300);`,
      "apps/key/src/b.ts": `part.animate(frames, { duration: DUR.tick });`,
      "apps/key/src/c.ts": `part.animate(frames, 0);`,
      "apps/key/src/d.ts": `part.animate(frames);`,
    }),
    [`apps/key/src/a.ts: ${TIMER}`],
  );
});

test("lets a timer take a named constant, a call or a bare zero", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.ts": [
        `setTimeout(() => done(), NAV_HOLD);`,
        `setTimeout(() => done(), 0);`,
        `setTimeout(() => done(), hold);`,
        `setInterval(tick, SECOND);`,
        `setTimeout(() => done(), delay(300));`,
        `setTimeout(() => { go("a, 300"); }, SECOND);`,
        `setTimeout(done, 2 * SECOND);`,
      ].join("\n"),
    }),
    [],
  );
});

test("keeps the argument scan whole through quotes in regular expressions, JSX text, comments and templates", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.tsx": [
        `setTimeout(() => {`,
        `  const quoted = /["']/u.test(text);`,
        `  const closes = /[)}]/u.test(text);`,
        `  const half = 3 / 2 + total / 4;`,
        `  show(<p>don't wait</p>);`,
        `  // a comment with a quote ' and a bracket )`,
        `  /* and another ) with " */`,
        `  const note = \`it's \${list.map((each) => \`(\${each})\`).join(")")}\`;`,
        `}, SECOND);`,
      ].join("\n"),
      "apps/key/src/b.tsx": [
        `setTimeout(() => {`,
        `  const quoted = /["']/u.test(text);`,
        `  show(<p>don't wait</p>);`,
        `}, 300);`,
      ].join("\n"),
    }),
    [`apps/key/src/b.tsx: ${TIMER}`],
  );
});

test("finds a reduced-motion branch anywhere, token files included", () => {
  assert.deepEqual(
    rulesOf({
      "packages/ui/src/theme.css": `@media (prefers-reduced-motion: reduce) { a { color: red } }`,
      "packages/ui/src/motion.ts": `const c = window.matchMedia("(prefers-reduced-motion)");`,
      "packages/ui/src/b.tsx": `const c = "motion-reduce:hidden";`,
    }),
    [
      "packages/ui/src/theme.css: reduced-motion branch",
      "packages/ui/src/motion.ts: reduced-motion branch",
      "packages/ui/src/b.tsx: reduced-motion branch",
    ],
  );
});

test("finds an animation that repeats, token files included, past the running wheel's own", () => {
  assert.deepEqual(
    rulesOf({
      "packages/ui/src/a.css": `.x { animation: spin var(--dur-in) infinite; }`,
      "packages/ui/src/b.ts": `el.animate(frames, { iterations: Infinity });`,
      "packages/ui/src/theme.css": `.x { animation-iteration-count: infinite; }`
        .repeat(3)
        .replaceAll("}.", "}\n."),
      "apps/key/src/motion/parts.ts": `el.animate(run, { iterations: Number.POSITIVE_INFINITY });\nel.animate(more, { iterations: Number.POSITIVE_INFINITY });`,
      "packages/ui/src/motion.ts": `export const LOOP = { iterations: Number.POSITIVE_INFINITY };`,
      "packages/ui/src/c.tsx": `const cls = "animate-[spin_1s_linear_infinite]";`,
    }),
    [
      "packages/ui/src/a.css: animation that repeats",
      "packages/ui/src/b.ts: animation that repeats",
      "packages/ui/src/theme.css: animation that repeats",
      "apps/key/src/motion/parts.ts: animation that repeats",
      "packages/ui/src/motion.ts: animation that repeats",
      `packages/ui/src/c.tsx: ${DURATION}`,
      "packages/ui/src/c.tsx: animation that repeats",
    ],
  );
});

test("does not take the word infinite in prose for a repeating animation", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.tsx": [
        `const note = "An infinite scroll is not used here.";`,
        `const says = "Nothing is infinitely long";`,
        `const fits = "infinite wait ends in a message"; // animation is never infinite`,
      ].join("\n"),
    }),
    [],
  );
});

test("passes a file that takes its motion from the tokens", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/clean.tsx": [
        `import { DUR, EASE } from "@pawl/ui/motion";`,
        `export const frames = { duration: DUR.tooth, easing: EASE.click, iterations: 1 };`,
        `export const cls = "ease-click transition-transform duration-(--dur-out)";`,
      ].join("\n"),
    }),
    [],
  );
});

test("lets the token files hold curves, durations and timers", () => {
  assert.deepEqual(
    rulesOf({
      "packages/ui/src/motion.ts": `export const A = "cubic-bezier(.65,0,.35,1)"; export const D = { duration: 60 }; setTimeout(() => 0, 90);`,
      "packages/ui/src/theme.css": `:root { --dur-tick: 60ms; --e: cubic-bezier(0.1, 0.7, 0.2, 1); }`,
    }),
    [],
  );
});

const DISABLED = "native disabled attribute or variant (use aria-disabled)";

test("finds a native disabled attribute or a disabled: variant, token files included", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.tsx": `const a = <button type="button" disabled={busy}>Go</button>;`,
      "apps/key/src/b.tsx": [
        `const b = (`,
        `  <button`,
        `    type="button"`,
        `    disabled`,
        `  >`,
        `    Go`,
        `  </button>`,
        `);`,
      ].join("\n"),
      "apps/key/src/c.tsx": `const c = "text-ink-strong disabled:text-ink-muted";`,
      "apps/key/src/d.tsx": `const d = <button disabled>Go</button>;`,
      "packages/ui/src/theme.css": `.x { @apply disabled:opacity-50; }`,
    }),
    [
      `apps/key/src/a.tsx: ${DISABLED}`,
      `apps/key/src/b.tsx: ${DISABLED}`,
      `apps/key/src/c.tsx: ${DISABLED}`,
      `apps/key/src/d.tsx: ${DISABLED}`,
      `packages/ui/src/theme.css: ${DISABLED}`,
    ],
  );
});

test("finds a disabled written as shorthand, a quoted key, an assignment or an attribute call", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.tsx": `const a = <button {...{ disabled }}>Go</button>;`,
      "apps/key/src/b.tsx": `const props = { type: "button", disabled, onClick };`,
      "apps/key/src/c.ts": `const props = { "disabled": busy };`,
      "apps/key/src/d.ts": `const props = { 'disabled' : busy };`,
      "apps/key/src/e.ts": `button.disabled = true;`,
      "apps/key/src/f.ts": `button.disabled=busy;`,
      "apps/key/src/g.ts": `button.setAttribute("disabled", "");`,
      "apps/key/src/h.ts": `button.setAttribute('disabled', '');`,
      "apps/key/src/i.ts": `button.setAttribute( \`disabled\`, "");`,
      "apps/key/src/j.ts": `const { disabled } = props;`,
    }),
    [
      `apps/key/src/a.tsx: ${DISABLED}`,
      `apps/key/src/b.tsx: ${DISABLED}`,
      `apps/key/src/c.ts: ${DISABLED}`,
      `apps/key/src/d.ts: ${DISABLED}`,
      `apps/key/src/e.ts: ${DISABLED}`,
      `apps/key/src/f.ts: ${DISABLED}`,
      `apps/key/src/g.ts: ${DISABLED}`,
      `apps/key/src/h.ts: ${DISABLED}`,
      `apps/key/src/i.ts: ${DISABLED}`,
      `apps/key/src/j.ts: ${DISABLED}`,
    ],
  );
});

test("lets a disabled that is only read or compared through", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.ts": [
        `if (button.disabled) return;`,
        `const off = button.disabled === true;`,
        `const same = other.disabled !== button.disabled;`,
        `const on = !account.disabled;`,
        `const message = { disabledAt: null, account_disabled: true };`,
        `const { disabledAt } = account;`,
        `const items = ["disabled", "enabled"];`,
        `const labels = { Disabled: "Off" };`,
        `button.removeAttribute("disabled");`,
      ].join("\n"),
    }),
    [],
  );
});

test("lets an identifier used as an index through, though it ends in an underscore, a digit and an s", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.ts": [
        `const first = items[item_2s];`,
        `const second = rows[row_10s].label;`,
        `const third = lookup(table)[key_1.5s];`,
        `const fourth = [row_2s];`,
      ].join("\n"),
    }),
    [],
  );
});

test("still finds a duration inside an arbitrary value, a variant or a property", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.tsx": `const cls = "transition-[transform_200ms]";`,
      "apps/key/src/b.tsx": `const cls = "hover:animate-[fade_0.3s_linear]";`,
      "apps/key/src/c.tsx": `const cls = "[transition:opacity_150ms]";`,
      "apps/key/src/d.tsx": `const cls = "hover:[animation:slide_2s_ease]";`,
    }),
    [
      `apps/key/src/a.tsx: ${DURATION}`,
      `apps/key/src/b.tsx: ${DURATION}`,
      `apps/key/src/c.tsx: ${DURATION}`,
      `apps/key/src/d.tsx: ${DURATION}`,
    ],
  );
});

test("lets aria-disabled, the disabled word in prose and a [disabled] selector through", () => {
  assert.deepEqual(
    rulesOf({
      "apps/key/src/a.tsx": [
        `const a = <button aria-disabled={busy ? true : undefined}>Go</button>;`,
        `const b = "aria-disabled:text-ink-muted";`,
        `const c = "This account is disabled.";`,
        `const d = { account_disabled: "This account is disabled." };`,
        `const e = "button:not([disabled])";`,
        `type F = Omit<Props, "disabled">;`,
      ].join("\n"),
    }),
    [],
  );
});
