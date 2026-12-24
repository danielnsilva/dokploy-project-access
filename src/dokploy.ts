import { isObject, isStringList, type JsonObject } from "./json.ts";
import { errorMessage } from "./log.ts";

export const SERVICE_ID_FIELDS: Record<string, string> = {
  applications: "applicationId",
  compose: "composeId",
  libsql: "libsqlId",
  mariadb: "mariadbId",
  mongo: "mongoId",
  mysql: "mysqlId",
  postgres: "postgresId",
  redis: "redisId",
};

export type Service = {
  id: string;
  name: string;
};

export type Environment = {
  environmentId: string;
  name: string;
  services: Service[];
};

export type Project = {
  projectId: string;
  name: string;
  environments: Environment[];
};

export type ProjectTree = {
  projects: Project[];
  unknownServiceKeys: string[];
};

export type Member = {
  userId: string;
  role: string;
  email: string;
  accessedProjects: string[];
  accessedEnvironments: string[];
  accessedServices: string[];
  raw: JsonObject;
};

const MEMBER_LIST_FIELDS = ["accessedProjects", "accessedEnvironments", "accessedServices"];

export function readMember(item: unknown): Member | string {
  if (!isObject(item)) return "unknown member: not an object";
  const { userId, role, user } = item;
  if (typeof userId !== "string") return "unknown member: userId missing";
  if (typeof role !== "string") return `${userId}: role missing`;
  for (const field of MEMBER_LIST_FIELDS) {
    if (!isStringList(item[field])) return `${userId}: ${field} missing or not a list`;
  }
  return {
    userId,
    role,
    email: isObject(user) && typeof user.email === "string" ? user.email : userId,
    accessedProjects: item.accessedProjects as string[],
    accessedEnvironments: item.accessedEnvironments as string[],
    accessedServices: item.accessedServices as string[],
    raw: item,
  };
}

function readEnvironment(item: unknown, unknownKeys: Set<string>): Environment {
  if (!isObject(item) || typeof item.environmentId !== "string" || typeof item.name !== "string") {
    throw new Error("project.allForPermissions: unexpected environment shape");
  }
  const services: Service[] = [];
  for (const [key, value] of Object.entries(item)) {
    if (!Array.isArray(value)) continue;
    const idField = SERVICE_ID_FIELDS[key];
    if (!idField) {
      unknownKeys.add(key);
      continue;
    }
    for (const row of value) {
      const id = isObject(row) ? row[idField] : undefined;
      if (typeof id !== "string") {
        throw new Error(`project.allForPermissions: ${key} item without ${idField}`);
      }
      const name = (row as JsonObject).name;
      services.push({ id, name: typeof name === "string" ? name : id });
    }
  }
  return { environmentId: item.environmentId, name: item.name, services };
}

function readProject(item: unknown, unknownKeys: Set<string>): Project {
  if (
    !isObject(item) ||
    typeof item.projectId !== "string" ||
    typeof item.name !== "string" ||
    !Array.isArray(item.environments)
  ) {
    throw new Error("project.allForPermissions: unexpected project shape");
  }
  return {
    projectId: item.projectId,
    name: item.name,
    environments: item.environments.map((env) => readEnvironment(env, unknownKeys)),
  };
}

const TIMEOUT_MS = 30_000;

export type Client = {
  organizationName(): Promise<string>;
  members(): Promise<unknown[]>;
  projectTree(): Promise<ProjectTree>;
  assignPermissions(payload: Record<string, unknown>): Promise<void>;
};

export function createClient(apiBase: string, apiKey: string): Client {
  async function request(path: string, body?: unknown): Promise<unknown> {
    const init: RequestInit = {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "x-api-key": apiKey,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    };
    if (body !== undefined) init.body = JSON.stringify(body);

    let response: Response;
    try {
      response = await fetch(`${apiBase}/${path}`, init);
    } catch (error) {
      throw new Error(`${path}: request failed (${errorMessage(error)})`);
    }
    const text = await response.text();
    if (!response.ok) throw new Error(`${path}: HTTP ${response.status} ${text.slice(0, 300)}`);
    if (text.trim() === "") return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new Error(`${path}: response is not JSON`);
    }
    if (isObject(parsed) && "json" in parsed) return parsed.json;
    return parsed;
  }

  return {
    async organizationName() {
      const data = await request("organization.active");
      if (!isObject(data) || typeof data.name !== "string") throw new Error("organization.active: unexpected response");
      return data.name;
    },

    async members() {
      const data = await request("user.all");
      if (!Array.isArray(data)) throw new Error("user.all: expected a list");
      return data;
    },

    async projectTree() {
      const data = await request("project.allForPermissions");
      if (!Array.isArray(data)) throw new Error("project.allForPermissions: expected a list");
      const unknownKeys = new Set<string>();
      const projects = data.map((item) => readProject(item, unknownKeys));
      return { projects, unknownServiceKeys: [...unknownKeys] };
    },

    async assignPermissions(payload) {
      await request("user.assignPermissions", payload);
    },
  };
}
