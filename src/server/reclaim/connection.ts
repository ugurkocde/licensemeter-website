import { eq } from "drizzle-orm";

import { decryptSecret } from "~/server/crypto";
import { reclaimSecretAad } from "./secret";
import { db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import { reclaimConnections } from "~/server/db/schema";
import type { ReclaimCredential } from "./graph";

export type ReclaimConnectionRow = typeof reclaimConnections.$inferSelect;

export { reclaimSecretAad };

export const loadReclaimConnection = async (
  tenantId: string,
): Promise<ReclaimConnectionRow | null> =>
  (await withTenant(db, tenantId, (session) =>
    session.query.reclaimConnections.findFirst({
      where: eq(reclaimConnections.tenantId, tenantId),
    }),
  )) ?? null;

/**
 * Whether the workspace can write licenses right now: consent proven, and for
 * the tenant that is still connected to the workspace.
 */
export const reclaimReady = (
  connection: ReclaimConnectionRow | null,
  workspaceTid: string | null,
): connection is ReclaimConnectionRow & { consentedAt: Date } =>
  Boolean(
    connection?.consentedAt &&
    !BLOCKING_ERRORS.has(connection.lastVerifyError ?? "") &&
    connection.tid.toLowerCase() === workspaceTid?.toLowerCase(),
  );

/**
 * A recorded verification failure that means the app must not write until
 * verified again. "unavailable" (Microsoft unreachable) is transient.
 */
const BLOCKING_ERRORS = new Set([
  "consent",
  "credential",
  "wrong_tenant",
  "extra",
  "directory_role",
]);

/** The reclaim credential of a connection row, decrypting a BYO secret. */
export function reclaimCredentialOf(
  connection: ReclaimConnectionRow,
): ReclaimCredential {
  if (connection.mode === "managed")
    return { mode: "managed", tid: connection.tid };
  if (!connection.appClientId || !connection.secretEnc || !connection.credType)
    throw new Error("Incomplete BYO reclaim connection");
  const material = decryptSecret(
    connection.secretEnc,
    reclaimSecretAad(connection.tenantId),
  );
  if (connection.credType === "secret")
    return {
      mode: "byo",
      credType: "secret",
      tid: connection.tid,
      clientId: connection.appClientId,
      secret: material,
    };
  if (!connection.certThumbprint)
    throw new Error("BYO reclaim certificate is missing its thumbprint");
  return {
    mode: "byo",
    credType: "cert",
    tid: connection.tid,
    clientId: connection.appClientId,
    privateKey: material,
    thumbprint: connection.certThumbprint,
  };
}
