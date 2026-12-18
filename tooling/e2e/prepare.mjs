import { execSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const PROVIDER = "http://localhost:8787";
const RELYING_PARTY = "http://127.0.0.1:8790";
const SECRET = "fixture-secret-value";

function run(command, env = process.env) {
  execSync(command, { cwd: repoRoot, stdio: "inherit", env });
}

function pause(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function endOrphans() {
  for (let pass = 1; pass <= 6; pass += 1) {
    const ended =
      process.platform === "win32"
        ? spawnSync("taskkill", ["/F", "/T", "/IM", "workerd.exe"], {
            stdio: "ignore",
          })
        : spawnSync("pkill", ["-9", "-x", "workerd"], { stdio: "ignore" });
    if (ended.status !== 0) return;
    console.log(`Ended a workerd that was still running (pass ${pass}).`);
    pause(1000);
  }
  throw new Error(
    "workerd keeps coming back. Close every wrangler dev, then run this again.",
  );
}

function clearState(state) {
  try {
    rmSync(state, { recursive: true, force: true });
  } catch (cause) {
    throw new Error(
      `cannot remove ${state}. An orphaned workerd process is usually still ` +
        `holding it; kill every workerd, which can take several passes on ` +
        `Windows, then run this again. Underlying cause: ${String(cause)}`,
    );
  }
}

const CLIENTS = [
  {
    id: "fixture-app",
    name: "Fixture app",
    trust: "first_party",
    redirect: [`${RELYING_PARTY}/callback`],
    logout: [`${RELYING_PARTY}/`],
    backchannel: `${RELYING_PARTY}/backchannel`,
    public: true,
  },
  {
    id: "fixture-outside",
    name: "Outside app",
    trust: "outside",
    redirect: [`${RELYING_PARTY}/outside/callback`],
    public: true,
  },
  {
    id: "fixture-secret",
    name: "Behind its own login",
    trust: "outside",
    redirect: [`${RELYING_PARTY}/secret/callback`],
  },
  {
    id: "fixture-spa",
    name: "Browser app",
    trust: "first_party",
    redirect: [`${RELYING_PARTY}/spa/callback`],
    public: true,
  },
  {
    id: "fixture-owner-only",
    name: "Owner only app",
    trust: "outside",
    redirect: [`${RELYING_PARTY}/owner-only/callback`],
    public: true,
    allow: "owner",
  },
  {
    id: "fixture-listed",
    name: "Listed app",
    trust: "outside",
    redirect: [`${RELYING_PARTY}/listed/callback`],
    public: true,
    emails: ["@listed.test", "doorkeeper@example.com"],
  },
  {
    id: "fixture-passkey",
    name: "Passkey app",
    trust: "outside",
    redirect: [`${RELYING_PARTY}/passkey/callback`],
    public: true,
    passkey: true,
  },
];

endOrphans();
run("pnpm run build", { ...process.env, ROOT_DOMAIN: "" });
run("pnpm run pawl render --local");

const rendered = path.join(repoRoot, ".wrangler", "local", "pawl.json");
const config = JSON.parse(readFileSync(rendered, "utf8"));
config.main = path.join(here, "fixture", "provider.mjs");
config.vars = {
  ...config.vars,
  FIXTURE_ORIGIN: RELYING_PARTY,
  GOOGLE_CLIENT_ID: "fixture-google",
  GOOGLE_CLIENT_SECRET: "fixture-google-secret",
  GITHUB_CLIENT_ID: "fixture-github",
  GITHUB_CLIENT_SECRET: "fixture-github-secret",
};
if (config.vars.PUBLIC_ORIGIN !== PROVIDER) {
  throw new Error(
    `The rendered provider is at ${config.vars.PUBLIC_ORIGIN}, not ${PROVIDER}.`,
  );
}
const tight = (config.ratelimits ?? []).filter(
  (entry) => entry.simple.limit < 1000,
);
if (tight.length > 0) {
  throw new Error(
    `The local rate limits must not stop a suite: ${tight
      .map((entry) => `${entry.name} is ${entry.simple.limit} a minute`)
      .join(", ")}.`,
  );
}
writeFileSync(
  path.join(repoRoot, ".wrangler", "local", "e2e.json"),
  `${JSON.stringify(config, null, 2)}\n`,
);

clearState(path.join(repoRoot, "worker", ".wrangler", "state"));
clearState(path.join(here, ".wrangler"));
run(
  "pnpm exec wrangler d1 migrations apply DB --local --config worker/wrangler.jsonc",
);

function register(client) {
  const flags = [
    ["--id", client.id],
    ["--name", client.name],
    ["--trust", client.trust],
    ...client.redirect.flatMap((uri) => [["--redirect-uri", uri]]),
    ...(client.logout ?? []).flatMap((uri) => [["--post-logout", uri]]),
    ...(client.backchannel ? [["--backchannel", client.backchannel]] : []),
    ...(client.allow ? [["--allow", client.allow]] : []),
    ...(client.emails ?? []).map((entry) => ["--allow-email", entry]),
  ].flatMap(([flag, value]) => [flag, JSON.stringify(value)]);
  if (client.public) flags.push("--public");
  if (client.passkey) flags.push("--require-passkey");
  execSync(`pnpm run pawl client register --local ${flags.join(" ")}`, {
    cwd: repoRoot,
    stdio: ["ignore", "ignore", "inherit"],
  });
}

for (const client of CLIENTS) register(client);

const scratch = mkdtempSync(path.join(tmpdir(), "pawl-e2e-"));
const secret = path.join(scratch, "secret.sql");
writeFileSync(
  secret,
  `UPDATE oauth_clients SET secret_hash = '${createHash("sha256").update(SECRET).digest("base64url")}' WHERE id = 'fixture-secret';
`,
);
try {
  run(
    `pnpm exec wrangler d1 execute DB --local --config worker/wrangler.jsonc --file "${secret}"`,
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
