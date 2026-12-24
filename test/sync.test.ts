import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { createClient } from "../src/dokploy.ts";
import type { Logger } from "../src/log.ts";
import { syncOrganization } from "../src/sync.ts";
import { member, project, startFakeDokploy, type FakeDokploy, type FakeMember, type FakeOrg } from "./fake-dokploy.ts";

function memoryLogger() {
  const lines: string[] = [];
  const log: Logger = {
    info: (m) => lines.push(`INFO ${m}`),
    warn: (m) => lines.push(`WARN ${m}`),
    error: (m) => lines.push(`ERROR ${m}`),
  };
  return { log, lines };
}

function shop(): Record<string, unknown> {
  return project("p-shop", "Shop", [
    { environmentId: "e-prod", name: "production", services: [["applications", "s-api", "api"], ["postgres", "s-db", "db"]] },
    { environmentId: "e-dev", name: "dev", services: [["compose", "s-stack", "stack"]] },
  ]);
}

function blog(): Record<string, unknown> {
  return project("p-blog", "Blog", [{ environmentId: "e-blog", name: "production", services: [["applications", "s-blog", "web"]] }]);
}

let fake: FakeDokploy | undefined;
afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

async function setup(org: Partial<FakeOrg>) {
  const full: FakeOrg = { id: "org-1", name: "Org A", apiKey: "key-1", members: [], projects: [shop(), blog()], ...org };
  fake = await startFakeDokploy([full]);
  return { org: full, client: createClient(fake.apiBase, full.apiKey) };
}

describe("syncOrganization against a fake Dokploy", () => {
  test("a member with only the project gets every environment and service in it", async () => {
    const ana = member("u-ana", "ana@x.com", { accessedProjects: ["p-shop"] });
    const { client } = await setup({ members: [ana] });

    assert.equal(await syncOrganization(client, "Org A", false, memoryLogger().log), true);
    assert.deepEqual(ana.accessedProjects, ["p-shop"]);
    assert.deepEqual([...ana.accessedEnvironments].sort(), ["e-dev", "e-prod"]);
    assert.deepEqual([...ana.accessedServices].sort(), ["s-api", "s-db", "s-stack"]);
  });

  test("every other permission is sent back unchanged", async () => {
    const before = member("u-bob", "bob@x.com", {
      accessedProjects: ["p-shop"],
      accessedGitProviders: ["gp-1"],
      accessedServers: ["srv-1"],
      canCreateProjects: true,
      canDeleteProjects: true,
      canAccessToDocker: true,
      canAccessToAPI: true,
      canCreateServices: false,
    });
    const snapshot = structuredClone(before);
    const { client } = await setup({ members: [before] });

    await syncOrganization(client, "Org A", false, memoryLogger().log);

    for (const [key, value] of Object.entries(snapshot)) {
      if (key === "accessedEnvironments" || key === "accessedServices") continue;
      assert.deepEqual(before[key], value, `${key} changed`);
    }
  });

  test("nothing is ever removed, including access to other projects' services", async () => {
    const carla = member("u-carla", "carla@x.com", {
      accessedProjects: ["p-shop", "p-blog"],
      accessedEnvironments: ["e-blog", "e-gone"],
      accessedServices: ["s-blog", "s-gone"],
    });
    const { client } = await setup({ members: [carla] });

    await syncOrganization(client, "Org A", false, memoryLogger().log);

    for (const id of ["e-blog", "e-gone", "e-prod", "e-dev"]) assert.ok(carla.accessedEnvironments.includes(id), id);
    for (const id of ["s-blog", "s-gone", "s-api", "s-db", "s-stack"]) assert.ok(carla.accessedServices.includes(id), id);
  });

  test("a service created later reaches everyone who has the project on the next pass", async () => {
    const ana = member("u-ana", "ana@x.com", { accessedProjects: ["p-shop"] });
    const bob = member("u-bob", "bob@x.com", { accessedProjects: ["p-shop"] });
    const { org, client } = await setup({ members: [ana, bob] });
    await syncOrganization(client, "Org A", false, memoryLogger().log);

    const prod = (org.projects[0]!.environments as Record<string, unknown[]>[])[0]!;
    prod.redis!.push({ redisId: "s-cache", name: "cache", appName: "cache-x", assignedTo: "u-ana" });
    ana.accessedServices.push("s-cache");
    const writes = fake!.writes.length;

    assert.equal(await syncOrganization(client, "Org A", false, memoryLogger().log), true);
    assert.equal(fake!.writes.length, writes + 1);
    assert.ok(bob.accessedServices.includes("s-cache"));
  });

  test("members without the project, owners and admins are left alone", async () => {
    const outsider = member("u-out", "out@x.com", { accessedProjects: ["p-blog"], accessedEnvironments: ["e-blog"], accessedServices: ["s-blog"] });
    const owner = member("u-own", "own@x.com", { role: "owner", accessedProjects: ["p-shop"] });
    const admin = member("u-adm", "adm@x.com", { role: "admin", accessedProjects: ["p-shop"] });
    const { client } = await setup({ members: [outsider, owner, admin] });

    await syncOrganization(client, "Org A", false, memoryLogger().log);

    assert.equal(fake!.writes.length, 0);
  });

  test("a second pass with nothing new writes nothing", async () => {
    const ana = member("u-ana", "ana@x.com", { accessedProjects: ["p-shop"] });
    const { client } = await setup({ members: [ana] });
    await syncOrganization(client, "Org A", false, memoryLogger().log);
    const writes = fake!.writes.length;
    const { log, lines } = memoryLogger();

    await syncOrganization(client, "Org A", false, log);

    assert.equal(fake!.writes.length, writes);
    assert.ok(lines.some((l) => l.includes("[Org A] up to date")));
  });

  test("dry run reports what it would do and writes nothing", async () => {
    const ana = member("u-ana", "ana@x.com", { accessedProjects: ["p-shop"] });
    const { client } = await setup({ members: [ana] });
    const { log, lines } = memoryLogger();

    await syncOrganization(client, "Org A", true, log);

    assert.equal(fake!.writes.length, 0);
    assert.deepEqual(ana.accessedServices, []);
    assert.ok(lines.some((l) => l.includes("[dry run] would add to ana@x.com") && l.includes("Shop/production/api")));
  });

  test("a member with a missing permission field is skipped, not written with a guess", async () => {
    const ana = member("u-ana", "ana@x.com", { accessedProjects: ["p-shop"] });
    delete (ana as Record<string, unknown>).canAccessToDocker;
    const bob = member("u-bob", "bob@x.com", { accessedProjects: ["p-shop"] });
    const { client } = await setup({ members: [ana, bob] });
    const { log, lines } = memoryLogger();

    assert.equal(await syncOrganization(client, "Org A", false, log), false);
    assert.deepEqual(ana.accessedServices, []);
    assert.equal(bob.accessedServices.length, 3);
    assert.ok(lines.some((l) => l.startsWith("ERROR") && l.includes("ana@x.com") && l.includes("canAccessToDocker")));
  });

  test("an unreadable member is skipped with a warning and the others go on", async () => {
    const ana = member("u-ana", "ana@x.com", { accessedProjects: ["p-shop"] });
    const broken = { ...member("u-bad", "bad@x.com"), accessedServices: null } as unknown as FakeMember;
    const { client } = await setup({ members: [broken, ana] });
    const { log, lines } = memoryLogger();

    assert.equal(await syncOrganization(client, "Org A", false, log), true);
    assert.equal(ana.accessedServices.length, 3);
    assert.ok(lines.some((l) => l.startsWith("WARN") && l.includes("u-bad: accessedServices missing or not a list")));
  });

  test("a project id that no longer exists in a member's list is ignored", async () => {
    const ana = member("u-ana", "ana@x.com", { accessedProjects: ["p-deleted"] });
    const { client } = await setup({ members: [ana] });

    await syncOrganization(client, "Org A", false, memoryLogger().log);

    assert.equal(fake!.writes.length, 0);
  });
});
