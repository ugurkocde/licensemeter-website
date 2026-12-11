import { eq } from "drizzle-orm";
import { db, type Db } from "~/server/db";
import { withTenant } from "~/server/db/tenant";
import {
  adobeUsers,
  priceBook,
  saasSeats,
  tenantSkus,
} from "~/server/db/schema";
import { groupSaasSeats, licenseSpend } from "./spend";

export async function loadLicenseSpend(tenantId: string, database: Db = db) {
  const [skus, prices, adobe, saas] = await withTenant(
    database,
    tenantId,
    (session) =>
      Promise.all([
        session.query.tenantSkus.findMany({
          where: eq(tenantSkus.tenantId, tenantId),
        }),
        session.query.priceBook.findMany({
          where: eq(priceBook.tenantId, tenantId),
        }),
        session.query.adobeUsers.findMany({
          where: eq(adobeUsers.tenantId, tenantId),
          columns: { products: true, status: true },
        }),
        session.query.saasSeats.findMany({
          where: eq(saasSeats.tenantId, tenantId),
          columns: { provider: true, products: true, status: true },
        }),
      ]),
  );
  return {
    skus,
    prices,
    spend: licenseSpend({ skus, adobe, saas: groupSaasSeats(saas) }, prices),
  };
}
