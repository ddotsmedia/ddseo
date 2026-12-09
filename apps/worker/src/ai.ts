import { withTenant, reserveBudget, settleBudget, releaseBudget, BudgetExceededError } from "@ddseo/db";
import { extractAnswer } from "@ddseo/shared";
import type { AiAnswerProvider, AiAnswerQuery } from "@ddseo/providers";
import type pg from "pg";
import { LOCATION_CODES } from "./rank.js";

export type SurfaceMethod = { surface: AiAnswerQuery["surface"]; method: AiAnswerQuery["method"] };

export interface AiCollectDeps {
  provider: AiAnswerProvider;
  surfaces: SurfaceMethod[];
  useBudget?: boolean;
  maxUsd?: number;
  pool?: pg.Pool;
}

/** One cohort run: every prompt x surface/method → an ai_answers row. Failed collections are stored valueless (never a "no mention"); extraction is generated. */
export async function collectAiAnswers(orgId: string, cohortId: string, deps: AiCollectDeps): Promise<{ planned: number; collected: number; failed: number; skipped: number; spentUsd: number }> {
  const t = <T>(fn: Parameters<typeof withTenant<T>>[1]) => withTenant<T>(orgId, fn, deps.pool);
  const { cohort, prompts, aliases, competitors } = await t(async (db) => {
    const cohort = (await db.query("SELECT id, project_id, version, lang, region FROM prompt_cohorts WHERE id = $1", [cohortId])).rows[0];
    if (!cohort) throw new Error("cohort not found");
    return {
      cohort,
      prompts: (await db.query("SELECT id, text FROM prompts WHERE cohort_id = $1 ORDER BY text", [cohortId])).rows as { id: string; text: string }[],
      aliases: (await db.query("SELECT alias FROM brand_aliases WHERE cohort_id = $1", [cohortId])).rows.map((r) => r.alias as string),
      competitors: (await db.query("SELECT domain FROM competitors WHERE project_id = $1", [cohort.project_id])).rows.map((r) => (r.domain as string).replace(/^www\./, "").split(".")[0]!),
    };
  });
  const location = LOCATION_CODES[cohort.region];
  const cap = deps.maxUsd ?? 1;
  const planned = prompts.length * deps.surfaces.length;
  let collected = 0, failed = 0, skipped = 0, spent = 0;
  outer: for (const p of prompts) for (const s of deps.surfaces) {
    const q: AiAnswerQuery = { prompt: p.text, surface: s.surface, method: s.method, languageCode: cohort.lang, ...(location ? { locationCode: location } : {}) };
    if (spent + deps.provider.estimateUsd([q]) > cap) { skipped++; continue; }
    let reservation: string | null = null;
    if (deps.useBudget) {
      try { reservation = await reserveBudget(orgId, deps.provider.estimateUsd([q]), { pool: deps.pool }); }
      catch (e) { if (e instanceof BudgetExceededError) { skipped = planned - collected - failed; break outer; } throw e; }
    }
    let r;
    try { r = await deps.provider.fetch(q); } catch (e) { if (reservation) await releaseBudget(orgId, reservation, { pool: deps.pool }); throw e; }
    spent += r.costUsd;
    if (reservation) { if (r.costUsd > 0) await settleBudget(orgId, reservation, { provider: "dataforseo", unit: r.endpoint, quantity: 1, costUsd: r.costUsd, chargeRef: r.chargeRef, pool: deps.pool }); else await releaseBudget(orgId, reservation, { pool: deps.pool }); }
    const text = r.status === "ok" ? r.data?.text ?? null : null;
    const ext = text ? extractAnswer(text, r.data!.citations, aliases, competitors) : null;
    // An ok answer whose extraction is empty cannot be scored: store it as failed rather than as a miss.
    const status = r.status === "ok" && !ext ? "failed" : r.status;
    await t((db) => db.query(
      `INSERT INTO ai_answers (org_id, project_id, cohort_id, prompt_id, surface, method, status, cohort_version, observed_at, model, answer_text, citations, extraction, provider_charge_ref)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
      [orgId, cohort.project_id, cohortId, p.id, s.surface, s.method, status, cohort.version, r.observedAt, status === "ok" ? r.data?.model ?? null : null, status === "ok" ? text : null,
        JSON.stringify(status === "ok" ? r.data!.citations : []), status === "ok" ? JSON.stringify(ext) : null, r.chargeRef]));
    if (status === "ok") collected++; else failed++;
  }
  return { planned, collected, failed, skipped, spentUsd: spent };
}
