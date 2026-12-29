export type Config = {
  apiBase: string;
  apiKeys: string[];
  intervalSeconds: number;
  dryRun: boolean;
  once: boolean;
};

export class ConfigError extends Error {}

const DEFAULT_INTERVAL_SECONDS = 300;
const MIN_INTERVAL_SECONDS = 30;

export function parseApiKeys(raw: string): string[] {
  const keys = raw
    .split(/[\r\n,]/)
    .map((line) => line.trim())
    .filter((line) => line !== "");
  return [...new Set(keys)];
}

export function normalizeApiBase(url: string): string {
  let base = url.trim().replace(/\/+$/, "");
  if (!/^https?:\/\//.test(base)) {
    throw new ConfigError(`DOKPLOY_URL must start with http:// or https:// (got "${url}")`);
  }
  if (!base.endsWith("/api")) base += "/api";
  return base;
}

export function loadConfig(env: NodeJS.ProcessEnv, argv: string[]): Config {
  const url = env.DOKPLOY_URL;
  if (!url) throw new ConfigError("DOKPLOY_URL is not set");

  const apiKeys = parseApiKeys(env.DOKPLOY_API_KEYS ?? "");
  if (apiKeys.length === 0) throw new ConfigError("DOKPLOY_API_KEYS is not set or has no keys");

  let intervalSeconds = DEFAULT_INTERVAL_SECONDS;
  const rawInterval = env.SYNC_INTERVAL_SECONDS;
  if (rawInterval !== undefined && rawInterval.trim() !== "") {
    intervalSeconds = Number(rawInterval);
    if (!Number.isInteger(intervalSeconds) || intervalSeconds < MIN_INTERVAL_SECONDS) {
      throw new ConfigError(
        `SYNC_INTERVAL_SECONDS must be a whole number of at least ${MIN_INTERVAL_SECONDS} (got "${rawInterval}")`,
      );
    }
  }

  const dryRun = (env.DRY_RUN ?? "").trim().toLowerCase();
  if (!["", "true", "false"].includes(dryRun)) {
    throw new ConfigError(`DRY_RUN must be true or false (got "${env.DRY_RUN}")`);
  }

  return {
    apiBase: normalizeApiBase(url),
    apiKeys,
    intervalSeconds,
    dryRun: dryRun === "true",
    once: argv.includes("--once"),
  };
}
