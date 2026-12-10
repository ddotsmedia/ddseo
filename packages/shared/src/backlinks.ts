import { classifyPlatform, type PlatformType } from "./platforms.js";

/**
 * Backlink analysis over a provider snapshot (estimated class: a provider's crawl, never complete). Pure functions.
 * Profile and platform links are never counted as editorial; nofollow/ugc/sponsored-only domains are not editorial either.
 */
export const BACKLINKS_VERSION = "backlinks-v1";

export interface RefDomain { domain: string; backlinks: number; rank: number | null; dofollow: number; nofollow: number; ugc: number; sponsored: number; firstSeen: string | null; lastSeen: string | null }
export interface LinkRow { domainFrom: string; urlFrom: string; anchor: string | null; rel: string[] }

export type LinkKind = "editorial" | "profile_or_platform" | "nofollow_only" | "sponsored_only" | "ugc_only";
export function classifyRefDomain(d: RefDomain): { kind: LinkKind; platform: PlatformType | null } {
  const platform = classifyPlatform(d.domain)?.type ?? null;
  if (platform) return { kind: "profile_or_platform", platform };
  const total = d.backlinks;
  if (total > 0 && d.sponsored >= total) return { kind: "sponsored_only", platform: null };
  if (total > 0 && d.ugc >= total) return { kind: "ugc_only", platform: null };
  if (total > 0 && d.dofollow === 0) return { kind: "nofollow_only", platform: null };
  return { kind: "editorial", platform: null };
}
export function summariseDomains(ds: RefDomain[]) {
  const by: Record<LinkKind, number> = { editorial: 0, profile_or_platform: 0, nofollow_only: 0, sponsored_only: 0, ugc_only: 0 };
  const platforms: Record<string, number> = {};
  for (const d of ds) { const c = classifyRefDomain(d); by[c.kind]++; if (c.platform) platforms[c.platform] = (platforms[c.platform] ?? 0) + 1; }
  return { referringDomains: ds.length, byKind: by, platforms, editorialShare: ds.length ? by.editorial / ds.length : null };
}

const GENERIC = /^(click here|here|read more|more|link|website|this|this site|this website|source|visit|visit site|learn more|via|check it out|اضغط هنا|هنا|المزيد|اقرأ المزيد)$/i;
export type AnchorKind = "branded" | "exact_match" | "url" | "generic" | "empty" | "other";
export function classifyAnchor(anchor: string | null, brandTokens: string[], keywords: string[]): AnchorKind {
  const a = (anchor ?? "").trim().toLowerCase();
  if (!a) return "empty";
  if (/^(https?:\/\/|www\.)|\.[a-z]{2,}(\/|$)/.test(a)) return "url";
  if (GENERIC.test(a)) return "generic";
  if (brandTokens.some((b) => b && a.includes(b.toLowerCase()))) return "branded";
  if (keywords.some((k) => k && a === k.toLowerCase())) return "exact_match";
  return "other";
}
export function anchorDistribution(rows: LinkRow[], brandTokens: string[], keywords: string[]) {
  const counts: Record<AnchorKind, number> = { branded: 0, exact_match: 0, url: 0, generic: 0, empty: 0, other: 0 };
  for (const r of rows) counts[classifyAnchor(r.anchor, brandTokens, keywords)]++;
  const n = rows.length;
  const exactShare = n ? counts.exact_match / n : null;
  return { links: n, counts, shares: n ? Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, v / n])) : null,
    note: n >= 20 && exactShare !== null && exactShare > 0.3 ? "More than 30% of anchors exactly match a tracked keyword. This pattern can look manufactured; check where these links came from. Information only." : null };
}

export function linkDiff(prev: string[], curr: string[]) {
  const p = new Set(prev), c = new Set(curr);
  return { new: [...c].filter((d) => !p.has(d)).sort(), lost: [...p].filter((d) => !c.has(d)).sort() };
}

/** Domains that link to at least `minCompetitors` of the competitors but not to us, most-shared first. A competitor with no snapshot is left out of the count (unknown, not zero links). */
export function linkGap(own: string[], competitors: Record<string, string[]>, minCompetitors = 2) {
  const mine = new Set(own), seen = new Map<string, string[]>();
  for (const [comp, ds] of Object.entries(competitors)) for (const d of new Set(ds)) if (!mine.has(d)) seen.set(d, [...(seen.get(d) ?? []), comp]);
  return [...seen].filter(([, c]) => c.length >= Math.min(minCompetitors, Object.keys(competitors).length)).map(([domain, c]) => ({ domain, linksToCompetitors: c.sort() }))
    .sort((a, b) => b.linksToCompetitors.length - a.linksToCompetitors.length || a.domain.localeCompare(b.domain));
}

/** Information-only flag: visibility that depends on many third-party, easy-to-create pages. Never a penalty claim. */
export const SITE_REPUTATION_POLICY = "https://developers.google.com/search/docs/essentials/spam-policies#site-reputation-abuse";
export function dependencyRisk(ds: RefDomain[]) {
  if (ds.length < 20) return null;
  const weak = ds.filter((d) => { const k = classifyRefDomain(d); return k.platform === "site_builder" || k.platform === "ugc" || k.kind === "sponsored_only"; }).length;
  const share = weak / ds.length;
  return share > 0.4 ? { share, policyUrl: SITE_REPUTATION_POLICY, note: "Over 40% of referring domains are site-builder, user-generated or sponsored-only pages. Visibility that depends on such pages is fragile. Information only; see Google's site reputation abuse policy." } : null;
}
