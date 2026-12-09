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
