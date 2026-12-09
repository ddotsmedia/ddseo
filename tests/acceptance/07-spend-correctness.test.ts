// Gate 7 — Spend correctness: concurrent jobs cannot bypass reserved budgets; provider usage reconciles; duplicates and retries do not double-charge.
// (Billing webhooks do not exist yet — Stripe is deferred — so "duplicate webhooks" is covered by the same provider-charge-ref idempotency.)
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { BudgetExceededError, createOrganisation, releaseBudget, reserveBudget, settleBudget, withTenant } from "@ddseo/db";
import { gate, url } from "./harness.js";

const month = new Date().toISOString().slice(0, 7) + "-01";
gate("gate 7: spend correctness", () => {
  const pool = new pg.Pool({ connectionString: url, max: 30 });
  afterAll(() => pool.end());
  const mk = async (cap: number) => { const org = await createOrganisation("Spend " + randomUUID().slice(0, 6), {}, pool); await withTenant(org, (db) => db.query("INSERT INTO budgets (org_id, month, cap_units) VALUES ($1,$2,$3)", [org, month, cap]), pool); return org; };
  const state = async (org: string) => (await withTenant(org, async (db) => ({
    b: (await db.query("SELECT cap_units::float cap, reserved_units::float r, used_units::float u FROM budgets WHERE org_id = $1", [org])).rows[0],
    led: (await db.query("SELECT coalesce(sum(cost_usd),0)::float s, count(*)::int n FROM usage_ledger WHERE org_id = $1", [org])).rows[0],
    res: (await db.query("SELECT status, count(*)::int n FROM usage_reservations WHERE org_id = $1 GROUP BY status", [org])).rows,
  }), pool));

  it("concurrent jobs cannot oversell the cap: 60 parallel reservations against a cap of 10 let exactly 20 through, then settle reconciles with the ledger", async () => {
    const org = await mk(10);
    const out = await Promise.allSettled(Array.from({ length: 60 }, () => reserveBudget(org, 0.5, { pool })));
    const ok = out.filter((o): o is PromiseFulfilledResult<string> => o.status === "fulfilled").map((o) => o.value);
    expect(ok).toHaveLength(20);
    expect(out.filter((o) => o.status === "rejected").every((o) => (o as PromiseRejectedResult).reason instanceof BudgetExceededError)).toBe(true);
    let s = await state(org); expect(s.b.r).toBeCloseTo(10); expect(s.b.r + s.b.u).toBeLessThanOrEqual(s.b.cap + 1e-9);
    await Promise.all(ok.map((id, i) => i < 15 ? settleBudget(org, id, { provider: "dataforseo", unit: "serp", quantity: 1, costUsd: 0.4, chargeRef: "c-" + id, pool }) : releaseBudget(org, id, { pool })));
    s = await state(org);
    expect(s.b.r).toBeCloseTo(0);                                  // nothing left reserved
    expect(s.b.u).toBeCloseTo(6); expect(s.led.s).toBeCloseTo(s.b.u); expect(s.led.n).toBe(15);   // usage reconciles with provider charges
  });

  it("duplicates and retries never double-charge: same reservation, same charge ref under a new reservation, and 25 racing duplicates", async () => {
    const org = await mk(50), ref = "dup-" + randomUUID();
    const r1 = await reserveBudget(org, 1, { pool });
    const a = { provider: "dataforseo", unit: "serp", quantity: 1, costUsd: 0.7, chargeRef: ref, pool };
    await settleBudget(org, r1, a); await settleBudget(org, r1, a);                       // duplicate delivery of the same settle
    const r2 = await reserveBudget(org, 1, { pool }); await settleBudget(org, r2, a);     // the retry arrives as a new reservation with the same provider charge
    const races = await Promise.all(Array.from({ length: 25 }, async () => { const r = await reserveBudget(org, 1, { pool }); await settleBudget(org, r, a); }));
    expect(races).toHaveLength(25);
    const s = await state(org);
    expect(s.led).toEqual({ s: 0.7, n: 1 }); expect(s.b.u).toBeCloseTo(0.7); expect(s.b.r).toBeCloseTo(0);
  });

  it("settle never charges more than was reserved, release after settle is a no-op, and no budget row means nothing may be spent", async () => {
    const org = await mk(2);
    const r = await reserveBudget(org, 0.5, { pool });
    await settleBudget(org, r, { provider: "p", unit: "u", quantity: 1, costUsd: 9, chargeRef: "big-" + randomUUID(), pool });
    await releaseBudget(org, r, { pool });
    const s = await state(org); expect(s.b.u).toBeCloseTo(0.5); expect(s.b.r).toBeCloseTo(0);
    const none = await createOrganisation("No budget " + randomUUID().slice(0, 6), {}, pool);
    await expect(reserveBudget(none, 0.01, { pool })).rejects.toBeInstanceOf(BudgetExceededError);
  });
});
