import { apiGet } from "@/lib/api";

export type Cohort = { id: string; name: string; version: number; lang: string; region: string; topic: string | null; schedule: string; prompts: number; aliases: string[]; last_collected: string | null };
export type Rate = { numerator: number; denominator: number; rate: number | null };
export type Series = { method: string; surface: string; mentionRate: Rate; citationRate: Rate; coverage: Rate & { failures: Record<string, number> }; mentionCounts: Record<string, number> };
export type Answer = { id: string; prompt: string; surface: string; method: string; status: string; answer_text: string | null; extraction: { mentionsBrand: boolean } | null; corrected: { mentionsBrand: boolean } | null };

export const pct = (r: Rate) => (r.rate === null ? "—" : `${(r.rate * 100).toFixed(0)}%`);
export const frac = (r: Rate) => `${r.numerator}/${r.denominator}`;

/** Latest version of every cohort with its metrics (and, when asked, its answers). Missing is never zero: an empty list means "not collected yet". */
export async function loadGeo(org: string, project: string, withAnswers = false) {
  const cs = await apiGet<Cohort[]>(`/api/projects/${project}/cohorts`, org);
  if (!cs.ok) return null;
  const latest = cs.data.filter((c, i, a) => a.findIndex((x) => x.name === c.name) === i);
  return Promise.all(latest.map(async (c) => ({
    c,
    m: await apiGet<{ series: Series[] }>(`/api/cohorts/${c.id}/metrics`, org),
    a: withAnswers ? await apiGet<Answer[]>(`/api/cohorts/${c.id}/answers`, org) : null,
  })));
}
