import type pg from "pg";
import { withTenant, getPool } from "./client.js";

export class BudgetExceededError extends Error {
  constructor(public readonly remaining: number, public readonly requested: number) { super(`budget exceeded: ${remaining} remaining, ${requested} requested`); }
}

/** Raised when the platform admin switched a provider off or its monthly cap is reached. Callers treat it like an exhausted budget (provider data is "unavailable", never zero). */
export class ProviderDisabledError extends BudgetExceededError {
  constructor(public readonly provider: string, public readonly why: "off" | "cap") { super(0, 0); this.message = `provider ${provider} is ${why === "off" ? "switched off by the platform admin" : "at its monthly cap"}`; }
}

/** Admin kill switch and monthly USD cap per provider (admin_settings). No row = enabled and uncapped. */
export async function assertProviderAllowed(provider: string, p: pg.Pool, now = new Date()): Promise<void> {
  const rows = (await p.query("SELECT key, value FROM admin_settings WHERE key = ANY($1)", [[`provider_off:${provider}`, `provider_cap:${provider}`]])).rows as { key: string; value: unknown }[];
  if (rows.find((r) => r.key === `provider_off:${provider}`)?.value === true) throw new ProviderDisabledError(provider, "off");
  const cap = Number(rows.find((r) => r.key === `provider_cap:${provider}`)?.value);
  if (Number.isFinite(cap) && cap > 0) {
    const spent = Number((await p.query("SELECT coalesce(sum(cost_usd),0) AS s FROM provider_spend_daily WHERE provider = $1 AND day >= $2::date", [provider, monthStart(now)])).rows[0].s);
    if (spent >= cap) throw new ProviderDisabledError(provider, "cap");
  }
}

const monthStart = (d = new Date()) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-01`;

/** Units are USD of provider spend. The budgets row is locked FOR UPDATE, so parallel reservations can never oversell the cap. */
export async function reserveBudget(orgId: string, units: number, o: { jobId?: string; now?: Date; pool?: pg.Pool; provider?: string } = {}): Promise<string> {
  if (!(units > 0)) throw new Error("units must be positive");
  await assertProviderAllowed(o.provider ?? "dataforseo", o.pool ?? getPool(), o.now);
  return withTenant(orgId, async (db) => {
    const row = (await db.query("SELECT cap_units::float AS cap, reserved_units::float AS reserved, used_units::float AS used FROM budgets WHERE org_id = $1 AND month = $2 FOR UPDATE", [orgId, monthStart(o.now)])).rows[0];
    if (!row) throw new BudgetExceededError(0, units);                         // no budget set = nothing may be spent
    const remaining = row.cap - row.reserved - row.used;
    if (units > remaining + 1e-9) throw new BudgetExceededError(Math.max(0, remaining), units);
    await db.query("UPDATE budgets SET reserved_units = reserved_units + $3 WHERE org_id = $1 AND month = $2", [orgId, monthStart(o.now), units]);
    return (await db.query("INSERT INTO usage_reservations (org_id, job_id, units) VALUES ($1,$2,$3) RETURNING id", [orgId, o.jobId ?? null, units])).rows[0].id as string;
  }, o.pool ?? getPool());
}

/** Settles a reservation with the actual charge (may be less than reserved) and writes the ledger row. Idempotent per provider charge ref. */
export async function settleBudget(orgId: string, reservationId: string, a: { provider: string; unit: string; quantity: number; costUsd: number; chargeRef?: string | null; now?: Date; pool?: pg.Pool }): Promise<void> {
  await withTenant(orgId, async (db) => {
    const r = (await db.query("SELECT units::float AS units, status FROM usage_reservations WHERE id = $1 FOR UPDATE", [reservationId])).rows[0];
    if (!r) throw new Error("reservation not found");
    if (r.status !== "reserved") return;
    // Ledger first: a repeated provider charge ref (retry or duplicate webhook, even under a new reservation) is already paid, so it must not be charged to the budget again.
    const ins = await db.query("INSERT INTO usage_ledger (org_id, reservation_id, provider, unit, quantity, cost_usd, provider_charge_ref) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (provider, provider_charge_ref) DO NOTHING RETURNING id",
      [orgId, reservationId, a.provider, a.unit, a.quantity, a.costUsd, a.chargeRef ?? null]);
    const used = ins.rowCount ? Math.min(a.costUsd, r.units) : 0;
    if (ins.rowCount) await db.query("INSERT INTO provider_spend_daily (day, provider, cost_usd, calls) VALUES (($1::timestamptz AT TIME ZONE 'UTC')::date, $2, $3, 1) ON CONFLICT (day, provider) DO UPDATE SET cost_usd = provider_spend_daily.cost_usd + EXCLUDED.cost_usd, calls = provider_spend_daily.calls + 1", [(a.now ?? new Date()).toISOString(), a.provider, a.costUsd]);
    await db.query("UPDATE budgets SET reserved_units = reserved_units - $3, used_units = used_units + $4 WHERE org_id = $1 AND month = $2", [orgId, monthStart(a.now), r.units, used]);
    await db.query("UPDATE usage_reservations SET status = 'settled' WHERE id = $1", [reservationId]);
  }, a.pool ?? getPool());
}

export async function releaseBudget(orgId: string, reservationId: string, o: { now?: Date; pool?: pg.Pool } = {}): Promise<void> {
  await withTenant(orgId, async (db) => {
    const r = (await db.query("SELECT units::float AS units, status FROM usage_reservations WHERE id = $1 FOR UPDATE", [reservationId])).rows[0];
    if (!r || r.status !== "reserved") return;
    await db.query("UPDATE budgets SET reserved_units = reserved_units - $3 WHERE org_id = $1 AND month = $2", [orgId, monthStart(o.now), r.units]);
    await db.query("UPDATE usage_reservations SET status = 'released' WHERE id = $1", [reservationId]);
  }, o.pool ?? getPool());
}

/** Cost preview before spending: what is left and whether an estimate fits. */
export async function previewBudget(orgId: string, estimateUsd: number, o: { now?: Date; pool?: pg.Pool } = {}): Promise<{ remaining: number; fits: boolean }> {
  const row = (await withTenant(orgId, (db) => db.query("SELECT (cap_units - reserved_units - used_units)::float AS remaining FROM budgets WHERE org_id = $1 AND month = $2", [orgId, monthStart(o.now)]), o.pool ?? getPool())).rows[0];
  const remaining = row?.remaining ?? 0;
  return { remaining, fits: estimateUsd <= remaining + 1e-9 };
}
