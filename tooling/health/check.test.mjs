import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";

test("passes when the one Worker is healthy and ready", async (context) => {
  const server = createServer((request, response) => {
    const path = request.url;

    if (path === "/pawl/health") {
      return json(response, { service: "pawl", status: "ok" });
    }
    if (path === "/pawl/ready") {
      return json(response, { service: "pawl", status: "ready" });
    }
    if (path === "/pawl/api/oauth/providers") {
      return json(response, { google: false, github: false });
    }
    response.writeHead(404);
    return response.end();
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());

  const address = server.address();
  assert(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const child = spawn(process.execPath, ["check.mjs"], {
    cwd: import.meta.dirname,
    env: {
      ...process.env,
      ROOT_DOMAIN: "example.com",
      HEALTH_ORIGIN: `${origin}/pawl`,
      HEALTH_ATTEMPTS: "1",
      HEALTH_DELAY_MS: "0",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  const [exitCode] = await once(child, "exit");
  assert.equal(exitCode, 0, `${stdout}\n${stderr}`);
  assert.match(stdout, /All services passed\./);
});

test("looks for the one Worker on the pawl host of the root domain when no origin is given", async () => {
  const env = {
    ...process.env,
    ROOT_DOMAIN: "example.invalid",
    HEALTH_ATTEMPTS: "1",
    HEALTH_DELAY_MS: "0",
  };
  delete env.HEALTH_ORIGIN;
  const child = spawn(process.execPath, ["check.mjs"], {
    cwd: import.meta.dirname,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stdout = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    stdout += chunk;
  });
  await once(child, "exit");
  assert.match(stdout, /https:\/\/pawl\.example\.invalid\/health/);
  assert.doesNotMatch(stdout, /https:\/\/paw\.example\.invalid/);
});

function json(response, value) {
  response.writeHead(200, { "content-type": "application/json" });
  response.end(JSON.stringify(value));
}

const CHALLENGE = { "cf-mitigated": "challenge" };

async function checkAgainst(context, answer, env = {}) {
  const server = createServer(answer);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  context.after(() => server.close());
  const child = spawn(process.execPath, ["check.mjs"], {
    cwd: import.meta.dirname,
    env: {
      ...process.env,
      GITHUB_ACTIONS: "",
      ROOT_DOMAIN: "example.com",
      HEALTH_ORIGIN: `http://127.0.0.1:${server.address().port}`,
      HEALTH_ATTEMPTS: "2",
      HEALTH_DELAY_MS: "0",
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => {
      output += chunk;
    });
  }
  const [exitCode] = await once(child, "exit");
  return { exitCode, output };
}

test("warns instead of failing when Cloudflare challenges every request, and says Pawl was not checked", async (context) => {
  const { exitCode, output } = await checkAgainst(
    context,
    (_request, response) => {
      response.writeHead(403, CHALLENGE);
      response.end("Just a moment...");
    },
    { GITHUB_ACTIONS: "true" },
  );
  assert.equal(exitCode, 0, output);
  assert.match(output, /attempt 1\/2/);
  assert.match(output, /^::warning title=Pawl was not checked::/m);
  assert.match(output, /ROOT_DOMAIN=example\.com pnpm health:check/);
  assert.doesNotMatch(output, /All services passed/);
});

test("fails on a 403 that is not a challenge", async (context) => {
  const { exitCode, output } = await checkAgainst(
    context,
    (_request, response) => {
      response.writeHead(403);
      response.end();
    },
  );
  assert.equal(exitCode, 1, output);
  assert.doesNotMatch(output, /::warning/);
});

test("fails when Pawl itself is wrong on one path, even if the others are challenged", async (context) => {
  const { exitCode, output } = await checkAgainst(
    context,
    (request, response) => {
      if (request.url === "/ready") {
        response.writeHead(503);
        return response.end("{}");
      }
      response.writeHead(403, CHALLENGE);
      return response.end();
    },
  );
  assert.equal(exitCode, 1, output);
  assert.match(output, /FAIL 503/);
});
