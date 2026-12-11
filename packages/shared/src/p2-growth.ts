// Post-launch P2 (plan 2T): opportunity sizing, competitor watch, search-update markers. Pure helpers.

// ---------------------------------------------------------------- Opportunity sizing
export const OPPORTUNITY_VERSION = "ctr-curve-v1";
export const OPPORTUNITY_METHODOLOGY = {
  en: "Estimated, not measured. Extra clicks = monthly demand x (CTR at the target position - CTR at today's position). CTR comes from one average organic curve (position 1 about 28%, 3 about 11%, 10 about 2.4%), so real results move with brand strength, SERP features, AI answers and device. Demand is Search Console impressions when connected (scaled to a month), otherwise the keyword's monthly search volume. Shown as a range: landing at position 3 (low) to position 1 (high).",
  ar: "تقدير وليس قياسًا. النقرات الإضافية = الطلب الشهري × (نسبة النقر عند الترتيب المستهدف - نسبة النقر عند الترتيب الحالي). تأتي النسب من منحنى متوسط واحد للنتائج العضوية (الترتيب 1 نحو 28% والثالث نحو 11% والعاشر نحو 2.4%)، فتتغير النتائج الفعلية بقوة العلامة وميزات الصفحة وإجابات الذكاء الاصطناعي والجهاز. الطلب هو ظهور Search Console (محوّلًا إلى شهر) عند الربط، وإلا فحجم البحث الشهري للكلمة. يُعرض كنطاق: الوصول للترتيب 3 (الأدنى) إلى الترتيب 1 (الأعلى).",
};
const CTR_TOP10 = [0.28, 0.157, 0.11, 0.08, 0.062, 0.049, 0.04, 0.032, 0.027, 0.024];
export function ctrAt(position: number): number {
  if (!(position >= 1) || !Number.isFinite(position)) return 0;
  const p = Math.round(position);
  if (p <= 10) return CTR_TOP10[p - 1]!;
  if (p <= 20) return 0.017 - ((p - 11) * (0.017 - 0.005)) / 9;   // page 2 fades from 1.7% to 0.5%
  return p <= 50 ? 0.003 : 0.001;
}
export interface OppInput { keyword: string; position: number | null; impressions?: number | null; windowDays?: number; volume?: number | null; url?: string | null }
export interface OppRow { keyword: string; position: number; demand: number; basis: "search_console" | "search_volume"; extraClicksLow: number; extraClicksHigh: number; url: string | null; info_class: "estimated" }
/** Keywords below position 3 with known demand. Unknown position or demand rows are skipped, never treated as 0. Sorted by the middle of the range. */
export function rankOpportunities(rows: OppInput[]): OppRow[] {
  const out: OppRow[] = [];
  for (const r of rows) {
    if (r.position === null || r.position === undefined || !(r.position > 3) || r.position > 50) continue;
    let demand: number | null = null, basis: OppRow["basis"] = "search_volume";
    if (typeof r.impressions === "number" && r.impressions > 0) { demand = r.impressions * (30 / (r.windowDays && r.windowDays > 0 ? r.windowDays : 28)); basis = "search_console"; }
    else if (typeof r.volume === "number" && r.volume > 0) demand = r.volume;
    if (demand === null) continue;
    const now = ctrAt(r.position), low = Math.max(0, demand * (ctrAt(3) - now)), high = Math.max(low, demand * (ctrAt(1) - now));
    out.push({ keyword: r.keyword, position: Math.round(r.position), demand: Math.round(demand), basis, extraClicksLow: Math.round(low), extraClicksHigh: Math.round(high), url: r.url ?? null, info_class: "estimated" });
  }
  return out.sort((a, b) => (b.extraClicksLow + b.extraClicksHigh) - (a.extraClicksLow + a.extraClicksHigh) || a.keyword.localeCompare(b.keyword));
}
/** Priority points (0..100) for an action created from an opportunity, so the board sorts by opportunity. Log-scaled so one huge keyword does not flatten the rest. */
export const opportunityPriority = (extraClicksMid: number) => Math.max(1, Math.min(100, Math.round(Math.log10(1 + Math.max(0, extraClicksMid)) * 25)));

// ---------------------------------------------------------------- Competitor watch
export const newUrls = (known: Set<string>, current: string[]) => [...new Set(current)].filter((u) => !known.has(u)).sort();
export interface CompetitorPos { domain: string; rank: number }
export interface RankJump { keyword: string; domain: string; from: number | null; to: number | null; kind: "entered_top3" | "entered_top10" | "dropped_out" | "jump_up" | "jump_down" }
/** Competitor movement for one keyword between two checks. Only measured positions: a competitor missing from the result list is "not in the checked results", reported as dropped_out only when it was in the top 10 before. */
export function competitorRankJumps(keyword: string, prev: CompetitorPos[], cur: CompetitorPos[], domains: string[], minMove = 3): RankJump[] {
  const out: RankJump[] = [];
  for (const d of domains) {
    const a = prev.filter((x) => x.domain === d).sort((x, y) => x.rank - y.rank)[0]?.rank ?? null, b = cur.filter((x) => x.domain === d).sort((x, y) => x.rank - y.rank)[0]?.rank ?? null;
    if (a === b) continue;
    if (b !== null && b <= 3 && (a === null || a > 3)) out.push({ keyword, domain: d, from: a, to: b, kind: "entered_top3" });
    else if (b !== null && b <= 10 && (a === null || a > 10)) out.push({ keyword, domain: d, from: a, to: b, kind: "entered_top10" });
    else if (b === null && a !== null && a <= 10) out.push({ keyword, domain: d, from: a, to: null, kind: "dropped_out" });
    else if (a !== null && b !== null && a - b >= minMove) out.push({ keyword, domain: d, from: a, to: b, kind: "jump_up" });
    else if (a !== null && b !== null && b - a >= minMove) out.push({ keyword, domain: d, from: a, to: b, kind: "jump_down" });
  }
  return out;
}
export interface CitedAiAnswer { promptId: string; surface: string; citedDomains: string[]; observedAt: Date | string }
/** New AI citations for competitors: (domain, prompt, assistant) pairs cited in the current window that were not cited in the previous one. */
export function newCompetitorCitations(prev: CitedAiAnswer[], cur: CitedAiAnswer[], domains: string[]) {
  const key = (d: string, a: CitedAiAnswer) => `${d}|${a.promptId}|${a.surface}`, seen = new Set<string>();
  for (const a of prev) for (const c of a.citedDomains) if (domains.includes(c)) seen.add(key(c, a));
  const found = new Map<string, { domain: string; surface: string; promptId: string }>();
  for (const a of cur) for (const c of a.citedDomains) if (domains.includes(c) && !seen.has(key(c, a))) found.set(key(c, a), { domain: c, surface: a.surface, promptId: a.promptId });
  const byDomain = new Map<string, { domain: string; count: number; surfaces: string[] }>();
  for (const f of found.values()) { const e = byDomain.get(f.domain) ?? { domain: f.domain, count: 0, surfaces: [] }; e.count++; if (!e.surfaces.includes(f.surface)) e.surfaces.push(f.surface); byDomain.set(f.domain, e); }
  return [...byDomain.values()].sort((a, b) => b.count - a.count || a.domain.localeCompare(b.domain));
}
export interface CompetitorWatchDigest { newPages: { domain: string; count: number; sample: string[] }[]; rankJumps: RankJump[]; citations: { domain: string; count: number; surfaces: string[] }[] }
export function competitorDigestText(d: CompetitorWatchDigest, lang: "en" | "ar"): string[] {
  const L: string[] = [];
  for (const p of d.newPages) L.push(lang === "ar" ? `${p.domain}: ${p.count} صفحة جديدة (مثل ${p.sample[0] ?? ""})` : `${p.domain} published ${p.count} new page(s) (for example ${p.sample[0] ?? ""})`);
  for (const j of d.rankJumps.slice(0, 5)) L.push(lang === "ar" ? `${j.domain} في "${j.keyword}": من ${j.from ?? "خارج النتائج"} إلى ${j.to ?? "خارج النتائج"}` : `${j.domain} for "${j.keyword}": ${j.from ?? "not in results"} -> ${j.to ?? "not in results"}`);
  for (const c of d.citations) L.push(lang === "ar" ? `${c.domain} ظهر كمصدر جديد في ${c.count} إجابة (${c.surfaces.join("، ")})` : `${c.domain} is cited in ${c.count} new AI answer(s) (${c.surfaces.join(", ")})`);
  return L;
}

// ---------------------------------------------------------------- Search update timeline
export interface SearchUpdate { starts_on: string; name: string; kind: string; url?: string | null; notes?: string | null }
export const updatesInRange = (all: SearchUpdate[], from: string, to: string) => all.filter((u) => u.starts_on >= from && u.starts_on <= to).sort((a, b) => a.starts_on.localeCompare(b.starts_on));
/** The update (if any) that started within `days` before a date: used to caption a drop or jump. */
export function updateNear(all: SearchUpdate[], isoDate: string, days = 14): SearchUpdate | null {
  const t = Date.parse(isoDate); if (!Number.isFinite(t)) return null;
  return all.filter((u) => { const s = Date.parse(u.starts_on); return s <= t && t - s <= days * 86_400_000; }).sort((a, b) => b.starts_on.localeCompare(a.starts_on))[0] ?? null;
}
