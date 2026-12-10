import { classifyPlatform, type PlatformType } from "./platforms.js";
import { journeyStage } from "./geo.js";

/** Content intelligence and off-site presence over stored data. Pure; every output is observed evidence or labelled as a suggestion. */
export const CONTENT_VERSION = "content-intel-v1";
const hostOf = (d: string) => { try { return new URL(/^https?:/i.test(d) ? d : `https://${d}`).hostname.toLowerCase().replace(/^www\./, ""); } catch { return d.toLowerCase().replace(/^www\./, ""); } };

/** Platforms that AI answers and SERPs actually cite for this project, versus the brand's own profile links (sameAs). Observed evidence only: a platform nobody cited is never listed. */
export function offSitePresence(o: { citedDomains: string[][]; serpDomains: string[]; sameAs: string[]; ownHost: string }) {
  const own = hostOf(o.ownHost), mine = o.sameAs.map(hostOf);
  const by = new Map<string, { host: string; type: PlatformType; citedInAnswers: number; serpAppearances: number }>();
  const bump = (d: string, field: "citedInAnswers" | "serpAppearances") => {
    const h = hostOf(d), p = classifyPlatform(h);
    if (!p || h === own) return;
    const row = by.get(h) ?? { host: h, type: p.type, citedInAnswers: 0, serpAppearances: 0 };
    row[field]++; by.set(h, row);
  };
  for (const ds of o.citedDomains) for (const d of new Set(ds)) bump(d, "citedInAnswers");
  for (const d of o.serpDomains) bump(d, "serpAppearances");
  const platforms = [...by.values()].map((r) => ({ ...r, brandHasProfile: mine.some((m) => m === r.host || m.endsWith(`.${r.host}`)) }))
    .sort((a, b) => b.citedInAnswers + b.serpAppearances - (a.citedInAnswers + a.serpAppearances) || a.host.localeCompare(b.host));
  const yt = (h: string) => /(^|\.)(youtube\.com|youtu\.be)$/.test(h);
  return {
    platforms, missing: platforms.filter((p) => !p.brandHasProfile),
    youtube: { inSameAs: mine.some(yt), citedInAnswers: o.citedDomains.filter((ds) => ds.some((d) => yt(hostOf(d)))).length, serpAppearances: o.serpDomains.filter((d) => yt(hostOf(d))).length },
  };
}

/** Does a sameAs profile page agree with the confirmed brand facts? Missing facts are not checked (unknown), never counted as mismatches. */
export function profileConsistency(facts: { name: string; phone?: string; email?: string }, pageText: string) {
  const t = pageText.toLowerCase(), digits = pageText.replace(/\D/g, "");
  const checks: { field: string; ok: boolean }[] = [{ field: "name", ok: t.includes(facts.name.toLowerCase()) }];
  if (facts.phone) { const p = facts.phone.replace(/\D/g, ""); if (p.length >= 7) checks.push({ field: "phone", ok: digits.includes(p) }); }
  if (facts.email) checks.push({ field: "email", ok: t.includes(facts.email.toLowerCase()) });
  return { checks, mismatches: checks.filter((c) => !c.ok).map((c) => c.field) };
}

export interface InventoryPage { url: string; wordCount: number; timeDatetime: string | null; tables: number; authorSignal: boolean; title: string | null }
/** Inventory with freshness: dated pages are fresh within 12 months of `now`; undated pages are unknown, never "stale". */
export function contentInventory(pages: InventoryPage[], inlinks: Map<string, number>, now = new Date()) {
  const cutoff = new Date(now.getTime() - 365 * 86_400_000);
  const fresh: string[] = [], old: string[] = [], undated: string[] = [];
  for (const p of pages) {
    const d = p.timeDatetime ? new Date(p.timeDatetime) : null;
    if (!d || Number.isNaN(d.getTime())) undated.push(p.url); else (d >= cutoff ? fresh : old).push(p.url);
  }
  const lowInlinks = pages.filter((p) => (inlinks.get(p.url) ?? 0) <= 1).map((p) => p.url);
  return { pages: pages.length, totalWords: pages.reduce((a, p) => a + p.wordCount, 0), freshness: { fresh: fresh.length, old: old.length, undated: undated.length, oldUrls: old.slice(0, 25) }, lowInlinkPages: lowInlinks.length, lowInlinkUrls: lowInlinks.slice(0, 25) };
}
export function inlinkCounts(pages: { url: string; outlinks: string[] }[]): Map<string, number> {
  const known = new Set(pages.map((p) => p.url)), c = new Map<string, number>();
  for (const p of pages) for (const o of new Set(p.outlinks)) if (known.has(o) && o !== p.url) c.set(o, (c.get(o) ?? 0) + 1);
  return c;
}

/** Pages that rank for the same searches (a cluster) should link to each other. Suggest-only: every row is a missing link in one direction. */
export function internalLinkQueue(clusters: { keywords: string[]; urls: string[] }[], outlinks: Map<string, Set<string>>, limit = 50) {
  const out: { from: string; to: string; reason: string; cluster: string[] }[] = [];
  for (const c of clusters) {
    const urls = [...new Set(c.urls)].filter((u) => outlinks.has(u));   // only pages we actually crawled
    for (const a of urls) for (const b of urls) if (a !== b && outlinks.has(a) && !outlinks.get(a)!.has(b)) out.push({ from: a, to: b, reason: "Both pages rank for the same searches but the first does not link to the second.", cluster: c.keywords.slice(0, 3) });
  }
  return out.slice(0, limit);
}

export const topicTerms = (title: string) => title.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4);
const TSTOP = new Set("with that this from your have best top guide what when where which about more for the and".split(" "));
/** Terms that at least 3 of the stored top-10 titles share (besides the keyword itself), and whether our page's own title/headings cover them. */
export function topicCoverage(keyword: string, serpTitles: string[], ownText: string) {
  const kw = new Set(topicTerms(keyword)), own = new Set(topicTerms(ownText)), seen = new Map<string, number>();
  for (const t of serpTitles) for (const w of new Set(topicTerms(t))) if (!kw.has(w) && !TSTOP.has(w)) seen.set(w, (seen.get(w) ?? 0) + 1);
  const terms = [...seen].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 15).map(([term, n]) => ({ term, serpTitles: n, covered: own.has(term) }));
  return { terms, coverage: terms.length ? terms.filter((x) => x.covered).length / terms.length : null };
}

/** CTA-intent match per landing page: a page that earns buying-intent searches should show a conversion route. Dominant intent is by impressions. */
export function ctaIntentMatch(rows: { page: string; queries: { query: string; impressions: number }[]; ctaCount: number; formCount: number; contactLink: boolean }[]) {
  return rows.flatMap((r) => {
    const total = r.queries.reduce((a, q) => a + q.impressions, 0);
    if (!total) return [];
    const decision = r.queries.filter((q) => journeyStage(q.query) === "decision").reduce((a, q) => a + q.impressions, 0);
    const hasRoute = r.ctaCount > 0 || r.formCount > 0 || r.contactLink;
    return decision / total >= 0.3 && !hasRoute ? [{ page: r.page, decisionShare: decision / total, impressions: total, issue: "Buying-intent searches reach this page but it shows no call to action, form or contact link." }] : [];
  }).sort((a, b) => b.impressions - a.impressions);
}
