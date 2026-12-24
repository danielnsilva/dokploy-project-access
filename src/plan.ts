import type { Member, Project } from "./dokploy.ts";

export type Grant = {
  id: string;
  label: string;
};

export type Change = {
  member: Member;
  addEnvironments: Grant[];
  addServices: Grant[];
  environments: string[];
  services: string[];
};

const IGNORED_ROLES = new Set(["owner", "admin"]);

export function planChanges(members: Member[], projects: Project[]): Change[] {
  const byId = new Map(projects.map((p) => [p.projectId, p]));
  const changes: Change[] = [];

  for (const member of members) {
    if (IGNORED_ROLES.has(member.role)) continue;

    const haveEnvs = new Set(member.accessedEnvironments);
    const haveServices = new Set(member.accessedServices);
    const addEnvironments: Grant[] = [];
    const addServices: Grant[] = [];

    for (const projectId of new Set(member.accessedProjects)) {
      const project = byId.get(projectId);
      if (!project) continue;
      for (const env of project.environments) {
        const envLabel = `${project.name}/${env.name}`;
        if (!haveEnvs.has(env.environmentId)) {
          haveEnvs.add(env.environmentId);
          addEnvironments.push({ id: env.environmentId, label: envLabel });
        }
        for (const service of env.services) {
          if (!haveServices.has(service.id)) {
            haveServices.add(service.id);
            addServices.push({ id: service.id, label: `${envLabel}/${service.name}` });
          }
        }
      }
    }

    if (addEnvironments.length === 0 && addServices.length === 0) continue;
    changes.push({
      member,
      addEnvironments,
      addServices,
      environments: [...member.accessedEnvironments, ...addEnvironments.map((g) => g.id)],
      services: [...member.accessedServices, ...addServices.map((g) => g.id)],
    });
  }
  return changes;
}
