const rootDomain = requiredEnvironment("ROOT_DOMAIN");
const origin = process.env.HEALTH_ORIGIN ?? `https://pawl.${rootDomain}`;

const checks = [
  {
    name: "Health",
    url: `${origin}/health`,
    accept: jsonStatus("pawl", ["ok"]),
  },
  {
    name: "Readiness",
    url: `${origin}/ready`,
    accept: jsonStatus("pawl", ["ready"]),
  },
  {
    name: "OAuth providers",
    url: `${origin}/api/oauth/providers`,
    accept: async (response) => {
      const value = await response.json();
      return (
        typeof value.google === "boolean" && typeof value.github === "boolean"
      );
    },
  },
];

const attempts = Math.max(
  1,
  Number.parseInt(process.env.HEALTH_ATTEMPTS ?? "1", 10),
);
const delayMs = Math.max(
  0,
  Number.parseInt(process.env.HEALTH_DELAY_MS ?? "15000", 10),
);

const CHALLENGED = "CHALLENGED";

let results = [];

for (let attempt = 1; attempt <= attempts; attempt += 1) {
  results = await Promise.all(checks.map(runCheck));
  console.table(results);
  if (results.every((result) => result.status === "PASS")) break;
  if (attempt < attempts) {
    console.log(
      `Service check attempt ${attempt}/${attempts} failed. Retrying in ${delayMs} ms.`,
    );
    await new Promise((resolve) => setTimeout(resolve, delayMs));
  }
}

const challenged = results.filter((result) => result.status === CHALLENGED);
const failures = results.filter(
  (result) => result.status !== "PASS" && result.status !== CHALLENGED,
);
if (failures.length > 0) {
  process.exitCode = 1;
  console.error(`${failures.length} service check(s) failed.`);
} else if (challenged.length > 0) {
  const title = "Pawl was not checked";
  const advice = `Cloudflare challenged this machine on ${challenged.length} of ${results.length} checks, so nothing here says whether Pawl works. Run the check from your own computer: ROOT_DOMAIN=${rootDomain} pnpm health:check`;
  console.log(
    process.env.GITHUB_ACTIONS === "true"
      ? `::warning title=${title}::${advice}`
      : `${title}. ${advice}`,
  );
} else {
  console.log("All services passed.");
}

async function runCheck(check) {
  const startedAt = performance.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(check.url, {
      headers: { "user-agent": "service-health-check/1.0" },
      redirect: "manual",
      signal: controller.signal,
    });
    const mitigated = response.headers.get("cf-mitigated") === "challenge";
    const accepted = response.ok && (await check.accept(response.clone()));
    return {
      service: check.name,
      status: accepted
        ? "PASS"
        : mitigated
          ? CHALLENGED
          : `FAIL ${response.status}`,
      latency: `${Math.round(performance.now() - startedAt)} ms`,
      url: check.url,
    };
  } catch (error) {
    return {
      service: check.name,
      status: "FAIL",
      latency: `${Math.round(performance.now() - startedAt)} ms`,
      url: check.url,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timeout);
  }
}

function jsonStatus(service, statuses) {
  return async (response) => {
    const value = await response.json();
    return value.service === service && statuses.includes(value.status);
  };
}

function requiredEnvironment(name) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }
  return value;
}
