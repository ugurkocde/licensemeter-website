"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { billingEnabled, siteUrl } from "~/env";
import { apiAccess, type AccessContext } from "~/server/access";
import { audit } from "~/server/audit";
import { getMspAccount } from "~/server/billing/mspAccount";
import {
  addTeamMember,
  changeTeamRole,
  removeTeamMember,
  renewTeamInvite,
  setTeamAccess,
} from "~/server/billing/mspTeam";
import { emailEnabled, sendEmail, teamInviteHtml } from "~/server/email";
import { withoutQueryParams } from "~/server/opsError";
import { rateLimitDurable } from "~/server/rateLimit";
import type { TeamRole } from "~/server/types";

export type TeamActionResult = { ok: boolean; error?: string; note?: string };

const fail = (error: string): TeamActionResult => ({ ok: false, error });

const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());
const roleSchema = z.enum(["viewer", "admin"]);
const idSchema = z.guid();

const revalidateApp = () => revalidatePath("/app", "layout");

/**
 * Only the owner of the MSP or Enterprise account manages its team. The
 * account comes from the session, never from the request.
 */
const gate = async (): Promise<
  { error: string } | { ctx: AccessContext; accountId: string }
> => {
  if (!billingEnabled())
    return { error: "Plans are not used on this install." };
  const ctx = await apiAccess("owner");
  if (!ctx) return { error: "Not allowed" };
  if (ctx.user.isDemo || ctx.tenant.isDemo) {
    return { error: "The demo workspace is read-only." };
  }
  const account = await getMspAccount(ctx);
  if (!account) return { error: "You do not have an MSP or Enterprise plan." };
  return { ctx, accountId: account.id };
};

/** Every invitation mails an address the caller typed, so it is limited. */
const allowInvite = (accountId: string) =>
  rateLimitDurable(`team-invite:${accountId}`, 20, 60 * 60 * 1000, "deny");

/** Returns false when the person has to be told another way. */
const mailInvite = async (
  ctx: AccessContext,
  email: string,
  role: TeamRole,
): Promise<boolean> => {
  if (!emailEnabled()) return false;
  const inviterName = ctx.user.name || ctx.membership.email;
  try {
    await sendEmail({
      to: [email],
      subject: `${inviterName} invited you to a LicenseMeter team`,
      html: teamInviteHtml({ inviterName, role, appUrl: siteUrl() }),
    });
    return true;
  } catch (err) {
    console.error("[team] invite email failed", withoutQueryParams(err));
    return false;
  }
};

const NOT_MAILED =
  "Invitation saved, but no email was sent. Ask them to sign in to LicenseMeter with this address.";

export async function addTeamMemberAction(
  formData: FormData,
): Promise<TeamActionResult> {
  const gated = await gate();
  if ("error" in gated) return fail(gated.error);
  const { ctx, accountId } = gated;
  const email = emailSchema.safeParse(formData.get("email"));
  if (!email.success) return fail("Enter a valid email address");
  const role = roleSchema.safeParse(formData.get("role"));
  if (!role.success) return fail("Choose a role");
  if (email.data === ctx.membership.email.toLowerCase()) {
    return fail("You already have access to your own workspaces");
  }
  if (!(await allowInvite(accountId))) {
    return fail("Too many invitations this hour. Try again later.");
  }
  const result = await addTeamMember(accountId, {
    email: email.data,
    role: role.data,
    inviterTid: ctx.user.tid,
  });
  if (!result.ok) {
    return fail(
      {
        planRequired: "The shared team needs a running MSP or Enterprise plan.",
        exists: "That address is already on the team",
        full: "The team is full. Remove someone first.",
      }[result.reason],
    );
  }
  await audit(ctx, "msp_team_member_added", {
    email: email.data,
    role: role.data,
  });
  const mailed = await mailInvite(ctx, email.data, role.data);
  revalidateApp();
  return mailed ? { ok: true } : { ok: true, note: NOT_MAILED };
}

export async function changeTeamRoleAction(
  memberId: string,
  newRole: string,
): Promise<TeamActionResult> {
  const gated = await gate();
  if ("error" in gated) return fail(gated.error);
  const id = idSchema.safeParse(memberId);
  const role = roleSchema.safeParse(newRole);
  if (!id.success || !role.success) return fail("Unknown team member");
  const changed = await changeTeamRole(gated.accountId, id.data, role.data);
  if (!changed) return fail("Team member not found");
  await audit(gated.ctx, "msp_team_member_role_changed", {
    email: changed.email,
    from: changed.from,
    to: role.data,
  });
  revalidateApp();
  return { ok: true };
}

export async function removeTeamMemberAction(
  memberId: string,
): Promise<TeamActionResult> {
  const gated = await gate();
  if ("error" in gated) return fail(gated.error);
  const id = idSchema.safeParse(memberId);
  if (!id.success) return fail("Unknown team member");
  const removed = await removeTeamMember(gated.accountId, id.data);
  if (!removed) return fail("Team member not found");
  await audit(gated.ctx, "msp_team_member_removed", { email: removed.email });
  revalidateApp();
  return { ok: true };
}

export async function resendTeamInviteAction(
  memberId: string,
): Promise<TeamActionResult> {
  const gated = await gate();
  if ("error" in gated) return fail(gated.error);
  const id = idSchema.safeParse(memberId);
  if (!id.success) return fail("Unknown team member");
  if (!(await allowInvite(gated.accountId))) {
    return fail("Too many invitations this hour. Try again later.");
  }
  const member = await renewTeamInvite(gated.accountId, id.data);
  if (!member) return fail("This person has already signed in");
  await audit(gated.ctx, "msp_team_invite_resent", { email: member.email });
  const mailed = await mailInvite(gated.ctx, member.email, member.role);
  revalidateApp();
  return mailed ? { ok: true } : { ok: true, note: NOT_MAILED };
}

/**
 * Any owner of a workspace decides whether the team of the account it is
 * attached to may open it, without needing the account owner.
 */
export async function setTeamAccessAction(
  enabled: boolean,
): Promise<TeamActionResult> {
  const ctx = await apiAccess("owner");
  if (!ctx) return fail("Only a workspace owner can change this.");
  if (ctx.user.isDemo || ctx.tenant.isDemo) {
    return fail("The demo workspace is read-only.");
  }
  if (typeof enabled !== "boolean") return fail("Invalid value");
  await setTeamAccess(ctx.tenant.id, enabled);
  await audit(ctx, "msp_team_access_changed", { enabled });
  revalidateApp();
  return { ok: true };
}
