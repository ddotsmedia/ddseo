import type { FetchFn } from "./google.js";

/**
 * Microsoft Clarity Data Export API (project live insights). One project API token per Clarity project.
 * Limits: 10 requests per project per day, last 1-3 days only, so callers must collect at most once a day.
 * Field names follow Clarity's documented response; verify against a live token before relying on them (see docs/BLOCKERS.md).
 */
export class ClarityError extends Error {
  constructor(public readonly reason: "unauthorized" | "rate_limited" | "bad_response" | "unavailable", message: string) { super(message); this.name = "ClarityError"; }
}

export interface ClarityPage {
  url: string;
  sessions: number | null;
  /** Share of sessions (0..100) that had the behaviour on this page; null = Clarity did not report it (never 0). */
  deadClickPct: number | null; rageClickPct: number | null; quickbackPct: number | null; excessiveScrollPct: number | null; errorClickPct: number | null; scriptErrorPct: number | null;
  avgScrollDepth: number | null; activeSeconds: number | null;
}
export const CLARITY_BASE = "https://www.clarity.ms/export-data/api/v1/project-live-insights";

const METRIC_FIELD: Record<string, keyof ClarityPage> = {
  DeadClickCount: "deadClickPct", RageClickCount: "rageClickPct", QuickbackClick: "quickbackPct", ExcessiveScroll: "excessiveScrollPct", ErrorClickCount: "errorClickPct", ScriptErrorCount: "scriptErrorPct",
};
const num = (v: unknown): number | null => (v === null || v === undefined || v === "" || Number.isNaN(Number(v)) ? null : Number(v));

/** Pure: Clarity's metric-grouped response -> one row per URL. */
export function parseClarityInsights(body: unknown): ClarityPage[] {
  if (!Array.isArray(body)) throw new ClarityError("bad_response", "unexpected Clarity response");
  const pages = new Map<string, ClarityPage>();
  const row = (url: string) => pages.get(url) ?? (pages.set(url, { url, sessions: null, deadClickPct: null, rageClickPct: null, quickbackPct: null, excessiveScrollPct: null, errorClickPct: null, scriptErrorPct: null, avgScrollDepth: null, activeSeconds: null }), pages.get(url)!);
  for (const m of body as { metricName?: string; information?: Record<string, unknown>[] }[]) {
    if (!m || typeof m.metricName !== "string" || !Array.isArray(m.information)) continue;
    for (const info of m.information) {
      const url = typeof info.Url === "string" ? info.Url : typeof info.URL === "string" ? info.URL : null;
      if (!url) continue;
      const r = row(url);
      if (m.metricName === "Traffic") r.sessions = num(info.totalSessionCount) ?? num(info.sessionsCount) ?? r.sessions;
      else if (m.metricName === "ScrollDepth") r.avgScrollDepth = num(info.averageScrollDepth);
      else if (m.metricName === "EngagementTime") r.activeSeconds = num(info.activeTime);
      else if (METRIC_FIELD[m.metricName]) (r[METRIC_FIELD[m.metricName]!] as number | null) = num(info.sessionsWithMetricPercentage);
    }
  }
  return [...pages.values()];
}

export async function clarityLiveInsights(token: string, o: { numOfDays?: 1 | 2 | 3 } = {}, fetchFn: FetchFn = fetch): Promise<ClarityPage[]> {
  const u = new URL(CLARITY_BASE);
  u.searchParams.set("numOfDays", String(o.numOfDays ?? 3)); u.searchParams.set("dimension1", "URL");
  let res: Response;
  try { res = await fetchFn(u.toString(), { headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } }); }
  catch { throw new ClarityError("unavailable", "Clarity could not be reached"); }
  if (res.status === 401 || res.status === 403) throw new ClarityError("unauthorized", "Clarity rejected the API token");
  if (res.status === 429) throw new ClarityError("rate_limited", "Clarity daily request limit reached");
  if (!res.ok) throw new ClarityError("unavailable", `Clarity returned an error`);
  return parseClarityInsights(await res.json().catch(() => { throw new ClarityError("bad_response", "unreadable Clarity response"); }));
}
