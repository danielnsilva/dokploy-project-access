import { setTimeout as sleep } from "node:timers/promises";
import { ConfigError, loadConfig, type Config } from "./config.ts";
import { createClient } from "./dokploy.ts";
import { consoleLogger as log, errorMessage } from "./log.ts";
import { syncOrganization } from "./sync.ts";

async function runCycle(config: Config): Promise<boolean> {
  let failures = 0;
  for (const [index, apiKey] of config.apiKeys.entries()) {
    const client = createClient(config.apiBase, apiKey);
    try {
      const orgName = await client.organizationName();
      if (!(await syncOrganization(client, orgName, config.dryRun, log))) failures++;
    } catch (error) {
      failures++;
      log.error(`key ${index + 1}: ${errorMessage(error)}`);
    }
  }
  return failures === 0;
}

let config: Config;
try {
  config = loadConfig(process.env, process.argv.slice(2));
} catch (error) {
  if (!(error instanceof ConfigError)) throw error;
  log.error(error.message);
  process.exit(2);
}

log.info(
  `dokploy-project-access starting: ${config.apiKeys.length} key(s), ${config.apiBase}` +
    `${config.dryRun ? ", DRY RUN (nothing will be written)" : ""}` +
    `${config.once ? ", single run" : `, every ${config.intervalSeconds}s`}`,
);

for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    log.info(`${signal} received, stopping`);
    process.exit(0);
  });
}

if (config.once) {
  process.exitCode = (await runCycle(config)) ? 0 : 1;
} else {
  while (true) {
    await runCycle(config);
    await sleep(config.intervalSeconds * 1000);
  }
}
