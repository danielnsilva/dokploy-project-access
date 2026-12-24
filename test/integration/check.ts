import { spawnSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { createClient, readMember, type Member } from "../../src/dokploy.ts";
import { COPIED_FLAG_FIELDS, COPIED_LIST_FIELDS } from "../../src/permissions.ts";

const BASE = process.env.DOKPLOY_TEST_URL ?? "http://127.0.0.1:3000";
const MAIN = fileURLToPath(new URL("../../src/main.ts", import.meta.url));
const PASSWORD = "integration-Test-12345";
const COPIED_FIELDS = [...COPIED_LIST_FIELDS, ...COPIED_FLAG_FIELDS];

type CallOptions = { body?: unknown; cookie?: string; key?: string; headers?: Record<string, string> };

let failures = 0;

function check(passed: boolean, label: string) {
  console.log(`${passed ? "PASS" : "FAIL"} ${label}`);
  if (!passed) failures++;
}

async function waitForDokploy() {
  for (let attempt = 0; attempt < 120; attempt++) {
    const status = await fetch(BASE, { redirect: "manual" }).then((r) => r.status, () => 0);
    if (status > 0 && status < 500) return;
    await sleep(5000);
  }
  throw new Error(`Dokploy did not answer at ${BASE}`);
}

async function call(path: string, options: CallOptions = {}) {
  const headers: Record<string, string> = { origin: BASE, ...options.headers };
  if (options.body !== undefined) headers["content-type"] = "application/json";
  if (options.cookie) headers.cookie = options.cookie;
  if (options.key) headers["x-api-key"] = options.key;
  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${BASE}${path}`, {
      method: options.body === undefined ? "GET" : "POST",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const text = await response.text();
    if (response.status === 429 && attempt < 20) {
      await sleep(5000);
      continue;
    }
    if (!response.ok) throw new Error(`${path} -> ${response.status}: ${text.slice(0, 400)}`);
    const cookie = response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
    let data = text.trim() ? JSON.parse(text) : null;
    if (data && typeof data === "object" && "json" in data) data = data.json;
    return { data, cookie };
  }
}

async function signUp(email: string, token?: string) {
  await call("/api/auth/sign-up/email", {
    body: { email, password: PASSWORD, name: email.split("@")[0], lastName: "Test" },
    headers: token ? { "x-dokploy-token": token } : {},
  });
}

async function signIn(email: string) {
  return (await call("/api/auth/sign-in/email", { body: { email, password: PASSWORD } })).cookie;
}

async function invite(ownerCookie: string, organizationId: string, email: string, role: string) {
  try {
    return (await call("/api/organization.inviteMember", { cookie: ownerCookie, body: { email, role } })).data;
  } catch (error) {
    if (!String(error).includes("-> 404")) throw error;
    const body = { email, role, organizationId };
    return (await call("/api/auth/organization/invite-member", { cookie: ownerCookie, body })).data;
  }
}

async function bootstrap() {
  await signUp("owner@example.com");
  const ownerCookie = await signIn("owner@example.com");
  const org = (await call("/api/organization.active", { cookie: ownerCookie })).data;
  const created = await call("/api/user.createApiKey", {
    cookie: ownerCookie,
    body: { name: "integration", metadata: { organizationId: org.id }, rateLimitEnabled: false },
  });
  for (const [email, role] of [
    ["ana@example.com", "member"],
    ["bruno@example.com", "member"],
    ["carla@example.com", "admin"],
  ] as const) {
    const invitation = await invite(ownerCookie, org.id, email, role);
    await signUp(email, invitation.id);
    const cookie = await signIn(email);
    await call("/api/auth/organization/accept-invitation", { cookie, body: { invitationId: invitation.id } });
  }
  return created.data.key as string;
}

async function state(key: string) {
  const client = createClient(`${BASE}/api`, key);
  const [items, tree] = await Promise.all([client.members(), client.projectTree()]);
  const read = items.map(readMember);
  const members = read.filter((m): m is Member => typeof m !== "string");
  const invalid = read.filter((m): m is string => typeof m === "string");
  const byEmail = (email: string) => members.find((m) => m.email === email)!;
  const project = (name: string) => tree.projects.find((p) => p.name === name)!;
  const environment = (projectName: string, name: string) => project(projectName).environments.find((e) => e.name === name)!;
  return { members, invalid, tree, byEmail, project, environment };
}

async function seed(key: string) {
  const shop = (await call("/api/project.create", { key, body: { name: "Shop" } })).data;
  await call("/api/project.create", { key, body: { name: "Blog" } });
  await call("/api/environment.create", { key, body: { name: "staging", projectId: shop.project?.projectId ?? shop.projectId } });
  const { environment } = await state(key);
  const create = (kind: string, body: Record<string, unknown>) => call(`/api/${kind}.create`, { key, body });
  await create("application", { name: "web", appName: "web-it", environmentId: environment("Shop", "production").environmentId });
  await create("compose", { name: "stack", appName: "stack-it", environmentId: environment("Shop", "production").environmentId });
  await create("redis", {
    name: "cache",
    appName: "cache-it",
    databasePassword: "integration-redis",
    dockerImage: "redis:7",
    environmentId: environment("Shop", "staging").environmentId,
  });
  await create("application", { name: "site", appName: "site-it", environmentId: environment("Blog", "production").environmentId });
}

function payload(member: Member, overrides: Record<string, unknown>) {
  const body: Record<string, unknown> = {
    id: member.userId,
    accessedEnvironments: member.accessedEnvironments,
    accessedServices: member.accessedServices,
  };
  for (const field of COPIED_FIELDS) body[field] = member.raw[field];
  return { ...body, ...overrides };
}

function snapshot(member: Member) {
  const fields: Record<string, unknown> = {
    accessedEnvironments: [...member.accessedEnvironments].sort(),
    accessedServices: [...member.accessedServices].sort(),
  };
  for (const field of COPIED_FIELDS) {
    const value = member.raw[field];
    fields[field] = Array.isArray(value) ? [...value].sort() : value;
  }
  return JSON.stringify(fields);
}

function sorted(ids: string[]) {
  return JSON.stringify([...ids].sort());
}

function runSync(key: string) {
  const result = spawnSync(process.execPath, [MAIN, "--once"], {
    env: { PATH: process.env.PATH, DOKPLOY_URL: BASE, DOKPLOY_API_KEYS: key, DRY_RUN: "false" },
    encoding: "utf8",
  });
  const output = (result.stdout + result.stderr).trim();
  console.log(output.replace(/^/gm, "    | "));
  check(!output.includes(key), "the sync never prints the key");
  return { status: result.status, output };
}

await waitForDokploy();
const key = await bootstrap();
await seed(key);
console.log(`Dokploy ${(await call("/api/settings.getDokployVersion", { key })).data}`);

let s = await state(key);
check(s.invalid.length === 0, `every member is readable ${s.invalid.join("; ")}`);
check(s.tree.unknownServiceKeys.length === 0, `no unknown service lists ${s.tree.unknownServiceKeys.join(", ")}`);
const shop = s.project("Shop");
const shopProduction = s.environment("Shop", "production");
const blogProduction = s.environment("Blog", "production");
const web = shopProduction.services.find((x) => x.name === "web")!;
const site = blogProduction.services.find((x) => x.name === "site")!;

const flags = Object.fromEntries(COPIED_FLAG_FIELDS.map((f) => [f, f === "canCreateProjects" || f === "canAccessToDocker"]));
await call("/api/user.assignPermissions", {
  key,
  body: payload(s.byEmail("ana@example.com"), {
    ...flags,
    accessedProjects: [shop.projectId],
    accessedEnvironments: [shopProduction.environmentId],
    accessedServices: [web.id],
  }),
});
await call("/api/user.assignPermissions", {
  key,
  body: payload(s.byEmail("bruno@example.com"), {
    accessedProjects: [],
    accessedEnvironments: [blogProduction.environmentId],
    accessedServices: [site.id],
  }),
});

s = await state(key);
const before = Object.fromEntries(s.members.map((m) => [m.email, snapshot(m)]));
const anaBefore = s.byEmail("ana@example.com");
check(anaBefore.accessedServices.length === 1 && anaBefore.raw.canAccessToDocker === true, "ana starts with part of Shop and custom flags");

console.log("--- first pass");
let run = runSync(key);
check(run.status === 0, `first pass exits 0 (got ${run.status})`);
s = await state(key);
const ana = s.byEmail("ana@example.com");
check(sorted(ana.accessedEnvironments) === sorted(shop.environments.map((e) => e.environmentId)), "ana has every Shop environment");
check(sorted(ana.accessedServices) === sorted(shop.environments.flatMap((e) => e.services.map((x) => x.id))), "ana has every Shop service");
for (const field of COPIED_FIELDS) check(JSON.stringify(ana.raw[field]) === JSON.stringify(anaBefore.raw[field]), `ana ${field} unchanged`);
for (const email of ["bruno@example.com", "carla@example.com", "owner@example.com"]) {
  check(snapshot(s.byEmail(email)) === before[email], `${email} unchanged`);
}

console.log("--- second pass, after a new service in Shop/staging");
await call("/api/application.create", {
  key,
  body: { name: "worker", appName: "worker-it", environmentId: s.environment("Shop", "staging").environmentId },
});
run = runSync(key);
check(run.status === 0, `second pass exits 0 (got ${run.status})`);
s = await state(key);
const worker = s.environment("Shop", "staging").services.find((x) => x.name === "worker")!;
check(s.byEmail("ana@example.com").accessedServices.includes(worker.id), "ana got the new service");
check(snapshot(s.byEmail("bruno@example.com")) === before["bruno@example.com"], "bruno still unchanged");

console.log("--- third pass");
run = runSync(key);
check(run.status === 0 && run.output.includes("up to date"), "third pass reports up to date");

console.log(failures === 0 ? "ALL PASS" : `${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
