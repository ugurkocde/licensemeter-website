"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { SimpleResult } from "~/app/app/(dash)/reports/executive/actions";
import { apiFeatureAccess, type AccessContext } from "~/server/access";
import { audit } from "~/server/audit";
import { auth } from "~/server/auth";
import { db } from "~/server/db";
import { reportRecipients } from "~/server/db/schema";
import { withTenant } from "~/server/db/tenant";
import { emailEnabled, sendEmail } from "~/server/email";
import { isBlocked } from "~/server/emailLedger";
import { reportMonthKey } from "~/server/emailPeriods";
import { withoutQueryParams } from "~/server/opsError";
import { rateLimitDurable } from "~/server/rateLimit";
import {
  MAX_RECIPIENTS_PER_KIND,
  recipientEmailSchema,
  recipientNameSchema,
  removeRecipient,
  sendRecipientVerification,
  upsertRecipient,
} from "~/server/report/recipients";
import {
  savingsReportAttachment,
  savingsReportMessage,
} from "~/server/report/savingsDelivery";
import { loadSavingsReport } from "~/server/report/savingsReport";

const denied: SimpleResult = {
  ok: false,
  error: "You cannot manage the savings report for this workspace.",
};
const emailUnavailable: SimpleResult = {
  ok: false,
  error: "Email is not configured on this installation.",
};
const reportPath = "/app/reports/savings";
const hour = 60 * 60 * 1000;

async function managementAccess(expectedWorkspace: string) {
  const { ctx } = await apiFeatureAccess("savingsLedger", "admin");
  if (
    ctx?.tenant.id !== expectedWorkspace ||
    ctx.tenant.isDemo ||
    ctx.user.isDemo
  )
    return null;
  return ctx;
}

async function requestVerification(
  ctx: AccessContext,
  email: string,
  name: string | null,
): Promise<SimpleResult> {
  if (!emailEnabled()) return emailUnavailable;
  const id = ctx.tenant.id;
  if (
    !(await rateLimitDurable(`report-recipient:${id}`, 5, 24 * hour, "deny"))
  ) {
    return {
      ok: false,
      error: "Too many confirmation emails today. Try again tomorrow.",
    };
  }
  const requested = await withTenant(db, id, () =>
    upsertRecipient({ tenantId: id, kind: "client", email, name }),
  );
  if (!requested.ok) {
    return {
      ok: false,
      error: `A workspace can have ${MAX_RECIPIENTS_PER_KIND} savings report recipients. Remove one first.`,
    };
  }
  if (requested.token === null) {
    revalidatePath(reportPath);
    return { ok: true, alreadyConfirmed: true };
  }
  if (
    !(await sendRecipientVerification(requested.recipient, requested.token))
  ) {
    return {
      ok: false,
      error: "The confirmation email could not be sent to that address.",
    };
  }
  await audit(ctx, "report_recipient_requested", { kind: "client", email });
  revalidatePath(reportPath);
  return { ok: true };
}

export async function addSavingsRecipient(
  expectedWorkspace: string,
  formData: FormData,
): Promise<SimpleResult> {
  const ctx = await managementAccess(expectedWorkspace);
  if (!ctx) return denied;
  const email = recipientEmailSchema.safeParse(formData.get("email"));
  if (!email.success)
    return { ok: false, error: "Enter a valid email address." };
  const name = recipientNameSchema.safeParse(formData.get("name") ?? "");
  if (!name.success) return { ok: false, error: "The name is too long." };
  return requestVerification(ctx, email.data, name.data);
}

export async function resendSavingsRecipient(
  expectedWorkspace: string,
  recipientId: string,
): Promise<SimpleResult> {
  const ctx = await managementAccess(expectedWorkspace);
  if (!ctx) return denied;
  if (!z.guid().safeParse(recipientId).success)
    return { ok: false, error: "Recipient not found." };
  const row = await withTenant(db, ctx.tenant.id, () =>
    db.query.reportRecipients.findFirst({
      where: and(
        eq(reportRecipients.tenantId, ctx.tenant.id),
        eq(reportRecipients.kind, "client"),
        eq(reportRecipients.id, recipientId),
      ),
    }),
  );
  if (!row) return { ok: false, error: "Recipient not found." };
  if (row.verifiedAt && !row.unsubscribedAt)
    return { ok: false, error: "This address is already confirmed." };
  return requestVerification(ctx, row.email, row.name);
}

export async function removeSavingsRecipient(
  expectedWorkspace: string,
  recipientId: string,
): Promise<SimpleResult> {
  const ctx = await managementAccess(expectedWorkspace);
  if (!ctx) return denied;
  if (!z.guid().safeParse(recipientId).success)
    return { ok: false, error: "Recipient not found." };
  const removed = await withTenant(db, ctx.tenant.id, () =>
    removeRecipient(ctx.tenant.id, "client", recipientId),
  );
  if (!removed) return { ok: false, error: "Recipient not found." };
  await audit(ctx, "report_recipient_removed", {
    kind: removed.kind,
    email: removed.email,
  });
  revalidatePath(reportPath);
  return { ok: true };
}

export async function sendSavingsTest(
  expectedWorkspace: string,
): Promise<SimpleResult> {
  const ctx = await managementAccess(expectedWorkspace);
  if (!ctx) return denied;
  if (!emailEnabled()) return emailUnavailable;
  const user = (await auth())?.user;
  const email = recipientEmailSchema.safeParse(user?.email);
  if (
    user?.emailProven !== true ||
    user.oid !== ctx.user.oid ||
    user.tid !== ctx.user.tid ||
    !email.success
  ) {
    return {
      ok: false,
      error: "Sign in with a verified email address to send a test.",
    };
  }
  if (await isBlocked(ctx.tenant.id, email.data)) {
    return {
      ok: false,
      error: "Your address is blocked for email delivery in this workspace.",
    };
  }
  if (
    !(await rateLimitDurable(
      `savings-report-test:${ctx.tenant.id}`,
      3,
      hour,
      "deny",
    ))
  ) {
    return {
      ok: false,
      error: "This workspace has sent three tests this hour. Try again later.",
    };
  }
  try {
    const report = await loadSavingsReport(
      ctx.tenant,
      reportMonthKey(new Date()),
      ctx.entitlement,
    );
    const attachment = await savingsReportAttachment(report, ctx.tenant);
    if (
      await sendEmail({
        ...savingsReportMessage(report, attachment),
        to: [email.data],
      })
    )
      return { ok: true };
  } catch (error) {
    console.error(
      "[savings-report] test email failed",
      withoutQueryParams(error),
    );
  }
  return { ok: false, error: "The test email could not be sent." };
}
