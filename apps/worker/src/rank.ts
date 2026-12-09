import { withTenant, reserveBudget, settleBudget, releaseBudget, BudgetExceededError } from "@ddseo/db";
import { putEvidence, type StorageProvider } from "@ddseo/shared";
import type { SerpItem, SerpProvider, SerpQuery } from "@ddseo/providers";
import type pg from "pg";

/** DataForSEO Google location codes for supported markets (extend as markets are added). */
export const LOCATION_CODES: Record<string, number> = { AE: 2784, SA: 2682, QA: 2634, KW: 2414, BH: 2048, OM: 512, EG: 818, US: 2840, GB: 2826 };

export interface RankDeps {
  serp: SerpProvider;
  storage?: StorageProvider;
  /** Hard cap on provider spend for one run; keywords beyond it are skipped (not recorded as zero). */
  maxUsd?: number;
  depth?: number;
  priority?: "standard" | "live";
  pool?: pg.Pool;
  /** Reserve against the org's monthly budget before each provider call (reservation → settle/release). Off in unit tests without a budget row. */
  useBudget?: boolean;
}

const hostOf = (u: string) => new URL(u).hostname.replace(/^www\./, "");

/** Own-domain rank = best rank_absolute among organic results on the project's host (incl. subdomains). null = not in the top `depth` (status ok), distinct from no data. */
export function ownRank(items: SerpItem[], rootUrl: string): { rank: number; url: string } | null {
  const host = hostOf(rootUrl);
  const hit = items.filter((i) => i.type === "organic" && (i.domain.replace(/^www\./, "") === host || i.domain.endsWith(`.${host}`))).sort((a, b) => a.rank - b.rank)[0];
  return hit ? { rank: hit.rank, url: hit.url } : null;
}

/** One rank-tracking run: SERP per keyword → observation (observed class) + stored SERP evidence. Failed/refused calls record a valueless observation. */
export async function trackRanks(orgId: string, projectId: string, deps: RankDeps): Promise<{ checked: number; skipped: number; spentUsd: number }> {
  const t = <T>(fn: Parameters<typeof withTenant<T>>[1]) => withTenant<T>(orgId, fn, deps.pool);
  const { project, market, keywords } = await t(async (db) => ({
    project: (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0],
    market: (await db.query("SELECT country, lang, device FROM markets WHERE project_id = $1 ORDER BY country LIMIT 1", [projectId])).rows[0] ?? { country: "AE", lang: "en", device: "desktop" },
    keywords: (await db.query("SELECT DISTINCT k.text, k.lang FROM keywords k JOIN keyword_sets s ON s.id = k.keyword_set_id WHERE s.project_id = $1 ORDER BY k.text", [projectId])).rows as { text: string; lang: string }[],
  }));
  if (!project) throw new Error("project not found");
  const location = LOCATION_CODES[market.country];
  if (!location) throw new Error(`no location code for market ${market.country}`);
  const priority = deps.priority ?? "standard", depth = deps.depth ?? 10, cap = deps.maxUsd ?? 1;
  let checked = 0, skipped = 0, spent = 0;
  for (const k of keywords) {
    const q: SerpQuery = { keyword: k.text, locationCode: location, languageCode: k.lang || market.lang, device: market.device, depth };
    if (spent + deps.serp.estimateUsd([q], priority) > cap) { skipped++; continue; }
    let reservation: string | null = null;
    if (deps.useBudget) {
      try { reservation = await reserveBudget(orgId, deps.serp.estimateUsd([q], priority), { pool: deps.pool }); }
      catch (e) { if (e instanceof BudgetExceededError) { skipped += keywords.length - checked - skipped; break; } throw e; }
    }
    let r;
    try { r = await deps.serp.fetch(q, priority); }
    catch (e) { if (reservation) await releaseBudget(orgId, reservation, { pool: deps.pool }); throw e; }
    spent += r.costUsd;
    if (reservation) {
      if (r.costUsd > 0) await settleBudget(orgId, reservation, { provider: "dataforseo", unit: r.endpoint, quantity: 1, costUsd: r.costUsd, chargeRef: r.chargeRef, pool: deps.pool });
      else await releaseBudget(orgId, reservation, { pool: deps.pool });
    }
    let evidenceId: string | null = null;
    if (r.status === "ok" && r.data && deps.storage) {
      const ref = await putEvidence(deps.storage, new TextEncoder().encode(JSON.stringify(r.data)), "application/json", { retainDays: 365 });
      evidenceId = await t(async (db) => (await db.query(
        "INSERT INTO evidence_objects (org_id, storage_key, sha256, content_type, bytes, captured_at, expires_at) VALUES ($1,$2,$3,'application/json',$4,now(),$5) RETURNING id",
        [orgId, ref.key, ref.sha256, ref.bytes, ref.expiresAt])).rows[0].id);
    }
    const own = r.status === "ok" && r.data ? ownRank(r.data, project.root_url) : null;
    const value = r.status === "ok" && r.data ? { rank: own?.rank ?? null, url: own?.url ?? null, depth, items: r.data.filter((i) => i.type !== "organic" || i.rank <= 10).slice(0, 60) } : null;
    await t(async (db) => {
      await db.query(
        `INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, methodology, observed_at, geo, lang, device_or_surface, source_version, status, value, evidence_id)
         VALUES ($1,$2,'keyword_rank',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
        [orgId, projectId, k.text, r.infoClass, r.source, r.method, r.methodology, r.observedAt, market.country, k.lang || market.lang, market.device, r.chargeRef, r.status, value === null ? null : JSON.stringify(value), evidenceId]);
      if (!reservation && r.costUsd > 0 && r.chargeRef) {
        await db.query("INSERT INTO usage_ledger (org_id, provider, unit, quantity, cost_usd, provider_charge_ref) VALUES ($1,'dataforseo',$2,1,$3,$4) ON CONFLICT (provider, provider_charge_ref) DO NOTHING",
          [orgId, r.endpoint, r.costUsd, r.chargeRef]);
      }
    });
    checked++;
  }
  return { checked, skipped, spentUsd: spent };
}
