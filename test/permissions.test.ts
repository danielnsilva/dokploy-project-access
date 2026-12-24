import assert from "node:assert/strict";
import { test } from "node:test";
import { readMember, type Member } from "../src/dokploy.ts";
import { buildAssignPayload } from "../src/permissions.ts";
import { member } from "./fake-dokploy.ts";

test("a change that would remove access is refused", () => {
  const ana = readMember(member("u-ana", "ana@x.com", { accessedEnvironments: ["e1"], accessedServices: ["s1"] })) as Member;
  const change = { member: ana, addEnvironments: [], addServices: [], environments: [], services: ["s1"] };
  assert.throws(() => buildAssignPayload(change), /would remove access/);
});
