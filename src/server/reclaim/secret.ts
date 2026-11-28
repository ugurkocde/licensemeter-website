import { secretAad } from "~/server/cryptoCore";

/** AAD of the stored BYO reclaim credential: bound to this workspace and column. */
export const reclaimSecretAad = (tenantId: string) =>
  secretAad(tenantId, "reclaim", "secretEnc");
