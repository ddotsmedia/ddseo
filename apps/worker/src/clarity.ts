import { withTenant, type Db } from "@ddseo/db";
import { ClarityError, clarityLiveInsights, openTokens, type FetchFn } from "@ddseo/providers";
import type pg from "pg";
import { insertObservations, type CollectResult, type NewObs } from "./collect.js";

export interface ClarityDeps { key: Buffer; fetchFn?: FetchFn; pool?: pg.Pool; now?: () => Date }
const BASE = { infoClass: "connected" as const, source: "clarity", method: "connector_api" as const, sourceVersion: "clarity-live-insights-v1" };

/** One Clarity pull (last 3 days, per URL). Clarity allows 10 requests per project per day, so this runs at most once a day per connector (the API enforces it). Failures are recorded as "unavailable", never as zeros. */
export async function collectClarity(orgId: string, connectorId: string, deps: ClarityDeps): Promise<CollectResult> {
  const t = <T>(fn: (db: Db) => Promise<T>) => withTenant(orgId, fn, deps.pool);
  const conn = (await t((db) => db.query<{ project_id: string; status: string; token_ciphertext: Buffer | null }>("SELECT project_id, status, token_ciphertext FROM connectors WHERE id = $1 AND provider = 'clarity'", [connectorId]))).rows[0];
  if (!conn) throw new Error(`connector ${connectorId} not found for org`);
  const now = (deps.now ?? (() => new Date()))();
  const observedAt = new Date(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  const record = async (rows: NewObs[]) => (await t((db) => insertObservations(db, orgId, rows)));
  const fail = async (status: CollectResult["status"], error: string, dbStatus?: string) => {
    const r = await record([{ ...BASE, projectId: conn.project_id, subjectType: "clarity_project", subjectId: connectorId, observedAt, status: "unavailable", value: null }]);
    await t((db) => db.query("UPDATE connectors SET last_error = $2, status = coalesce($3, status) WHERE id = $1", [connectorId, error, dbStatus ?? null]));
    return { connectorId, observations: r.inserted, skipped: r.skipped, status };
  };
  if (!conn.token_ciphertext || conn.status === "revoked") return fail("unavailable", "no token");
  const token = openTokens(conn.token_ciphertext, deps.key, connectorId).accessToken;
  try {
    const pages = await clarityLiveInsights(token, { numOfDays: 3 }, deps.fetchFn ?? fetch);
    const rows: NewObs[] = pages.length === 0
      ? [{ ...BASE, projectId: conn.project_id, subjectType: "clarity_project", subjectId: connectorId, observedAt, status: "no_data", value: null }]
      : pages.map((p) => ({ ...BASE, projectId: conn.project_id, subjectType: "clarity_page", subjectId: p.url, observedAt, status: "ok" as const, value: { ...p, window_days: 3 } }));
    const r = await record(rows);
    await t((db) => db.query("UPDATE connectors SET last_ok_at = now(), last_error = NULL, status = 'connected' WHERE id = $1", [connectorId]));
    return { connectorId, observations: r.inserted, skipped: r.skipped, status: "ok" };
  } catch (e) {
    if (e instanceof ClarityError) return fail(e.reason === "unauthorized" ? "needs_reauth" : "unavailable", e.reason, e.reason === "unauthorized" ? "needs_reauth" : undefined);
    throw e;
  }
}
