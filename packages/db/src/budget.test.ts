import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { createOrganisation, withTenant } from "./client.js";
import { BudgetExceededError, previewBudget, releaseBudget, reserveBudget, settleBudget } from "./budget.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;

d("budget reservations", () => {
  const pool = new pg.Pool({ connectionString: url, max: 60 });
  const now = new Date("2026-12-09T10:00:00Z");
  const month = "2026-12-01";
  let org: string;
  const state = () => withTenant(org, async (db) => (await db.query("SELECT cap_units::float AS cap, reserved_units::float AS r, used_units::float AS u FROM budgets WHERE org_id = $1", [org])).rows[0], pool);
  beforeAll(async () => {
    org = await createOrganisation("Budget Org", {}, pool);
    await withTenant(org, (db) => db.query("INSERT INTO budgets (org_id, month, cap_units) VALUES ($1,$2,10)", [org, month]), pool);
  });
  afterAll(() => pool.end());

  it("50 parallel reservations of 0.5 against a cap of 10 let exactly 20 through", async () => {
    const results = await Promise.allSettled(Array.from({ length: 50 }, () => reserveBudget(org, 0.5, { now, pool })));
    const ok = results.filter((r) => r.status === "fulfilled").length;
    const rejected = results.filter((r) => r.status === "rejected" && r.reason instanceof BudgetExceededError).length;
    expect(ok).toBe(20);
    expect(rejected).toBe(30);
    expect((await state()).r).toBeCloseTo(10);
  });

  it("settle moves reserved to used at the actual cost; release frees the rest; settle is idempotent", async () => {
    const [res] = await withTenant(org, async (db) => (await db.query("SELECT id FROM usage_reservations WHERE status = 'reserved' LIMIT 2")).rows, pool);
    const [, res2] = await withTenant(org, async (db) => (await db.query("SELECT id FROM usage_reservations WHERE status = 'reserved' LIMIT 2")).rows, pool);
    await settleBudget(org, res.id, { provider: "dataforseo", unit: "serp_live", quantity: 1, costUsd: 0.2, chargeRef: `c-${res.id}`, now, pool });
    await settleBudget(org, res.id, { provider: "dataforseo", unit: "serp_live", quantity: 1, costUsd: 0.2, chargeRef: `c-${res.id}`, now, pool });
    await releaseBudget(org, res2.id, { now, pool });
    const s = await state();
    expect(s.u).toBeCloseTo(0.2);
    expect(s.r).toBeCloseTo(10 - 0.5 - 0.5);
    expect(await previewBudget(org, 0.8, { now, pool })).toMatchObject({ fits: true });
    expect((await previewBudget(org, 1.0, { now, pool })).fits).toBe(false);
  });

  it("no budget row means nothing may be reserved", async () => {
    const other = await createOrganisation("No Budget", {}, pool);
    await expect(reserveBudget(other, 0.01, { now, pool })).rejects.toBeInstanceOf(BudgetExceededError);
  });
});
