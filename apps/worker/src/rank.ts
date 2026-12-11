import { withTenant, reserveBudget, settleBudget, releaseBudget, BudgetExceededError } from "@ddseo/db";
import { putEvidence, type StorageProvider } from "@ddseo/shared";
import { engineEnabled, rankSubject } from "@ddseo/shared";
import type { SerpEngine, SerpItem, SerpProvider, SerpQuery } from "@ddseo/providers";
import type pg from "pg";

/** DataForSEO Google location codes for supported markets (extend as markets are added). */
export const LOCATION_CODES: Record<string, number> = { AE: 2784, SA: 2682, QA: 2634, KW: 2414, BH: 2048, OM: 512, EG: 818, US: 2840, GB: 2826 };

/** Country names for local (city) SERPs: DataForSEO location_name = "City,Country". */
export const COUNTRY_NAMES: Record<string, string> = { AE: "United Arab Emirates", SA: "Saudi Arabia", QA: "Qatar", KW: "Kuwait", BH: "Bahrain", OM: "Oman", EG: "Egypt", US: "United States", GB: "United Kingdom" };

/** Which keyword sets one run covers. due = scheduled run: "daily" = sets set to daily, "weekly" = daily + weekly sets. No scope = every set (manual run). */
export interface RankScope { setId?: string; engine?: string; due?: "daily" | "weekly" }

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
  /** Environment for the engine flags (default process.env). */
  env?: Record<string, string | undefined>;
}

/** YouTube: you = the set channel name (case-insensitive); best video rank. */
export function ownYoutubeRank(items: SerpItem[], channel: string | null | undefined): { rank: number; url: string } | null {
  if (!channel) return null;
  const hit = items.filter((i) => i.type === "organic" && i.channel?.trim().toLowerCase() === channel.trim().toLowerCase()).sort((a, b) => a.rank - b.rank)[0];
  return hit ? { rank: hit.rank, url: hit.url } : null;
}

const hostOf = (u: string) => new URL(u).hostname.replace(/^www\./, "");

/** Own-domain rank = best rank_absolute among organic results on the project's host (incl. subdomains). null = not in the top `depth` (status ok), distinct from no data. */
export function ownRank(items: SerpItem[], rootUrl: string): { rank: number; url: string } | null {
  const host = hostOf(rootUrl);
  const hit = items.filter((i) => i.type === "organic" && (i.domain.replace(/^www\./, "") === host || i.domain.endsWith(`.${host}`))).sort((a, b) => a.rank - b.rank)[0];
  return hit ? { rank: hit.rank, url: hit.url } : null;
}

/** One rank-tracking run: SERP per keyword → observation (observed class) + stored SERP evidence. Failed/refused calls record a valueless observation. */
export async function trackRanks(orgId: string, projectId: string, deps: RankDeps, scope: RankScope = {}): Promise<{ checked: number; skipped: number; spentUsd: number }> {
  const t = <T>(fn: Parameters<typeof withTenant<T>>[1]) => withTenant<T>(orgId, fn, deps.pool);
  const env = deps.env ?? process.env;
  const { project, market, sets } = await t(async (db) => {
    const cond = ["project_id = $1"]; const args: unknown[] = [projectId];
    if (scope.setId) { args.push(scope.setId); cond.push(`id = $${args.length}`); }
    if (scope.engine) { args.push(scope.engine); cond.push(`engine = $${args.length}`); }
    if (scope.due) cond.push(scope.due === "weekly" ? "schedule IN ('daily','weekly')" : "schedule = 'daily'");
    const setRows = (await db.query(`SELECT id, engine, devices, country, city, depth, youtube_channel FROM keyword_sets WHERE ${cond.join(" AND ")} ORDER BY name`, args)).rows as { id: string; engine: SerpEngine; devices: ("desktop" | "mobile")[]; country: string | null; city: string | null; depth: number; youtube_channel: string | null }[];
    return {
      project: (await db.query("SELECT root_url FROM projects WHERE id = $1", [projectId])).rows[0],
      market: (await db.query("SELECT country, lang FROM markets WHERE project_id = $1 ORDER BY country LIMIT 1", [projectId])).rows[0] ?? { country: "AE", lang: "en" },
      sets: await Promise.all(setRows.map(async (s) => ({ ...s, keywords: (await db.query("SELECT DISTINCT text, lang FROM keywords WHERE keyword_set_id = $1 ORDER BY text", [s.id])).rows as { text: string; lang: string }[] }))),
    };
  });
  if (!project) throw new Error("project not found");
  const priority = deps.priority ?? "standard", cap = deps.maxUsd ?? 1;
  let checked = 0, skipped = 0, spent = 0, halted = false;
  const done = new Set<string>();
  for (const s of sets) {
    const country = s.country ?? market.country, location = LOCATION_CODES[country];
    if (!engineEnabled(s.engine, env) || !location) { skipped += s.keywords.length * s.devices.length; continue; }
    for (const device of s.devices) for (const k of s.keywords) {
      if (halted) { skipped++; continue; }
      const variant = [s.engine, device, country, s.city ?? "", k.lang, k.text].join("|");
      if (done.has(variant)) continue;
      done.add(variant);
      const depth = s.depth ?? deps.depth ?? 10;
      const q: SerpQuery = { keyword: k.text, locationCode: location, languageCode: k.lang || market.lang, device, depth, engine: s.engine, ...(s.city ? { locationName: `${s.city},${COUNTRY_NAMES[country] ?? country}` } : {}) };
      if (spent + deps.serp.estimateUsd([q], priority) > cap) { skipped++; continue; }
      let reservation: string | null = null;
      if (deps.useBudget) {
        try { reservation = await reserveBudget(orgId, deps.serp.estimateUsd([q], priority), { pool: deps.pool }); }
        catch (e) { if (e instanceof BudgetExceededError) { halted = true; skipped++; continue; } throw e; }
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
      const subj = rankSubject({ text: k.text, engine: s.engine, device, country, city: s.city, marketCountry: market.country });
      const own = r.status === "ok" && r.data ? (s.engine === "youtube" ? ownYoutubeRank(r.data, s.youtube_channel) : ownRank(r.data, project.root_url)) : null;
      const value = r.status === "ok" && r.data ? { rank: own?.rank ?? null, url: own?.url ?? null, depth, engine: s.engine, device, country, city: s.city, items: r.data.filter((i) => i.type !== "organic" || i.rank <= 10).slice(0, 60) } : null;
      await t(async (db) => {
        await db.query(
          `INSERT INTO observations (org_id, project_id, subject_type, subject_id, info_class, source, method, methodology, observed_at, geo, lang, device_or_surface, source_version, status, value, evidence_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
          [orgId, projectId, subj.type, subj.id, r.infoClass, r.source, r.method, r.methodology, r.observedAt, country, k.lang || market.lang, device, r.chargeRef, r.status, value === null ? null : JSON.stringify(value), evidenceId]);
        if (!reservation && r.costUsd > 0 && r.chargeRef) {
          await db.query("INSERT INTO usage_ledger (org_id, provider, unit, quantity, cost_usd, provider_charge_ref) VALUES ($1,'dataforseo',$2,1,$3,$4) ON CONFLICT (provider, provider_charge_ref) DO NOTHING",
            [orgId, r.endpoint, r.costUsd, r.chargeRef]);
        }
      });
      checked++;
    }
  }
  return { checked, skipped, spentUsd: spent };
}
