import { and, eq, sql } from "drizzle-orm";

import { isValidIsoDate } from "~/lib/isoDate";
import type { Db } from "~/server/db";
import { tenantUsers } from "~/server/db/schema";
import { parseCsv } from "~/server/graph/reportCsv";
import { latestActivity, type JoinedUser } from "~/server/sync/join";

/**
 * Last sign-in dates that an admin exports from on-premises Active Directory.
 * Microsoft Graph has no equivalent, so they are kept on the synced account
 * (workload_activity.onPremisesLastLogon) and carried across syncs.
 */

export const onPremisesSyncedUser = sql`${tenantUsers.workloadActivity} ->> 'onPremisesSynced' = 'true'`;

const DAY_MS = 86_400_000;

type ParsedLogons =
  { ok: true; logons: Map<string, string> } | { ok: false; error: string };

/** Reads UserPrincipalName and LastLogon (yyyy-mm-dd) columns. */
export const parseOnPremisesLogons = (
  text: string,
  now = new Date(),
): ParsedLogons => {
  // Export-Csv -UseCulture writes semicolons in many European locales.
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter =
    firstLine.includes(";") && !firstLine.includes(",") ? ";" : ",";
  const [header = [], ...rows] = parseCsv(text, undefined, delimiter);
  const names = header.map((name) => name.trim().toLowerCase());
  const upnColumn = names.indexOf("userprincipalname");
  const dateColumn = names.indexOf("lastlogon");
  if (upnColumn === -1 || dateColumn === -1) {
    return {
      ok: false,
      error:
        "The file needs the columns UserPrincipalName and LastLogon. Create it with the PowerShell command shown here.",
    };
  }
  // A domain controller east of UTC can already be on the next day.
  const latest = new Date(now.getTime() + DAY_MS).toISOString().slice(0, 10);
  const logons = new Map<string, string>();
  for (const [index, cells] of rows.entries()) {
    const upn = (cells[upnColumn] ?? "").trim().toLowerCase();
    const date = (cells[dateColumn] ?? "").trim();
    // A blank date means that Active Directory recorded no sign-in.
    if (!upn || !date) continue;
    if (!isValidIsoDate(date) || date > latest) {
      return {
        ok: false,
        error: `Row ${index + 2} has an invalid date. Use yyyy-mm-dd, not later than today.`,
      };
    }
    const known = logons.get(upn);
    if (!known || date > known) logons.set(upn, date);
  }
  if (logons.size === 0)
    return { ok: false, error: "The file contains no sign-in dates." };
  return { ok: true, logons };
};

/** Stores the dates on matching AD-synced accounts; returns how many matched. */
export const saveOnPremisesLogons = async (
  tx: Db,
  tenantId: string,
  logons: ReadonlyMap<string, string>,
): Promise<number> => {
  const rows = JSON.stringify([...logons].map(([upn, day]) => ({ upn, day })));
  const updated = await tx
    .update(tenantUsers)
    .set({
      workloadActivity: sql`jsonb_set(${tenantUsers.workloadActivity}, '{onPremisesLastLogon}', to_jsonb(logon.day))`,
      lastActivity: sql`greatest(${tenantUsers.lastActivity}, logon.day::timestamp at time zone 'UTC')`,
    })
    .from(
      sql`jsonb_to_recordset(${rows}::text::jsonb) as logon(upn text, day text)`,
    )
    .where(
      and(
        eq(tenantUsers.tenantId, tenantId),
        onPremisesSyncedUser,
        sql`lower(${tenantUsers.upn}) = logon.upn`,
      ),
    )
    .returning({ graphId: tenantUsers.graphId });
  return updated.length;
};

/**
 * Copies stored dates onto freshly joined users. Call it under the source
 * lock, right before the users are written, so that an import that finished
 * while the sync was reading Microsoft is not lost.
 */
export const carryOnPremisesLogons = async (
  tx: Db,
  tenantId: string,
  users: JoinedUser[],
): Promise<void> => {
  const stored = await tx
    .select({
      graphId: tenantUsers.graphId,
      day: sql<string>`${tenantUsers.workloadActivity} ->> 'onPremisesLastLogon'`,
    })
    .from(tenantUsers)
    .where(
      and(
        eq(tenantUsers.tenantId, tenantId),
        sql`${tenantUsers.workloadActivity} ->> 'onPremisesLastLogon' is not null`,
      ),
    );
  if (stored.length === 0) return;
  const days = new Map(stored.map((row) => [row.graphId, row.day]));
  for (const user of users) {
    const day = days.get(user.graphId);
    if (!day || !user.onPremisesSynced) continue;
    user.onPremisesLastLogon = day;
    user.workloadActivity.onPremisesLastLogon = day;
    user.lastActivity = latestActivity(null, user.lastActivity, new Date(day));
  }
};
