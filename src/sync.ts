import { readMember, type Client, type Member } from "./dokploy.ts";
import { errorMessage, type Logger } from "./log.ts";
import { buildAssignPayload } from "./permissions.ts";
import { planChanges, type Grant } from "./plan.ts";

function describe(kind: string, grants: Grant[]): string {
  if (grants.length === 0) return "";
  return `${grants.length} ${kind}(s): ${grants.map((g) => g.label).join(", ")}`;
}

export async function syncOrganization(client: Client, orgName: string, dryRun: boolean, log: Logger): Promise<boolean> {
  const tag = `[${orgName}]`;

  const [items, tree] = await Promise.all([client.members(), client.projectTree()]);
  const members: Member[] = [];
  for (const item of items) {
    const member = readMember(item);
    if (typeof member === "string") log.warn(`${tag} skipping a member that could not be read: ${member}`);
    else members.push(member);
  }
  if (tree.unknownServiceKeys.length > 0) {
    log.warn(`${tag} unknown service lists ignored (update this tool?): ${tree.unknownServiceKeys.join(", ")}`);
  }

  const changes = planChanges(members, tree.projects);
  if (changes.length === 0) {
    log.info(`${tag} up to date (${members.length} members, ${tree.projects.length} projects)`);
    return true;
  }

  let failures = 0;
  for (const change of changes) {
    const who = change.member.email;
    const what = [describe("environment", change.addEnvironments), describe("service", change.addServices)]
      .filter(Boolean)
      .join("; ");
    try {
      const payload = buildAssignPayload(change);
      if (dryRun) {
        log.info(`${tag} [dry run] would add to ${who} ${what}`);
        continue;
      }
      await client.assignPermissions(payload);
      log.info(`${tag} added to ${who} ${what}`);
    } catch (error) {
      failures++;
      log.error(`${tag} ${who}: not changed, ${errorMessage(error)}`);
    }
  }
  return failures === 0;
}
