import { classifyPlatform, type PlatformType } from "./platforms.js";
import { domainOf, normalizeText } from "./extraction.js";

// ---------- 'best X for Y' prompt templates per market (AR/EN) ----------
export interface PromptTemplateInput { category: string; audience: string; city?: string; lang: "en" | "ar" }

const TEMPLATES = {
  en: ["best {category} for {audience}", "top {category} companies for {audience}{in_city}", "who offers the best {category} for {audience}{in_city}?", "{category} for {audience}: which provider should I choose{in_city}?", "how do I choose a {category} for {audience}?"],
  ar: ["أفضل {category} لـ{audience}", "أفضل شركات {category} لـ{audience}{in_city}", "من يقدم أفضل {category} لـ{audience}{in_city}؟", "{category} لـ{audience}: أي مزود أختار{in_city}؟", "كيف أختار {category} لـ{audience}؟"],
} as const;

/** Deterministic prompt list for a category/audience. Marked origin 'generated' by callers; analysts edit before use. */
export function bestForPrompts(i: PromptTemplateInput): string[] {
  const inCity = i.city ? (i.lang === "ar" ? ` في ${i.city}` : ` in ${i.city}`) : "";
  return TEMPLATES[i.lang].map((t) => t.replace("{category}", i.category).replace("{audience}", i.audience).replace("{in_city}", inCity).replace(/\s+/g, " ").trim());
}

// ---------- AI citation source map + citation gap ----------
export interface CitedAnswer { prompt: string; citedDomains: string[] }

/** Cited domains grouped by registry type (own / competitor / platform type / other) with answer counts. Each domain counts once per answer. */
export function citationSourceMap(answers: CitedAnswer[], own: string, competitors: string[]) {
  const groups: Record<string, Map<string, number>> = {};
  const add = (g: string, d: string) => { (groups[g] ??= new Map()).set(d, (groups[g]!.get(d) ?? 0) + 1); };
  const same = (d: string, h: string) => d === h || d.endsWith(`.${h}`);
  for (const a of answers) for (const d of new Set(a.citedDomains.map((x) => domainOf(x)).filter((x): x is string => !!x))) {
    if (same(d, own)) add("owned", d);
    else if (competitors.some((c) => same(d, c))) add("competitor", d);
    else add(classifyPlatform(d)?.type ?? "other", d);
  }
  return Object.fromEntries(Object.entries(groups).map(([g, m]) => [g, [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([domain, answers]) => ({ domain, answers }))]));
}

/** Prompts where competitors are cited but the own site is not (a gap), with who is cited. Prompts with no citations at all are not gaps. */
export function citationGaps(answers: CitedAnswer[], own: string, competitors: string[]): { prompt: string; citedCompetitors: string[] }[] {
  const same = (d: string, h: string) => d === h || d.endsWith(`.${h}`);
  return answers.flatMap((a) => {
    const ds = a.citedDomains.map((x) => domainOf(x)).filter((x): x is string => !!x);
    const comp = [...new Set(ds.filter((d) => competitors.some((c) => same(d, c))))].sort();
    return comp.length && !ds.some((d) => same(d, own)) ? [{ prompt: a.prompt, citedCompetitors: comp }] : [];
  });
}

// ---------- buyer-journey coverage matrix ----------
export type JourneyStage = "awareness" | "consideration" | "decision";
const STAGE_PATTERNS: [JourneyStage, RegExp][] = [
  ["decision", /(\bpricing\b|\bcost\b|\bprice\b|\bquote\b|\bhire\b|\bbook\b|\bbuy\b|\bvs\.?\b|\balternatives?\b|سعر|تكلفة|احجز|بدائل|مقارنة)/i],
  ["consideration", /(\bbest\b|\btop\b|\bcompare\b|\breviews?\b|\bwhich\b|\bhow to choose\b|\bhow do i choose\b|أفضل|مراجعات|كيف أختار|أي)/i],
];
export function journeyStage(prompt: string): JourneyStage {
  for (const [s, re] of STAGE_PATTERNS) if (re.test(prompt)) return s;
  return "awareness";
}

/** Coverage per stage: answers that mention the brand / answers collected, with prompt counts. A stage without answers reports denominator 0 (unknown), never 0%. */
export function journeyMatrix(rows: { prompt: string; mentionsBrand: boolean }[]) {
  const out: Record<JourneyStage, { prompts: number; mentioned: number; answers: number }> = { awareness: { prompts: 0, mentioned: 0, answers: 0 }, consideration: { prompts: 0, mentioned: 0, answers: 0 }, decision: { prompts: 0, mentioned: 0, answers: 0 } };
  const seen = new Set<string>();
  for (const r of rows) { const s = journeyStage(r.prompt); out[s].answers++; if (r.mentionsBrand) out[s].mentioned++; if (!seen.has(r.prompt)) { seen.add(r.prompt); out[s].prompts++; } }
  return out;
}

// ---------- brand facts: accuracy check + publisher ----------
export interface BrandFacts { name: string; url: string; services: string[]; locations: string[]; phone?: string; email?: string; hours?: string; priceFrom?: { amount: number; currency: string }; sameAs: string[] }
export interface FactFlag { fact: string; claim: string; reason: "price_mismatch" | "location_unknown" | "contact_mismatch"; expected: string }

/** Candidate wrong claims in an AI answer, found by rules. Output is `generated`: an analyst confirms or dismisses each flag. */
export function checkAnswerAgainstFacts(answer: string, f: BrandFacts): FactFlag[] {
  const flags: FactFlag[] = [];
  const text = normalizeText(answer);
  if (f.priceFrom) {
    for (const m of answer.matchAll(/(?:from|starting at|starts at|من)\s*(?:aed|usd|\$|د\.إ|درهم)?\s*([0-9][0-9,]*)\s*(aed|usd|درهم)?/gi)) {
      const amount = Number(m[1]!.replace(/,/g, ""));
      if (amount && amount !== f.priceFrom.amount) flags.push({ fact: "priceFrom", claim: m[0].trim(), reason: "price_mismatch", expected: `${f.priceFrom.currency} ${f.priceFrom.amount}` });
    }
  }
  for (const m of answer.matchAll(/\b(?:phone|tel|call)\D{0,6}(\+?[0-9][0-9 \-]{7,})/gi)) {
    if (f.phone && m[1]!.replace(/\D/g, "") !== f.phone.replace(/\D/g, "")) flags.push({ fact: "phone", claim: m[1]!.trim(), reason: "contact_mismatch", expected: f.phone });
  }
  if (f.locations.length && /\b(?:offices?|located|based)\b.{0,30}\b(?:in|at)\b/i.test(answer) && !f.locations.some((l) => text.includes(normalizeText(l)))) {
    flags.push({ fact: "locations", claim: answer.match(/\b(?:offices?|located|based)\b.{0,40}/i)![0].trim(), reason: "location_unknown", expected: f.locations.join(", ") });
  }
  return flags;
}

/** Organization/LocalBusiness JSON-LD from confirmed facts (only fields the owner supplied; nothing invented). */
export function buildOrganizationJsonLd(f: BrandFacts): Record<string, unknown> {
  return {
    "@context": "https://schema.org", "@type": f.locations.length ? "LocalBusiness" : "Organization", name: f.name, url: f.url,
    ...(f.phone ? { telephone: f.phone } : {}), ...(f.email ? { email: f.email } : {}), ...(f.hours ? { openingHours: f.hours } : {}),
    ...(f.locations.length ? { areaServed: f.locations } : {}), ...(f.services.length ? { makesOffer: f.services.map((s) => ({ "@type": "Offer", itemOffered: { "@type": "Service", name: s } })) } : {}),
    ...(f.priceFrom ? { priceRange: `from ${f.priceFrom.currency} ${f.priceFrom.amount}` } : {}),
    ...(f.sameAs.length ? { sameAs: f.sameAs } : {}),
  };
}

/** Optional llms.txt draft. Informational: there is no evidence it affects ranking or citation. */
export function buildLlmsTxt(f: BrandFacts, pages: { title: string; url: string }[] = []): string {
  return [`# ${f.name}`, "", `> ${f.services.length ? f.services.join("; ") : f.name}`, "", ...(f.locations.length ? [`Serves: ${f.locations.join(", ")}`, ""] : []), ...(pages.length ? ["## Key pages", ...pages.map((p) => `- [${p.title}](${p.url})`), ""] : []), `Website: ${f.url}`, ""].join("\n");
}

/** sameAs consistency: every provided profile URL must be https, on a distinct host-path, and the brand's own host must not be listed. */
export function sameAsIssues(f: BrandFacts): string[] {
  const own = domainOf(f.url);
  const seen = new Set<string>(); const issues: string[] = [];
  for (const u of f.sameAs) {
    const d = domainOf(u);
    if (!d || !/^https:\/\//i.test(u)) issues.push(`not an https URL: ${u}`);
    else if (d === own) issues.push(`own site listed in sameAs: ${u}`);
    else if (seen.has(u.toLowerCase())) issues.push(`duplicate: ${u}`);
    seen.add(u.toLowerCase());
  }
  return issues;
}

export type { PlatformType };
