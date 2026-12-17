import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import { pendingCheckouts } from "~/server/db/schema";

vi.mock("server-only", () => ({}));
vi.mock("~/server/db", () => ({
  get db() {
    return connection;
  },
}));

const { createOrReuseCheckout, reusableCheckout } =
  await import("./pendingCheckouts");
const product = { plan: "pro", interval: "month" } as const;
const owner = "t_test";
const client = new PGlite();
const connection = drizzle(client);
const url = "https://sandbox.polar.sh/checkout/fixture";

beforeAll(async () => {
  const script = await readFile("scripts/db-add-pending-checkouts.sql", "utf8");
  const addAllowTrial = await readFile(
    "scripts/db-add-pending-checkout-allow-trial.sql",
    "utf8",
  );
  await client.exec(
    "CREATE ROLE licensemeter_app; CREATE ROLE anon; CREATE ROLE authenticated;",
  );
  await client.exec(script);
  await client.exec(script);
  await client.exec(addAllowTrial);
  await client.exec(addAllowTrial);
});

beforeEach(async () => {
  await connection.delete(pendingCheckouts);
});

afterAll(() => client.close());

describe("pending checkouts", () => {
  it.each([
    { minutes: 11, reused: true },
    { minutes: 9, reused: false },
    { minutes: -1, reused: false },
  ])(
    "returns a saved URL with $minutes minutes left only if it clears the margin",
    async ({ minutes, reused }) => {
      await connection.insert(pendingCheckouts).values({
        ownerRef: owner,
        ...product,
        allowTrial: false,
        providerCheckoutId: "saved",
        url,
        expiresAt: new Date(Date.now() + minutes * 60_000),
      });
      expect(await reusableCheckout(owner, product, false)).toBe(
        reused ? url : null,
      );
      expect(
        await reusableCheckout(owner, { ...product, interval: "year" }, false),
      ).toBeNull();
      expect(await reusableCheckout("t_other", product, false)).toBeNull();
      expect(
        await reusableCheckout(owner, { ...product, plan: "msp" }, false),
      ).toBeNull();
    },
  );

  it("only calls the provider once for concurrent first requests", async () => {
    const create = vi.fn(async () => ({
      id: "created",
      url,
      expiresAt: new Date(Date.now() + 3_600_000),
    }));

    const results = await Promise.all([
      createOrReuseCheckout(owner, product, false, create),
      createOrReuseCheckout(owner, product, false, create),
    ]);

    expect(results).toEqual([
      { url, reused: false },
      { url, reused: true },
    ]);
    expect(create).toHaveBeenCalledOnce();
    expect(await reusableCheckout(owner, product, false)).toBe(url);
  });

  it("replaces a stale row for the same owner, plan and interval", async () => {
    await connection.insert(pendingCheckouts).values({
      ownerRef: owner,
      ...product,
      allowTrial: false,
      providerCheckoutId: "old",
      url: "https://sandbox.polar.sh/checkout/old",
      expiresAt: new Date(Date.now() - 1_000),
    });

    expect(
      await createOrReuseCheckout(owner, product, false, async () => ({
        id: "replacement",
        url,
        expiresAt: new Date(Date.now() + 3_600_000),
      })),
    ).toEqual({ url, reused: false });
    expect(await connection.select().from(pendingCheckouts)).toMatchObject([
      { providerCheckoutId: "replacement", url },
    ]);
  });

  it("skips and replaces rows created at or before notBefore", async () => {
    const createdAt = new Date(Date.now() - 60_000);
    await connection.insert(pendingCheckouts).values({
      ownerRef: owner,
      ...product,
      allowTrial: false,
      providerCheckoutId: "pre-trial",
      url: "https://sandbox.polar.sh/checkout/pre-trial",
      expiresAt: new Date(Date.now() + 3_600_000),
      createdAt,
    });

    const earlier = new Date(createdAt.getTime() - 1_000);
    const later = new Date(createdAt.getTime() + 1_000);
    expect(await reusableCheckout(owner, product, false, earlier)).toBe(
      "https://sandbox.polar.sh/checkout/pre-trial",
    );
    expect(await reusableCheckout(owner, product, false, createdAt)).toBeNull();
    expect(await reusableCheckout(owner, product, false, later)).toBeNull();

    const create = vi.fn(async () => ({
      id: "post-trial",
      url,
      expiresAt: new Date(Date.now() + 3_600_000),
    }));
    expect(
      await createOrReuseCheckout(owner, product, false, create, later),
    ).toEqual({
      url,
      reused: false,
    });
    expect(create).toHaveBeenCalledOnce();
    expect(await connection.select().from(pendingCheckouts)).toMatchObject([
      { providerCheckoutId: "post-trial", url },
    ]);
    expect(await reusableCheckout(owner, product, false, later)).toBe(url);
  });

  it("does not reuse a card-trial checkout when allowTrial is false and replaces it", async () => {
    const trialUrl = "https://sandbox.polar.sh/checkout/trial";
    await connection.insert(pendingCheckouts).values({
      ownerRef: owner,
      ...product,
      allowTrial: true,
      providerCheckoutId: "trial-checkout",
      url: trialUrl,
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    expect(await reusableCheckout(owner, product, true)).toBe(trialUrl);
    expect(await reusableCheckout(owner, product, false)).toBeNull();

    const create = vi.fn(async () => ({
      id: "no-trial-checkout",
      url,
      expiresAt: new Date(Date.now() + 3_600_000),
    }));
    expect(await createOrReuseCheckout(owner, product, false, create)).toEqual({
      url,
      reused: false,
    });
    expect(create).toHaveBeenCalledOnce();
    expect(await connection.select().from(pendingCheckouts)).toMatchObject([
      { providerCheckoutId: "no-trial-checkout", url, allowTrial: false },
    ]);
    expect(await reusableCheckout(owner, product, false)).toBe(url);
    expect(await reusableCheckout(owner, product, true)).toBeNull();
  });

  it("never reuses a row cached before the trial setting was stored", async () => {
    await connection.insert(pendingCheckouts).values({
      ownerRef: owner,
      ...product,
      allowTrial: null,
      providerCheckoutId: "legacy",
      url: "https://sandbox.polar.sh/checkout/legacy",
      expiresAt: new Date(Date.now() + 3_600_000),
    });

    expect(await reusableCheckout(owner, product, true)).toBeNull();
    expect(await reusableCheckout(owner, product, false)).toBeNull();
  });

  it("restricts the hosted table to the server application role", async () => {
    const { rows } = await client.query(`
      SELECT relrowsecurity,
        has_table_privilege('licensemeter_app', oid, 'SELECT') AS app_can_read,
        has_table_privilege('anon', oid, 'SELECT') AS anon_can_read,
        has_table_privilege('authenticated', oid, 'SELECT') AS authenticated_can_read
      FROM pg_class WHERE oid = 'public.pending_checkouts'::regclass
    `);
    expect(rows).toEqual([
      {
        relrowsecurity: true,
        app_can_read: true,
        anon_can_read: false,
        authenticated_can_read: false,
      },
    ]);
  });
});
