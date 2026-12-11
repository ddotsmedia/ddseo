import type { ProviderResult } from "./index.js";

const BASE = "https://api.dataforseo.com/v3";
const OK = 20000;
type Fetch = typeof fetch;
export interface DfsAuth { login: string; password: string }
const hdr = (a: DfsAuth) => ({ authorization: `Basic ${Buffer.from(`${a.login}:${a.password}`).toString("base64")}`, "content-type": "application/json" });

export async function call<T>(f: Fetch, a: DfsAuth, path: string, body: unknown, parse: (result: any) => T | null, endpoint: string, infoClass: ProviderResult<T>["infoClass"], methodology: string | null): Promise<ProviderResult<T>> {
  const mk = (data: T | null, status: ProviderResult<T>["status"], cost = 0, ref: string | null = null): ProviderResult<T> =>
    ({ data, status, infoClass, source: "dataforseo", endpoint, method: "provider_labs", methodology, observedAt: new Date(), costUnits: 1, costUsd: cost, chargeRef: ref });
  try {
    const res = await f(`${BASE}${path}`, { method: "POST", headers: hdr(a), body: JSON.stringify(body) });
    if (res.status === 401 || res.status === 403) return mk(null, "refused");
    if (!res.ok) return mk(null, "failed");
    const b = (await res.json()) as { status_code: number; tasks?: { id?: string; status_code: number; cost?: number; result?: unknown[] | null }[] };
    const t = b.tasks?.[0];
    if (b.status_code !== OK || !t || t.status_code !== OK) return mk(null, "failed", 0, t?.id ?? null);
    const data = parse(t.result?.[0]);
    return data === null ? mk(null, "no_data", t.cost ?? 0, t.id ?? null) : mk(data, "ok", t.cost ?? 0, t.id ?? null);
  } catch { return mk(null, "failed"); }
}

export interface QuestionIdea { question: string; searchVolume: number | null }
const QUESTION = /^(how|what|why|when|where|who|which|is|are|can|does|do|should|will|ما|ماذا|كيف|لماذا|متى|أين|هل|من)(?:\s|$)/i;

/** Labs keyword suggestions filtered to questions. Volume is the provider's estimate; a missing volume is null, never 0. */
export function labsQuestions(f: Fetch, a: DfsAuth, q: { seed: string; locationCode: number; languageCode: string; limit?: number }) {
  return call<QuestionIdea[]>(f, a, "/dataforseo_labs/google/keyword_suggestions/live", [{ keyword: q.seed, location_code: q.locationCode, language_code: q.languageCode, limit: q.limit ?? 100 }],
    (r) => {
      const out = ((r?.items ?? []) as { keyword_data?: { keyword?: string; keyword_info?: { search_volume?: number | null } } }[])
        .flatMap((i) => { const k = i.keyword_data?.keyword; return k && QUESTION.test(k) ? [{ question: k, searchVolume: typeof i.keyword_data?.keyword_info?.search_volume === "number" ? i.keyword_data.keyword_info.search_volume : null }] : []; });
      return out.length ? out : null;
    }, "labs_keyword_suggestions", "estimated", "DataForSEO Labs keyword suggestions filtered to question words; search volume is a provider estimate");
}

export interface TrendPoint { from: string; to: string; value: number | null }

/** Google Trends relative interest (0-100 index, not volume). Gaps stay null. Estimated class by contract. */
export function trendsExplore(f: Fetch, a: DfsAuth, q: { keyword: string; locationCode: number; languageCode: string; dateFrom: string; dateTo: string }) {
  return call<TrendPoint[]>(f, a, "/keywords_data/google_trends/explore/live", [{ keywords: [q.keyword], location_code: q.locationCode, language_code: q.languageCode, date_from: q.dateFrom, date_to: q.dateTo, type: "web" }],
    (r) => {
      const g = ((r?.items ?? []) as { type: string; data?: { date_from: string; date_to: string; values?: (number | null)[] }[] }[]).find((i) => i.type === "google_trends_graph");
      const pts = (g?.data ?? []).map((p) => ({ from: p.date_from, to: p.date_to, value: typeof p.values?.[0] === "number" ? p.values[0] : null }));
      return pts.length ? pts : null;
    }, "google_trends", "estimated", "Google Trends relative interest index (0-100) from DataForSEO; not search volume");
}
