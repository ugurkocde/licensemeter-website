import { expect, it, vi } from "vitest";

import { CONSENT_MISSING_VERIFY_ERROR } from "~/lib/msAuthError";
import { msConnections, syncRuns } from "~/server/db/schema";
import { freshDb, seedTenant, type TestDb } from "~/server/mcp/testHarness";
import {
  CONSENT_RECHECK_INTERVAL_MS,
  eligibleForNightlyConsentCheck,
} from "./consentPause";

let db: TestDb;
vi.mock("~/server/db", () => ({
  get db() {
    return db;
  },
}));

it("excludes only managed consent losses with a run inside the weekly interval", async ({
  onTestFinished,
}) => {
  db = await freshDb();
  onTestFinished(() => db.$client.close());
  const recent = await seedTenant(db, 1);
  const due = await seedTenant(db, 2);
  const healthy = await seedTenant(db, 3);
  const demo = await seedTenant(db, 4, { isDemo: true });
  const now = Date.now();
  const boundary = now - CONSENT_RECHECK_INTERVAL_MS;

  await db.insert(msConnections).values(
    [recent, due, healthy, demo].map((tenant) => ({
      tenantId: tenant.id,
      mode: "managed" as const,
      tid: crypto.randomUUID(),
      lastVerifyError: tenant === healthy ? null : CONSENT_MISSING_VERIFY_ERROR,
    })),
  );
  await db.insert(syncRuns).values([
    {
      tenantId: recent.id,
      status: "failed",
      startedAt: new Date(boundary - 1),
    },
    {
      tenantId: recent.id,
      status: "failed",
      startedAt: new Date(boundary + 1),
    },
    { tenantId: due.id, status: "failed", startedAt: new Date(boundary) },
    { tenantId: healthy.id, status: "success", startedAt: new Date(now) },
    { tenantId: demo.id, status: "failed", startedAt: new Date(now) },
  ]);

  const eligible = await db.query.tenants.findMany({
    where: eligibleForNightlyConsentCheck(now),
    columns: { id: true },
  });

  expect(eligible.map(({ id }) => id).sort()).toEqual([
    due.id,
    healthy.id,
    demo.id,
  ]);
});
