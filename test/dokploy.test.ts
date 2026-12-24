import assert from "node:assert/strict";
import { afterEach, describe, test } from "node:test";
import { createClient, readMember } from "../src/dokploy.ts";
import { startFakeDokploy, type FakeDokploy } from "./fake-dokploy.ts";

let fake: FakeDokploy | undefined;
afterEach(async () => {
  await fake?.close();
  fake = undefined;
});

async function clientFor(projects: unknown[]) {
  fake = await startFakeDokploy([{ id: "o1", name: "Org A", apiKey: "k", members: [], projects: projects as Record<string, unknown>[] }]);
  return createClient(fake.apiBase, "k");
}

describe("readMember", () => {
  test("each kind of unreadable member gives the reason", () => {
    const lists = { accessedProjects: [], accessedEnvironments: [], accessedServices: [] };
    assert.equal(readMember("x"), "unknown member: not an object");
    assert.equal(readMember({ role: "member", ...lists }), "unknown member: userId missing");
    assert.equal(readMember({ userId: "u3", ...lists }), "u3: role missing");
    assert.equal(readMember({ userId: "u4", role: "member", ...lists, accessedServices: ["s1", 2] }), "u4: accessedServices missing or not a list");
  });

  test("without a user email, the user id is shown", () => {
    const member = readMember({ userId: "u5", role: "member", accessedProjects: [], accessedEnvironments: [], accessedServices: [], user: null });
    assert.equal(typeof member === "string" ? member : member.email, "u5");
  });
});

describe("createClient", () => {
  test("errors carry the status and body but never the key", async () => {
    fake = await startFakeDokploy([]);
    const client = createClient(fake.apiBase, "secret-key-123");

    await assert.rejects(client.members(), (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.match(error.message, /user.all: HTTP 401/);
      assert.ok(!error.message.includes("secret-key-123"));
      return true;
    });
  });

  test("an unexpected project shape is an error, not a guess", async () => {
    const client = await clientFor([{ projectId: "p1", name: "Shop", environments: [{ name: "x" }] }]);
    await assert.rejects(client.projectTree(), /unexpected environment shape/);
  });

  test("a service without its id field is an error", async () => {
    const client = await clientFor([{ projectId: "p1", name: "Shop", environments: [{ environmentId: "e1", name: "prod", redis: [{ name: "cache" }] }] }]);
    await assert.rejects(client.projectTree(), /redis item without redisId/);
  });

  test("known service lists are read and unknown ones reported", async () => {
    const client = await clientFor([
      {
        projectId: "p1",
        name: "Shop",
        environments: [
          {
            environmentId: "e1",
            name: "production",
            applications: [{ applicationId: "a1", name: "api" }],
            libsql: [{ libsqlId: "l1", name: "edge-db" }],
            widgets: [{ widgetId: "w1" }],
          },
        ],
      },
    ]);

    const result = await client.projectTree();
    assert.deepEqual(result.projects[0]!.environments[0]!.services, [
      { id: "a1", name: "api" },
      { id: "l1", name: "edge-db" },
    ]);
    assert.deepEqual(result.unknownServiceKeys, ["widgets"]);
  });
});
