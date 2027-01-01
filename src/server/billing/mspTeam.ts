import {
  and,
  asc,
  eq,
  inArray,
  isNull,
  notInArray,
  or,
  sql,
} from "drizzle-orm";

import { billingEnabled } from "~/env";
import { pendingApprovalLinks } from "~/server/consentState";
import { db, type Db } from "~/server/db";
import {
  apiTokens,
  consentStates,
  entitlements,
  memberships,
  mspAccounts,
  mspTeamMembers,
  tenants,
} from "~/server/db/schema";
import { entitlementOf, hasFeature } from "~/server/entitlement";
import type { TeamRole } from "~/server/types";

/**
 * The shared team of an MSP or Enterprise account. msp_team_members is the
 * source of truth; syncTeam mirrors it into memberships, so every access
 * check, email and approval keeps reading that one table.
 *
 * Rules:
 * - a workspace gets the team while it is attached, its owner allows it and
 *   the running plan covers it;
 * - a plan that ends or shrinks stops new access and never takes existing
 *   access away, like every other downgrade; leaving the team, detaching the
 *   workspace or switching team access off removes it at once;
 * - a membership a workspace granted itself is never touched.
 *
 * System scope throughout: an account spans several workspaces.
 */

export type TeamMember = {
  id: string;
  email: string;
  name: string | null;
  role: TeamRole;
  /** False while the invitation waits for the first sign-in. */
  joined: boolean;
  invitedAt: Date;
};

export type TeamResult<Reason extends string> =
  { ok: true } | { ok: false; reason: Reason };

/** Microsoft's shared tenant for personal accounts: being in it proves nothing. */
const CONSUMER_TID = "9188040d-6c67-4c5b-b112-36a304b66dad";

/** Serializes every change of one account's team and coverage. */
const lockAccount = (tx: Db, accountId: string) =>
  tx
    .select({ id: mspAccounts.id })
    .from(mspAccounts)
    .where(eq(mspAccounts.id, accountId))
    .for("update");

/**
 * Deletes mirrored rows with everything that would outlive them: open approval
 * links and MCP tokens the person created in that workspace.
 */
const dropMemberships = async (
  tx: Db,
  rows: { id: string; tenantId: string; oid: string | null }[],
) => {
  if (rows.length === 0) return;
  await tx.delete(memberships).where(
    inArray(
      memberships.id,
      rows.map((r) => r.id),
    ),
  );
  for (const row of rows) {
    if (row.oid) {
      await tx
        .delete(consentStates)
        .where(pendingApprovalLinks(row.tenantId, row.oid));
      await tx
        .update(apiTokens)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(apiTokens.tenantId, row.tenantId),
            eq(apiTokens.createdByKey, row.oid),
            isNull(apiTokens.revokedAt),
          ),
        );
    }
  }
};

/** Workspaces the account's plan covers right now with the team feature. */
const teamQuantity = async (
  tx: Db,
  accountId: string,
  now: Date,
): Promise<number> => {
  const [record] = await tx
    .select()
    .from(entitlements)
    .where(eq(entitlements.mspAccountId, accountId))
    .limit(1);
  if (!billingEnabled()) return Number.MAX_SAFE_INTEGER;
  const granted = entitlementOf({
    tenant: { isDemo: false },
    record: record ?? null,
    covered: true,
    billingEnabled: true,
    now,
  });
  return record && hasFeature(granted, "mspTeam") ? record.quantity : 0;
};

const syncTeamIn = async (
  tx: Db,
  accountId: string,
  now: Date,
): Promise<void> => {
  const team = await tx
    .select()
    .from(mspTeamMembers)
    .where(eq(mspTeamMembers.mspAccountId, accountId));
  if (team.length === 0) return;
  const memberIds = team.map((m) => m.id);

  // The order loadEntitlement uses: oldest first, then id.
  const attached = await tx
    .select({ id: tenants.id, allowed: tenants.mspTeamAccess })
    .from(tenants)
    .where(eq(tenants.mspAccountId, accountId))
    .orderBy(asc(tenants.createdAt), asc(tenants.id));
  const allowedIds = attached.filter((t) => t.allowed).map((t) => t.id);

  await dropMemberships(
    tx,
    await tx
      .select({
        id: memberships.id,
        tenantId: memberships.tenantId,
        oid: memberships.oid,
      })
      .from(memberships)
      .where(
        and(
          inArray(memberships.mspTeamMemberId, memberIds),
          allowedIds.length > 0
            ? notInArray(memberships.tenantId, allowedIds)
            : undefined,
        ),
      ),
  );

  const quantity = await teamQuantity(tx, accountId, now);
  const open = attached.slice(0, quantity).filter((t) => t.allowed);
  if (open.length === 0) return;
  const existing = await tx
    .select({
      tenantId: memberships.tenantId,
      oid: memberships.oid,
      email: sql<string>`lower(${memberships.email})`,
    })
    .from(memberships)
    .where(
      inArray(
        memberships.tenantId,
        open.map((t) => t.id),
      ),
    );
  const missing = open.flatMap((t) => {
    const here = existing.filter((m) => m.tenantId === t.id);
    return team
      .filter(
        (p) =>
          !here.some(
            (m) => m.email === p.email || (p.oid !== null && m.oid === p.oid),
          ),
      )
      .map((p) => ({
        tenantId: t.id,
        email: p.email,
        name: p.name,
        role: p.role,
        oid: p.oid,
        mspTeamMemberId: p.id,
        // An open invitation expires everywhere at the same moment.
        createdAt: p.oid ? now : p.invitedAt,
        // One person across many workspaces: scheduled emails start off and
        // can be switched on per workspace.
        digestOptOut: true,
        reportOptOut: true,
        renewalOptOut: true,
        trialOptOut: true,
      }));
  });
  if (missing.length > 0) {
    await tx.insert(memberships).values(missing).onConflictDoNothing();
  }
};

/** Brings the memberships of every attached workspace in line with the team. */
export const syncTeam = (
  accountId: string,
  now: Date = new Date(),
): Promise<void> =>
  db.transaction(async (tx) => {
    await lockAccount(tx, accountId);
    await syncTeamIn(tx, accountId, now);
  });

export async function listTeam(accountId: string): Promise<TeamMember[]> {
  const rows = await db
    .select()
    .from(mspTeamMembers)
    .where(eq(mspTeamMembers.mspAccountId, accountId))
    .orderBy(asc(mspTeamMembers.email));
  return rows.map((m) => ({
    id: m.id,
    email: m.email,
    name: m.name,
    role: m.role,
    joined: m.oid !== null,
    invitedAt: m.invitedAt,
  }));
}

/** Enough for any real team; keeps one account from filling the table. */
export const TEAM_LIMIT = 100;

export async function addTeamMember(
  accountId: string,
  input: { email: string; role: TeamRole; inviterTid: string },
  now: Date = new Date(),
): Promise<TeamResult<"planRequired" | "exists" | "full">> {
  return db.transaction(async (tx) => {
    await lockAccount(tx, accountId);
    if ((await teamQuantity(tx, accountId, now)) === 0) {
      return { ok: false, reason: "planRequired" };
    }
    const team = await tx
      .select({ email: mspTeamMembers.email })
      .from(mspTeamMembers)
      .where(eq(mspTeamMembers.mspAccountId, accountId));
    const email = input.email.toLowerCase();
    if (team.some((m) => m.email === email)) {
      return { ok: false, reason: "exists" };
    }
    if (team.length >= TEAM_LIMIT) return { ok: false, reason: "full" };
    await tx.insert(mspTeamMembers).values({
      mspAccountId: accountId,
      email,
      role: input.role,
      homeTid: input.inviterTid === CONSUMER_TID ? null : input.inviterTid,
      invitedAt: now,
    });
    await syncTeamIn(tx, accountId, now);
    return { ok: true };
  });
}

const memberOf = (accountId: string, memberId: string) =>
  and(
    eq(mspTeamMembers.id, memberId),
    eq(mspTeamMembers.mspAccountId, accountId),
  );

export async function changeTeamRole(
  accountId: string,
  memberId: string,
  role: TeamRole,
): Promise<{ email: string; from: TeamRole } | null> {
  return db.transaction(async (tx) => {
    await lockAccount(tx, accountId);
    const [before] = await tx
      .select()
      .from(mspTeamMembers)
      .where(memberOf(accountId, memberId));
    if (!before) return null;
    await tx
      .update(mspTeamMembers)
      .set({ role })
      .where(eq(mspTeamMembers.id, memberId));
    const rows = await tx
      .update(memberships)
      .set({ role })
      .where(eq(memberships.mspTeamMemberId, memberId))
      .returning({ tenantId: memberships.tenantId });
    // A viewer may not approve a connection, so open links die with the role.
    if (role === "viewer" && before.oid) {
      for (const { tenantId } of rows) {
        await tx
          .delete(consentStates)
          .where(pendingApprovalLinks(tenantId, before.oid));
      }
    }
    return { email: before.email, from: before.role };
  });
}

/** Works without a running plan: taking access away must always be possible. */
export async function removeTeamMember(
  accountId: string,
  memberId: string,
): Promise<{ email: string } | null> {
  return db.transaction(async (tx) => {
    await lockAccount(tx, accountId);
    const [member] = await tx
      .select({ email: mspTeamMembers.email })
      .from(mspTeamMembers)
      .where(memberOf(accountId, memberId));
    if (!member) return null;
    await dropMemberships(
      tx,
      await tx
        .select({
          id: memberships.id,
          tenantId: memberships.tenantId,
          oid: memberships.oid,
        })
        .from(memberships)
        .where(eq(memberships.mspTeamMemberId, memberId)),
    );
    await tx.delete(mspTeamMembers).where(eq(mspTeamMembers.id, memberId));
    return member;
  });
}

/** Restarts the expiry of an open invitation in every workspace. */
export async function renewTeamInvite(
  accountId: string,
  memberId: string,
  now: Date = new Date(),
): Promise<{ email: string; role: TeamRole } | null> {
  return db.transaction(async (tx) => {
    await lockAccount(tx, accountId);
    const [member] = await tx
      .update(mspTeamMembers)
      .set({ invitedAt: now })
      .where(and(memberOf(accountId, memberId), isNull(mspTeamMembers.oid)))
      .returning({ email: mspTeamMembers.email, role: mspTeamMembers.role });
    if (!member) return null;
    await tx
      .update(memberships)
      .set({ createdAt: now })
      .where(
        and(eq(memberships.mspTeamMemberId, memberId), isNull(memberships.oid)),
      );
    return member;
  });
}

/** A workspace owner's switch: may the attached account's team come in? */
export async function setTeamAccess(
  tenantId: string,
  enabled: boolean,
): Promise<void> {
  const [row] = await db
    .update(tenants)
    .set({ mspTeamAccess: enabled })
    .where(eq(tenants.id, tenantId))
    .returning({ accountId: tenants.mspAccountId });
  if (row?.accountId) await syncTeam(row.accountId);
}

export type TeamIdentity = {
  oid: string;
  tid: string;
  name: string | null;
  /** Lower-case email Microsoft vouches for, or "". */
  provenEmail: string;
  /** Lower-case UPN and email claim, proven or not. */
  identifiers: string[];
};

/**
 * First sign-in of an invited team member: one claim opens every workspace.
 * It reaches across tenants, so it needs a proven email, or an account in the
 * Entra tenant the invitation came from. The UPN of any other tenant never
 * counts: its admin could name an account after the invited person.
 */
export async function claimTeamInvites(
  who: TeamIdentity,
  invitedAfter: Date,
): Promise<void> {
  const byEmail = who.provenEmail
    ? eq(mspTeamMembers.email, who.provenEmail)
    : undefined;
  const byHome =
    who.identifiers.length > 0 && who.tid !== CONSUMER_TID
      ? and(
          inArray(mspTeamMembers.email, who.identifiers),
          eq(mspTeamMembers.homeTid, who.tid),
        )
      : undefined;
  if (!byEmail && !byHome) return;
  const open = and(
    isNull(mspTeamMembers.oid),
    sql`${mspTeamMembers.invitedAt} > ${invitedAfter.toISOString()}::timestamptz`,
    or(byEmail, byHome),
  );
  const found = await db
    .select({ id: mspTeamMembers.id, accountId: mspTeamMembers.mspAccountId })
    .from(mspTeamMembers)
    .where(open);

  for (const { id, accountId } of found) {
    await db.transaction(async (tx) => {
      await lockAccount(tx, accountId);
      const [claimed] = await tx
        .update(mspTeamMembers)
        .set({ oid: who.oid, ...(who.name ? { name: who.name } : {}) })
        .where(and(eq(mspTeamMembers.id, id), open))
        .returning({ id: mspTeamMembers.id });
      if (!claimed) return;
      // A workspace that already knows this person under another address
      // keeps its own membership; a second row would list it twice.
      const own = await tx
        .select({ tenantId: memberships.tenantId })
        .from(memberships)
        .where(eq(memberships.oid, who.oid));
      if (own.length > 0) {
        await tx.delete(memberships).where(
          and(
            eq(memberships.mspTeamMemberId, id),
            inArray(
              memberships.tenantId,
              own.map((m) => m.tenantId),
            ),
          ),
        );
      }
      await tx
        .update(memberships)
        .set({ oid: who.oid, ...(who.name ? { name: who.name } : {}) })
        .where(eq(memberships.mspTeamMemberId, id));
      // Covers workspaces that were attached while the invitation was open.
      await syncTeamIn(tx, accountId, new Date());
    });
  }
}
