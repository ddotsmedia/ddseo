import type { ProviderResult } from "./index.js";

const OK = 20000;
export interface AiVolume { keyword: string; aiSearchVolume: number | null }
export const AI_VOLUME_ENDPOINT = "ai_keyword_volume";
export const AI_VOLUME_EST_USD = 0.05;

/**
 * DataForSEO AI Optimization keyword data (how often a keyword is asked of AI assistants). It is a provider ESTIMATE, labelled with its methodology.
 * A keyword the provider returns without a volume is null (unknown), never 0. Response shape follows the documented format; confirm against a live account (docs/BLOCKERS.md).
 */
export async function aiKeywordVolume(auth: { login: string; password: string }, keywords: string[], o: { locationCode: number; languageName: string }, fetchFn: typeof fetch = fetch): Promise<ProviderResult<AiVolume[]>> {
  const mk = (data: AiVolume[] | null, status: ProviderResult<AiVolume[]>["status"], cost = 0, ref: string | null = null): ProviderResult<AiVolume[]> => ({
    data, status, infoClass: "estimated", source: "dataforseo", endpoint: AI_VOLUME_ENDPOINT, method: "provider_labs",
    methodology: "DataForSEO AI Optimization keyword data: estimated monthly AI-assistant searches, modelled by the provider (not measured by DDSEO).", observedAt: new Date(), costUnits: 1, costUsd: cost, chargeRef: ref,
  });
  if (keywords.length === 0) return mk(null, "no_data");
  try {
    const res = await fetchFn("https://api.dataforseo.com/v3/ai_optimization/ai_keyword_data/keywords_search_volume/live", {
      method: "POST", headers: { authorization: `Basic ${Buffer.from(`${auth.login}:${auth.password}`).toString("base64")}`, "content-type": "application/json" },
      body: JSON.stringify([{ keywords: keywords.slice(0, 1000), location_code: o.locationCode, language_name: o.languageName }]),
    });
    if (res.status === 401 || res.status === 403) return mk(null, "refused");
    if (!res.ok) return mk(null, "failed");
    const b = (await res.json()) as { status_code: number; tasks?: { id?: string; status_code: number; cost?: number; result?: { items?: { keyword?: string; ai_search_volume?: number | null }[] }[] | null }[] };
    const t = b.tasks?.[0];
    if (b.status_code !== OK || !t || t.status_code !== OK) return mk(null, "failed", 0, t?.id ?? null);
    const items = (t.result ?? []).flatMap((r) => r.items ?? []).filter((i) => typeof i.keyword === "string");
    const byKw = new Map(items.map((i) => [i.keyword!.toLowerCase(), typeof i.ai_search_volume === "number" ? i.ai_search_volume : null]));
    const data = keywords.map((k) => ({ keyword: k, aiSearchVolume: byKw.get(k.toLowerCase()) ?? null }));
    return data.some((d) => d.aiSearchVolume !== null) ? mk(data, "ok", t.cost ?? 0, t.id ?? null) : mk(null, "no_data", t.cost ?? 0, t.id ?? null);
  } catch { return mk(null, "failed"); }
}
