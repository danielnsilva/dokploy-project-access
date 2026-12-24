import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { test } from "node:test";
import { member, project, startFakeDokploy } from "./fake-dokploy.ts";

const run = promisify(execFile);
const MAIN = fileURLToPath(new URL("../src/main.ts", import.meta.url));

async function runOnce(env: Record<string, string>) {
  try {
    const { stdout, stderr } = await run(process.execPath, [MAIN, "--once"], { env: { ...env, PATH: process.env.PATH ?? "" } });
    return { code: 0, output: stdout + stderr };
  } catch (error) {
    const e = error as { code: number; stdout: string; stderr: string };
    return { code: e.code, output: e.stdout + e.stderr };
  }
}

test("end to end: several organizations and a bad key; keys never printed", async () => {
  const shop = project("p1", "Shop", [{ environmentId: "e1", name: "production", services: [["applications", "s1", "api"]] }]);
  const ana = member("u1", "ana@x.com", { accessedProjects: ["p1"] });
  const bob = member("u2", "bob@x.com", { accessedProjects: ["p2"] });
  const blog = project("p2", "Blog", [{ environmentId: "e2", name: "production", services: [["redis", "s2", "cache"]] }]);
  const fake = await startFakeDokploy([
    { id: "o1", name: "Org A", apiKey: "KEY-ORG-A-0001", members: [ana], projects: [shop] },
    { id: "o2", name: "Org B", apiKey: "KEY-ORG-B-0002", members: [bob], projects: [blog] },
  ]);
  try {
    const keys = "KEY-ORG-A-0001\nKEY-ORG-B-0002\nKEY-ORG-A-0001-COPY\n";
    const { code, output } = await runOnce({ DOKPLOY_URL: fake.apiBase, DOKPLOY_API_KEYS: keys });

    assert.equal(code, 1, "a key that cannot be identified makes a single run fail");
    assert.match(output, /\[Org A\] added to ana@x.com/);
    assert.match(output, /\[Org B\] added to bob@x.com/);
    assert.match(output, /key 3: organization.active: HTTP 401/);
    assert.ok(ana.accessedServices.includes("s1"));
    assert.ok(bob.accessedServices.includes("s2"), "the bad key does not stop the other organizations");
    for (const secret of ["KEY-ORG-A-0001", "KEY-ORG-B-0002"]) assert.ok(!output.includes(secret), `${secret} printed`);
  } finally {
    await fake.close();
  }
});

test("end to end: dry run writes nothing and exits 0", async () => {
  const shop = project("p1", "Shop", [{ environmentId: "e1", name: "production", services: [["applications", "s1", "api"]] }]);
  const ana = member("u1", "ana@x.com", { accessedProjects: ["p1"] });
  const fake = await startFakeDokploy([{ id: "o1", name: "Org A", apiKey: "k1", members: [ana], projects: [shop] }]);
  try {
    const { code, output } = await runOnce({ DOKPLOY_URL: fake.apiBase, DOKPLOY_API_KEYS: "k1\nk1", DRY_RUN: "true" });

    assert.equal(code, 0);
    assert.match(output, /DRY RUN/);
    assert.match(output, /\[dry run\] would add to ana@x.com/);
    assert.equal(fake.writes.length, 0);
    assert.deepEqual(ana.accessedServices, []);
  } finally {
    await fake.close();
  }
});

test("missing configuration exits 2 with a clear message", async () => {
  const { code, output } = await runOnce({});
  assert.equal(code, 2);
  assert.match(output, /DOKPLOY_URL is not set/);
});
