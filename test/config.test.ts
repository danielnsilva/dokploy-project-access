import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { ConfigError, loadConfig, normalizeApiBase, parseApiKeys } from "../src/config.ts";

describe("parseApiKeys", () => {
  test("one per line, blanks ignored, duplicates dropped", () => {
    const raw = `
      key-a
      key-b

      key-a
    `;
    assert.deepEqual(parseApiKeys(raw), ["key-a", "key-b"]);
  });

  test("commas also separate", () => {
    assert.deepEqual(parseApiKeys("key-a, key-b,key-c"), ["key-a", "key-b", "key-c"]);
  });

  test("any line ending separates, so no key keeps a \\r that fetch would print in its error", () => {
    assert.deepEqual(parseApiKeys("key-a\rkey-b\r\nkey-c"), ["key-a", "key-b", "key-c"]);
  });
});

describe("normalizeApiBase", () => {
  test("adds /api and strips trailing slashes", () => {
    assert.equal(normalizeApiBase("https://dokploy.example.com"), "https://dokploy.example.com/api");
    assert.equal(normalizeApiBase("https://dokploy.example.com/"), "https://dokploy.example.com/api");
    assert.equal(normalizeApiBase("https://dokploy.example.com/api/"), "https://dokploy.example.com/api");
    assert.equal(normalizeApiBase("http://dokploy:3000/api"), "http://dokploy:3000/api");
  });

  test("rejects a URL without scheme", () => {
    assert.throws(() => normalizeApiBase("dokploy.example.com"), ConfigError);
  });
});

describe("loadConfig", () => {
  const base = { DOKPLOY_URL: "https://d.example.com", DOKPLOY_API_KEYS: "k1\nk2" };

  test("defaults", () => {
    assert.deepEqual(loadConfig(base, []), {
      apiBase: "https://d.example.com/api",
      apiKeys: ["k1", "k2"],
      intervalSeconds: 300,
      dryRun: false,
      once: false,
    });
  });

  test("dry run, interval and single run", () => {
    const config = loadConfig({ ...base, DRY_RUN: "true", SYNC_INTERVAL_SECONDS: "60" }, ["--once"]);
    assert.equal(config.dryRun, true);
    assert.equal(config.intervalSeconds, 60);
    assert.equal(config.once, true);
  });

  test("errors", () => {
    assert.throws(() => loadConfig({ DOKPLOY_API_KEYS: "k" }, []), /DOKPLOY_URL/);
    assert.throws(() => loadConfig({ DOKPLOY_URL: "https://d", DOKPLOY_API_KEYS: " ,\n , " }, []), /DOKPLOY_API_KEYS/);
    assert.throws(() => loadConfig({ ...base, SYNC_INTERVAL_SECONDS: "5" }, []), /at least 30/);
    assert.throws(() => loadConfig({ ...base, SYNC_INTERVAL_SECONDS: "abc" }, []), /SYNC_INTERVAL_SECONDS/);
    assert.throws(() => loadConfig({ ...base, DRY_RUN: "maybe" }, []), /DRY_RUN/);
    assert.throws(() => loadConfig({ ...base, DRY_RUN: "1" }, []), /DRY_RUN/);
  });
});
