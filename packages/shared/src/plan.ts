import { LICENCE_LIMITS } from "./licence.js";

/**
 * Plans (owner decision 2026-12-11, plan 3A): every workspace starts on the FREE tier; a licence key upgrades it to Growth (90 days).
 * A licence is an upgrade, never a gate. Limits are enforced on the server (apps/api usage.ts), never only in the UI.
 */
export type LimitSet = { [K in keyof typeof LICENCE_LIMITS]: number };
export type Tier = "free" | "growth" | "internal";

export const FREE_LIMITS: LimitSet = {
  projects: 1, crawledPagesPerMonth: 100, trackedKeywords: 10, aiPrompts: 10, providerSpendAedPerMonth: 5,
  keywordLookupsPerDay: 10, aiPromptRunsPerWeek: 10,
};
/** Verifying the site (Search Console connected, DNS TXT or meta tag) unlocks a larger free crawl. */
export const VERIFIED_FREE_CRAWL_PAGES = 500;
export const AED_PER_USD = 3.67;
export const aedToUsd = (aed: number) => Math.round((aed / AED_PER_USD) * 100) / 100;

export const GROWTH_LIMITS: LimitSet = { ...LICENCE_LIMITS };

export const LIMIT_LABELS: Record<keyof LimitSet, { en: string; ar: string; period: "total" | "month" | "day" | "week" }> = {
  projects: { en: "Projects", ar: "المشاريع", period: "total" },
  crawledPagesPerMonth: { en: "Pages audited", ar: "صفحات تم فحصها", period: "month" },
  trackedKeywords: { en: "Tracked keywords", ar: "كلمات مفتاحية متتبعة", period: "total" },
  aiPrompts: { en: "AI prompts", ar: "أسئلة الذكاء الاصطناعي", period: "total" },
  providerSpendAedPerMonth: { en: "Provider spend (AED)", ar: "إنفاق المزودين (درهم)", period: "month" },
  keywordLookupsPerDay: { en: "Keyword lookups", ar: "عمليات بحث الكلمات", period: "day" },
  aiPromptRunsPerWeek: { en: "AI prompt checks", ar: "فحوصات أسئلة الذكاء الاصطناعي", period: "week" },
};

/** Limits for a tier. null = not limited (internal accounts, or a workspace whose licence state is handled by the read-only guard). */
export function planLimits(tier: Tier, verified: boolean): LimitSet | null {
  if (tier === "internal") return null;
  if (tier === "growth") return { ...GROWTH_LIMITS };
  return { ...FREE_LIMITS, crawledPagesPerMonth: verified ? VERIFIED_FREE_CRAWL_PAGES : FREE_LIMITS.crawledPagesPerMonth };
}

/** A DNS TXT or meta-tag token: "ddseo-verify=<token>". */
export const VERIFY_PREFIX = "ddseo-verify=";
export const verifyMetaTag = (token: string) => `<meta name="ddseo-site-verification" content="${token}">`;
export const verifyTxtValue = (token: string) => `${VERIFY_PREFIX}${token}`;
export function pageHasVerifyTag(html: string, token: string): boolean {
  const esc = token.replace(/[^A-Za-z0-9_-]/g, "");
  if (!esc || esc !== token) return false;
  return new RegExp(`<meta[^>]+name=["']ddseo-site-verification["'][^>]+content=["']${esc}["']`, "i").test(html) || new RegExp(`<meta[^>]+content=["']${esc}["'][^>]+name=["']ddseo-site-verification["']`, "i").test(html);
}
export const txtHasVerify = (records: string[][], token: string) => records.some((r) => r.join("") === verifyTxtValue(token));

/** Getting-started wizard (plan 2S): 6 steps; `done` flags come from the data, so it resumes by itself. google and team are optional (skippable in the UI). */
export const CHECKLIST_STEPS = ["site", "audit", "google", "keywords", "prompts", "team"] as const;
export const OPTIONAL_STEPS: readonly string[] = ["google", "team"];
export const WIZARD_KEYWORDS = 10, WIZARD_PROMPTS = 5;
export type ChecklistStep = (typeof CHECKLIST_STEPS)[number];
export function checklistProgress(done: Partial<Record<ChecklistStep, boolean>>) {
  const steps = CHECKLIST_STEPS.map((id) => ({ id, done: !!done[id] }));
  const n = steps.filter((s) => s.done).length;
  return { steps, done: n, total: steps.length, complete: n === steps.length, next: steps.find((s) => !s.done)?.id ?? null };
}

/** Suggested AI prompts and keywords from a brand + topics (used when no LLM key is set, and as the editable starting point). */
export function suggestPromptsAndKeywords(o: { brand: string; topics: string[]; lang: "en" | "ar"; country?: string }): { prompts: string[]; keywords: string[] } {
  const topics = [...new Set(o.topics.map((t) => t.trim()).filter(Boolean))].slice(0, 5);
  const prompts: string[] = [], keywords: string[] = [];
  for (const t of topics) {
    if (o.lang === "ar") {
      prompts.push(`ما أفضل ${t}؟`, `كيف أختار ${t} مناسبة؟`);
      keywords.push(t, `أفضل ${t}`);
    } else {
      prompts.push(`What is the best ${t}?`, `How do I choose a ${t}?`);
      keywords.push(t, `best ${t}`);
    }
  }
  if (o.brand) prompts.push(o.lang === "ar" ? `هل ${o.brand} موثوقة؟` : `Is ${o.brand} a good choice?`);
  return { prompts: prompts.slice(0, 10), keywords: [...new Set(keywords)].slice(0, 10) };
}
