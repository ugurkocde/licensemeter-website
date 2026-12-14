import { and, eq, inArray } from "drizzle-orm";

import { GROUP_READ_MISSING, type GroupKind } from "~/lib/licenseGroups";
import type { Db } from "~/server/db";
import { licenseAssigningGroups } from "~/server/db/schema";
import type { GraphClient } from "~/server/graph/types";
import type { SyncStep, UserLicense } from "~/server/types";

export function groupIdsIn(users: readonly { licenses: UserLicense[] }[]) {
  const ids = new Set<string>();
  for (const { licenses } of users)
    for (const license of licenses)
      for (const path of license.assignedVia ?? [license.assignedByGroup])
        if (path) ids.add(path.toLowerCase());
  return [...ids];
}

export async function readAssigningGroups(
  client: GraphClient,
  users: readonly { licenses: UserLicense[] }[],
  deadline: number,
) {
  const ids = groupIdsIn(users);
  const started = Date.now();
  const result = await client
    .getLicenseGroupKinds?.(ids, deadline)
    .catch(() => undefined);
  const step: SyncStep = {
    step: "groupClassification",
    status: !result ? "warning" : result.granted ? "ok" : "skipped",
    ...(result?.granted === false && { message: GROUP_READ_MISSING }),
    count: result?.kinds.size ?? 0,
    durationMs: Date.now() - started,
  };
  return {
    step,
    groups: ids.map((groupId) => ({
      groupId,
      kind: result?.kinds.get(groupId) ?? ("unknown" as const),
    })),
  };
}

export async function loadGroupKinds(
  database: Db,
  tenantId: string,
  ids: string[],
) {
  const kinds = new Map<string, GroupKind>();
  for (let offset = 0; offset < ids.length; offset += 1000) {
    const groups = await database.query.licenseAssigningGroups.findMany({
      columns: { groupId: true, kind: true },
      where: and(
        eq(licenseAssigningGroups.tenantId, tenantId),
        inArray(
          licenseAssigningGroups.groupId,
          ids.slice(offset, offset + 1000),
        ),
      ),
    });
    for (const { groupId, kind } of groups) kinds.set(groupId, kind);
  }
  return kinds;
}
