import { execSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, "..", "..");
const RELYING_PARTY = "http://localhost:8790";

const env = {
  ...process.env,
  VITE_ROOT_ORIGIN: "http://localhost:8787",
  VITE_PASS_ORIGIN: "http://localhost:8787",
};

function run(command) {
  execSync(command, { cwd: repoRoot, env, stdio: "inherit" });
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

function register(id, name, flags) {
  run(
    `pnpm run pawl client register --local --public --id ${id} --name "${name}" ${flags}`,
  );
}

run("pnpm run build");
run("pnpm run pawl render --local");
clearState(path.join(repoRoot, "worker", ".wrangler", "state"));
run(
  "pnpm exec wrangler d1 migrations apply DB --local --config worker/wrangler.jsonc",
);

register(
  "fixture-app",
  "Fixture app",
  `--trust first_party --redirect-uri ${RELYING_PARTY}/callback --post-logout ${RELYING_PARTY}/ --backchannel ${RELYING_PARTY}/backchannel`,
);
register(
  "fixture-outside",
  "Outside app",
  `--trust outside --redirect-uri ${RELYING_PARTY}/outside/callback`,
);

const secretHash = createHash("sha256")
  .update("fixture-secret-value")
  .digest("base64url");
const scratch = mkdtempSync(path.join(tmpdir(), "pawl-e2e-"));
const statement = path.join(scratch, "secret-client.sql");
writeFileSync(
  statement,
  `INSERT INTO oauth_clients (id, name, redirect_uris, post_logout_redirect_uris, backchannel_logout_uri, allowed_scopes, confidential, trust, secret_hash, sector, approved_at) VALUES ('fixture-secret', 'Behind its own login', '["${RELYING_PARTY}/secret/callback"]', '[]', NULL, '["openid","email","profile"]', 1, 'outside', '${secretHash}', 'localhost', datetime('now'));`,
);
try {
  run(
    `pnpm exec wrangler d1 execute DB --local --config worker/wrangler.jsonc --file "${statement}"`,
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
