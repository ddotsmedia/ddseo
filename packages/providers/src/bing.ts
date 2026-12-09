/** Bing Webmaster API (API-key auth). Returns daily clicks/impressions; an empty or failed call is never zero. */
const BASE = "https://ssl.bing.com/webmaster/api.svc/json";

export interface BingDay { date: string; clicks: number; impressions: number }
export type BingResult = { status: "ok"; days: BingDay[] } | { status: "no_data" | "refused" | "failed"; days: null };

const parseDate = (s: string) => { const m = /\/Date\((-?\d+)/.exec(s); return m ? new Date(Number(m[1])).toISOString().slice(0, 10) : null; };

export async function bingTrafficStats(fetchFn: typeof fetch, apiKey: string, siteUrl: string): Promise<BingResult> {
  if (!apiKey) return { status: "refused", days: null };
  try {
    const res = await fetchFn(`${BASE}/GetRankAndTrafficStats?siteUrl=${encodeURIComponent(siteUrl)}&apikey=${encodeURIComponent(apiKey)}`);
    if (res.status === 401 || res.status === 403) return { status: "refused", days: null };
    if (!res.ok) return { status: "failed", days: null };
    const body = (await res.json()) as { d?: { Date: string; Clicks: number; Impressions: number }[] };
    const days = (body.d ?? []).flatMap((r) => { const date = parseDate(r.Date); return date ? [{ date, clicks: Number(r.Clicks), impressions: Number(r.Impressions) }] : []; });
    return days.length ? { status: "ok", days } : { status: "no_data", days: null };
  } catch {
    return { status: "failed", days: null };
  }
}
