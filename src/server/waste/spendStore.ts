import { eq } from "drizzle-orm";
import { db, type Db } from "~/server/db";
import {
  adobeUsers,
  priceBook,
  saasSeats,
  tenantSkus,
} from "~/server/db/schema";
import { groupSaasSeats, licenseSpend } from "./spend";

export async function loadLicenseSpend(tenantId: string, database: Db = db) {
  const [skus, prices, adobe, saas] = await Promise.all([
    database.query.tenantSkus.findMany({
      where: eq(tenantSkus.tenantId, tenantId),
    }),
    database.query.priceBook.findMany({
      where: eq(priceBook.tenantId, tenantId),
    }),
    database.query.adobeUsers.findMany({
      where: eq(adobeUsers.tenantId, tenantId),
      columns: { products: true, status: true },
    }),
    database.query.saasSeats.findMany({
      where: eq(saasSeats.tenantId, tenantId),
      columns: { provider: true, products: true, status: true },
    }),
  ]);
  return {
    skus,
    prices,
    spend: licenseSpend({ skus, adobe, saas: groupSaasSeats(saas) }, prices),
  };
}
