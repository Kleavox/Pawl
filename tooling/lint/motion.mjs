import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { callArguments } from "./call-arguments.mjs";

const ROOTS = ["apps", "packages"];
const EXTENSIONS = [".ts", ".tsx", ".css"];
const SKIP_DIRECTORIES = ["node_modules", "dist", ".wrangler"];
const TOKEN_FILES = ["packages/ui/src/motion.ts", "packages/ui/src/theme.css"];
const RUNNING = {
  "apps/key/src/motion/parts.ts": 1,
  "packages/ui/src/theme.css": 2,
};
const GENERATED = ["packages/ui/src/page-css.ts"];

const TIMED_CALLS = /\b(?:setTimeout|setInterval|animate)\s*\(/gu;
const NUMBER = /^[+-]?(?:\d[\d_]*\.?\d*|\.\d+)$/u;
const ARITHMETIC = /^[\d_.\s()+\-*/]+$/u;

function byLine(pattern) {
  return (text) =>
    text
      .split(/\r?\n/u)
      .flatMap((line, index) => (pattern.test(line) ? [index + 1] : []));
}

function isLiteralDuration(argument) {
  if (NUMBER.test(argument)) return Number(argument.replaceAll("_", "")) !== 0;
  return ARITHMETIC.test(argument) && /\d/u.test(argument);
}

function literalDurations(text) {
  const lines = [];
  for (const call of text.matchAll(TIMED_CALLS)) {
    const [, duration = ""] = callArguments(text, call.index + call[0].length);
    if (isLiteralDuration(duration)) {
      lines.push(text.slice(0, call.index).split("\n").length);
    }
  }
  return lines;
}

const RULES = [
  {
    name: "cubic-bezier outside motion.ts and theme.css",
    lines: byLine(/cubic-bezier\(/u),
    inTokens: false,
  },
  {
    name: "duration literal outside motion.ts and theme.css",
    lines: byLine(
      /(?<![\w.-])(?:\d+\.?\d*|\.\d+)m?s(?![A-Za-z0-9])|(?<=(?:-\[|\[[\w-]+:)[^\]\s"'`]*_)(?:\d+\.?\d*|\.\d+)m?s(?![A-Za-z0-9])|(?<![\w-])(?:duration|delay)\s*:\s*\.?\d|(?<![\w-])(?:duration|delay)-\.?\d/u,
    ),
    inTokens: false,
  },
  {
    name: "timer or animation with a literal duration outside motion.ts",
    lines: literalDurations,
    inTokens: false,
  },
  {
    name: "reduced-motion branch",
    lines: byLine(/prefers-reduced-motion|motion-reduce:/u),
    inTokens: true,
  },
  {
    name: "native disabled attribute or variant (use aria-disabled)",
    lines: byLine(
      /(?<![\w"'.:-])disabled=|(?<![\w-])disabled:|^\s*disabled\s*[,/>]*\s*$|<[A-Za-z][^>]*\sdisabled[\s/>]|[{,]\s*disabled\s*[,}]|["']disabled["']\s*\??:|\.disabled\s*=(?!=)|(?:setAttribute|toggleAttribute)\(\s*["'`]disabled["'`]/u,
    ),
    inTokens: true,
  },
  {
    name: "animation that repeats",
    but: RUNNING,
    lines: byLine(
      /iterations\s*:\s*(?:Infinity|Number\.POSITIVE_INFINITY)|iteration-count\s*:\s*infinite|(?:animation[\w-]*\s*:|animate-)[^;]*(?<![A-Za-z])infinite(?![A-Za-z])/u,
    ),
    inTokens: true,
  },
];

export function findMotionOffences(root, files) {
  return files.flatMap((file) => {
    const isToken = TOKEN_FILES.includes(file);
    const text = readFileSync(join(root, file), "utf8");
    return RULES.filter((rule) => !isToken || rule.inTokens)
      .flatMap((rule) =>
        rule
          .lines(text)
          .slice(rule.but?.[file] ?? 0)
          .map((line) => ({ file, line, rule: rule.name })),
      )
      .sort((a, b) => a.line - b.line);
  });
}

function sourceFiles(root) {
  const found = [];
  const walk = (directory) => {
    for (const entry of readdirSync(join(root, directory), {
      withFileTypes: true,
    })) {
      const path = `${directory}/${entry.name}`;
      if (entry.isDirectory()) {
        if (!SKIP_DIRECTORIES.includes(entry.name)) walk(path);
        continue;
      }
      if (!EXTENSIONS.some((extension) => entry.name.endsWith(extension)))
        continue;
      if (/\.(?:test|spec)\./u.test(entry.name) || GENERATED.includes(path))
        continue;
      found.push(path);
    }
  };
  for (const directory of ROOTS) walk(directory);
  return found;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const offences = findMotionOffences(root, sourceFiles(root));
  if (offences.length === 0) {
    console.log("motion: clean");
  } else {
    for (const { file, line, rule } of offences) {
      console.error(`${file}:${line}  ${rule}`);
    }
    console.error(`motion: ${offences.length} offence(s)`);
    process.exitCode = 1;
  }
}
