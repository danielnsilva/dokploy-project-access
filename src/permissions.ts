import { isStringList } from "./json.ts";
import type { Change } from "./plan.ts";

export const COPIED_LIST_FIELDS = ["accessedProjects", "accessedGitProviders", "accessedServers"];

export const COPIED_FLAG_FIELDS = [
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

export function buildAssignPayload(change: Change): Record<string, unknown> {
  const { member } = change;
  const raw = member.raw;

  const envs = new Set(change.environments);
  const services = new Set(change.services);
  if (!member.accessedEnvironments.every((id) => envs.has(id)) || !member.accessedServices.every((id) => services.has(id))) {
    throw new Error("refusing to write: the new lists would remove access");
  }

  const payload: Record<string, unknown> = {
    id: member.userId,
    accessedEnvironments: change.environments,
    accessedServices: change.services,
  };
  for (const field of COPIED_LIST_FIELDS) {
    const value = raw[field];
    if (!isStringList(value)) throw new Error(`field ${field} missing or not a list in user.all`);
    payload[field] = value;
  }
  for (const field of COPIED_FLAG_FIELDS) {
    const value = raw[field];
    if (typeof value !== "boolean") throw new Error(`field ${field} missing or not true/false in user.all`);
    payload[field] = value;
  }
  return payload;
}
