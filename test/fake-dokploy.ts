import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
const ASSIGN_LIST_FIELDS = [
  "accessedProjects",
  "accessedEnvironments",
  "accessedServices",
  "accessedGitProviders",
  "accessedServers",
];

const ASSIGN_FLAG_FIELDS = [
  "canCreateProjects",
  "canCreateServices",
  "canDeleteProjects",
  "canDeleteServices",
  "canAccessToDocker",
  "canAccessToTraefikFiles",
  "canAccessToAPI",
  "canAccessToSSHKeys",
  "canAccessToGitProviders",
  "canDeleteEnvironments",
  "canCreateEnvironments",
];

function checkAssignPermissions(body: unknown): string | undefined {
  if (body === null || typeof body !== "object" || Array.isArray(body)) return "body must be an object";
  const fields = body as Record<string, unknown>;
  const expected = new Set(["id", ...ASSIGN_LIST_FIELDS, ...ASSIGN_FLAG_FIELDS]);
  for (const key of Object.keys(fields)) if (!expected.has(key)) return `unexpected field ${key}`;
  if (typeof fields.id !== "string") return "id must be a string";
  for (const key of ASSIGN_LIST_FIELDS) {
    const value = fields[key];
    if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) return `${key} must be a list of strings`;
  }
  for (const key of ASSIGN_FLAG_FIELDS) if (typeof fields[key] !== "boolean") return `${key} must be true or false`;
  return undefined;
}

export type FakeMember = {
  userId: string;
  role: "owner" | "admin" | "member";
  user: { email: string };
  accessedProjects: string[];
  accessedEnvironments: string[];
  accessedServices: string[];
  accessedGitProviders: string[];
  accessedServers: string[];
  canCreateProjects: boolean;
  canCreateServices: boolean;
  canDeleteProjects: boolean;
  canDeleteServices: boolean;
  canAccessToDocker: boolean;
  canAccessToTraefikFiles: boolean;
  canAccessToAPI: boolean;
  canAccessToSSHKeys: boolean;
  canAccessToGitProviders: boolean;
  canDeleteEnvironments: boolean;
  canCreateEnvironments: boolean;
  [key: string]: unknown;
};

export type FakeOrg = {
  id: string;
  name: string;
  apiKey: string;
  members: FakeMember[];
  projects: Record<string, unknown>[];
};

export type FakeDokploy = {
  apiBase: string;
  orgs: FakeOrg[];
  writes: { orgId: string; body: unknown }[];
  close(): Promise<void>;
};

export function member(userId: string, email: string, overrides: Partial<FakeMember> = {}): FakeMember {
  return {
    userId,
    role: "member",
    user: { email },
    accessedProjects: [],
    accessedEnvironments: [],
    accessedServices: [],
    accessedGitProviders: [],
    accessedServers: [],
    canCreateProjects: false,
    canCreateServices: true,
    canDeleteProjects: false,
    canDeleteServices: true,
    canAccessToDocker: false,
    canAccessToTraefikFiles: false,
    canAccessToAPI: false,
    canAccessToSSHKeys: false,
    canAccessToGitProviders: true,
    canDeleteEnvironments: false,
    canCreateEnvironments: true,
    ...overrides,
  };
}

export async function startFakeDokploy(orgs: FakeOrg[]): Promise<FakeDokploy> {
  const writes: { orgId: string; body: unknown }[] = [];

  const server: Server = createServer((req, res) => {
    const send = (status: number, body?: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(body === undefined ? "" : JSON.stringify(body));
    };
    const org = orgs.find((o) => o.apiKey === req.headers["x-api-key"]);
    if (!org) return send(401, { message: "Unauthorized" });

    const path = (req.url ?? "").replace(/^\/api\//, "");
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      if (req.method === "GET" && path === "organization.active") return send(200, { id: org.id, name: org.name, slug: "x" });
      if (req.method === "GET" && path === "user.all") return send(200, org.members);
      if (req.method === "GET" && path === "project.allForPermissions") return send(200, org.projects);
      if (req.method === "POST" && path === "user.assignPermissions") {
        const body = JSON.parse(raw || "null");
        const problem = checkAssignPermissions(body);
        if (problem) return send(400, { message: `Input validation failed: ${problem}` });
        writes.push({ orgId: org.id, body });
        const target = org.members.find((m) => m.userId === body.id);
        if (!target) return send(404, { message: "not found" });
        const { id: _id, ...rest } = body;
        Object.assign(target, rest);
        return send(200);
      }
      return send(404, { message: `no route ${req.method} ${path}` });
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  return {
    apiBase: `http://127.0.0.1:${port}/api`,
    orgs,
    writes,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

export function project(
  projectId: string,
  name: string,
  environments: { environmentId: string; name: string; services?: [string, string, string][] }[],
): Record<string, unknown> {
  const idField: Record<string, string> = {
    applications: "applicationId",
    compose: "composeId",
    libsql: "libsqlId",
    mariadb: "mariadbId",
    mongo: "mongoId",
    mysql: "mysqlId",
    postgres: "postgresId",
    redis: "redisId",
  };
  return {
    projectId,
    name,
    assignedTo: null,
    environments: environments.map((env) => {
      const lists: Record<string, unknown[]> = Object.fromEntries(Object.keys(idField).map((k) => [k, []]));
      for (const [key, id, serviceName] of env.services ?? []) {
        lists[key]!.push({ [idField[key]!]: id, name: serviceName, appName: `${serviceName}-x`, assignedTo: null });
      }
      return { environmentId: env.environmentId, name: env.name, isDefault: false, assignedTo: null, ...lists };
    }),
  };
}
