import type { ProviderResult } from "./index.js";

const OK = 20000;
export const MENTIONS_ENDPOINT = "content_analysis";
export const MENTIONS_EST_USD = 0.05;
export type Sentiment = "positive" | "neutral" | "negative";
export interface Mention { url: string; domain: string; title: string | null; sentiment: Sentiment | null }

/** Pure: DataForSEO Content Analysis item -> mention. Sentiment is the provider's highest connotation; null when it sent none (unknown, not neutral). */
export function normaliseMention(i: Record<string, any>): Mention | null {
  if (typeof i.url !== "string") return null;
  let domain: string | null = null;
  try { domain = new URL(i.url).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; }
  const c = i.content_info?.connotation_types as Record<string, number> | undefined;
  const pick = c ? (["positive", "negative", "neutral"] as const).filter((k) => typeof c[k] === "number").sort((a, b) => c[b]! - c[a]!)[0] : undefined;
  return { url: i.url, domain, title: typeof i.content_info?.title === "string" ? i.content_info.title : typeof i.title === "string" ? i.title : null, sentiment: pick ?? null };
}

/** Pages that mention a brand name, excluding the brand's own domain. A provider estimate (its crawl is incomplete); shapes are fixture-tested (docs/BLOCKERS.md). */
export async function brandMentions(auth: { login: string; password: string }, brand: string, ownDomain: string, o: { limit?: number } = {}, fetchFn: typeof fetch = fetch): Promise<ProviderResult<Mention[]>> {
  const mk = (data: Mention[] | null, status: ProviderResult<Mention[]>["status"], cost = 0, ref: string | null = null): ProviderResult<Mention[]> => ({
    data, status, infoClass: "estimated", source: "dataforseo", endpoint: MENTIONS_ENDPOINT, method: "provider_labs",
    methodology: "DataForSEO Content Analysis: web pages that contain the brand name, with the provider's sentiment model. Coverage is incomplete and sentiment is modelled.", observedAt: new Date(), costUnits: 1, costUsd: cost, chargeRef: ref,
  });
  try {
    const res = await fetchFn("https://api.dataforseo.com/v3/content_analysis/search/live", {
      method: "POST", headers: { authorization: `Basic ${Buffer.from(`${auth.login}:${auth.password}`).toString("base64")}`, "content-type": "application/json" },
      body: JSON.stringify([{ keyword: `"${brand.replace(/"/g, "")}"`, search_mode: "as_is", limit: o.limit ?? 100, filters: [["main_domain", "<>", ownDomain]] }]),
    });
    if (res.status === 401 || res.status === 403) return mk(null, "refused");
    if (!res.ok) return mk(null, "failed");
    const b = (await res.json()) as { status_code: number; tasks?: { id?: string; status_code: number; cost?: number; result?: { items?: Record<string, any>[] }[] | null }[] };
    const t = b.tasks?.[0];
    if (b.status_code !== OK || !t || t.status_code !== OK) return mk(null, "failed", 0, t?.id ?? null);
    const items = (t.result ?? []).flatMap((r) => r.items ?? []).map(normaliseMention).filter((x): x is Mention => !!x && x.domain !== ownDomain);
    return items.length ? mk(items, "ok", t.cost ?? 0, t.id ?? null) : mk(null, "no_data", t.cost ?? 0, t.id ?? null);
  } catch { return mk(null, "failed"); }
}
