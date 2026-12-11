import { checkAnswerAgainstFacts, type BrandFacts, type FactFlag } from "./geo.js";

/**
 * AI search (plan 2Z owner ideas): crawler access split, brand clarity per model, and the AI search routine checklist.
 * Pure functions over stored observations. No composite score anywhere; a missing value is "no_data", never zero.
 */

// ---- Crawler access split (evidence from robots.txt, not proof of what each crawler does)
export const AI_TRAINING_BOTS = ["GPTBot", "ClaudeBot", "Google-Extended", "CCBot", "Applebot-Extended"] as const;
export const AI_SEARCH_BOTS = ["OAI-SearchBot", "ChatGPT-User", "Claude-SearchBot", "Claude-User", "PerplexityBot", "Perplexity-User"] as const;
export type BotAccess = "allowed" | "blocked" | "no_data";
export type GroupVerdict = "all_allowed" | "partly_blocked" | "all_blocked" | "no_data";
export interface CrawlerGroup { verdict: GroupVerdict; checked: number; of: number; blocked: string[]; allowed: string[] }
export const CRAWLER_VERSION = "crawler-access-v1";

function group(rows: { bot: string; access: BotAccess }[], list: readonly string[]): CrawlerGroup {
  const rs = rows.filter((r) => list.includes(r.bot));
  const known = rs.filter((r) => r.access !== "no_data");
  const blocked = known.filter((r) => r.access === "blocked").map((r) => r.bot);
  const allowed = known.filter((r) => r.access === "allowed").map((r) => r.bot);
  const verdict: GroupVerdict = known.length === 0 ? "no_data" : blocked.length === 0 ? "all_allowed" : allowed.length === 0 ? "all_blocked" : "partly_blocked";
  return { verdict, checked: known.length, of: list.length, blocked, allowed };
}

/** Split the observed per-bot access into search/retrieval bots and training bots. A training-only block is a valid choice, not an error. */
export function crawlerVerdict(rows: { bot: string; access: BotAccess }[]) {
  return { version: CRAWLER_VERSION, infoClass: "observed" as const, search: group(rows, AI_SEARCH_BOTS), training: group(rows, AI_TRAINING_BOTS) };
}

// ---- Brand clarity per AI model (class generated; every claim points at the stored answer)
export const CLARITY_VERSION = "clarity-v1";
export interface ClarityAnswer { surface: string; model: string | null; answerText: string; citedDomains: string[]; observedAt: string }
export interface ModelClarity {
  surface: string; model: string | null; observedAt: string;
  nameCorrect: "yes" | "not_mentioned" | "no_data";
  categoryMatch: "yes" | "no" | "no_data";
  sources: string[];
  factFlags: FactFlag[];
  evidence: string | null;
}
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const domain = (d: string) => d.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, "").toLowerCase();

/** One row per surface+model, using its latest stored answer. Brand facts missing = no_data on name and category. */
export function brandClarity(f: BrandFacts | null, answers: ClarityAnswer[]) {
  const latest = new Map<string, ClarityAnswer>();
  for (const a of answers) {
    const k = `${a.surface}|${a.model ?? ""}`;
    const cur = latest.get(k);
    if (!cur || a.observedAt > cur.observedAt) latest.set(k, a);
  }
  const models: ModelClarity[] = [...latest.values()].map((a) => {
    const sources = [...new Set(a.citedDomains.map(domain).filter(Boolean))].slice(0, 10);
    if (!f) return { surface: a.surface, model: a.model, observedAt: a.observedAt, nameCorrect: "no_data", categoryMatch: "no_data", sources, factFlags: [], evidence: null };
    const text = norm(a.answerText);
    const mentioned = text.includes(norm(f.name));
    const categoryMatch = !mentioned || f.services.length === 0 ? "no_data" : f.services.some((s) => text.includes(norm(s))) ? "yes" : "no";
    const sentence = mentioned ? a.answerText.split(/(?<=[.!?\n])\s+/).find((s) => norm(s).includes(norm(f.name))) ?? null : null;
    return {
      surface: a.surface, model: a.model, observedAt: a.observedAt,
      nameCorrect: mentioned ? "yes" : "not_mentioned", categoryMatch, sources,
      factFlags: checkAnswerAgainstFacts(a.answerText, f),
      evidence: sentence ? sentence.slice(0, 240) : null,
    };
  });
  return { version: CLARITY_VERSION, infoClass: "generated" as const, models: models.sort((x, y) => x.surface.localeCompare(y.surface)) };
}

// ---- AI search routine (weekly / monthly / quarterly). Items auto-tick only from observed data; manual ticks are labelled.
export const ROUTINE_VERSION = "ai-routine-v1";
export type RoutinePeriod = "weekly" | "monthly" | "quarterly";
export type AutoKey = "prompts_run" | "citations_checked" | "crawler_access" | "brand_clarity" | "brand_facts";
export interface RoutineItem { key: string; period: RoutinePeriod; en: string; ar: string; href: string; auto: AutoKey | null; windowDays: number }
export const ROUTINE_ITEMS: readonly RoutineItem[] = [
  { key: "w_prompts", period: "weekly", en: "Run your AI questions", ar: "شغّل أسئلة الذكاء الاصطناعي", href: "/geo/prompts", auto: "prompts_run", windowDays: 7 },
  { key: "w_citations", period: "weekly", en: "Check which sites AI answers cite", ar: "تحقق من المواقع التي تستشهد بها الإجابات", href: "/citation-opportunities", auto: "citations_checked", windowDays: 7 },
  { key: "w_brand_read", period: "weekly", en: "Read how AI describes your brand", ar: "اقرأ كيف يصف الذكاء الاصطناعي علامتك", href: "/ai-routine", auto: null, windowDays: 7 },
  { key: "m_crawlers", period: "monthly", en: "Check AI crawler access in robots.txt", ar: "تحقق من وصول زواحف الذكاء الاصطناعي", href: "/ai-routine", auto: "crawler_access", windowDays: 30 },
  { key: "m_brand_models", period: "monthly", en: "Re-check brand clarity for each AI model", ar: "أعد فحص وضوح العلامة لكل نموذج", href: "/ai-routine", auto: "brand_clarity", windowDays: 30 },
  { key: "m_gsc", period: "monthly", en: "Review Search Console reports (sitemaps, indexing, Discover)", ar: "راجع تقارير Search Console (خرائط الموقع والفهرسة وDiscover)", href: "/ai-routine", auto: null, windowDays: 30 },
  { key: "m_fix_wrong", period: "monthly", en: "Fix pages that AI answers got wrong", ar: "أصلح الصفحات التي أخطأت الإجابات في وصفها", href: "/content", auto: null, windowDays: 30 },
  { key: "q_brand_facts", period: "quarterly", en: "Review the brand facts sheet", ar: "راجع ورقة حقائق العلامة", href: "/brand", auto: "brand_facts", windowDays: 90 },
  { key: "q_manual_actions", period: "quarterly", en: "Check manual actions and security issues in Search Console", ar: "تحقق من الإجراءات اليدوية ومشكلات الأمان في Search Console", href: "/ai-routine", auto: null, windowDays: 90 },
  { key: "q_links", period: "quarterly", en: "Review links and mentions you earned", ar: "راجع الروابط والإشارات التي حصلت عليها", href: "/backlinks", auto: null, windowDays: 90 },
];

export interface RoutineStateRow { key: string; state: "auto" | "marked" | "open"; at: string | null }
/** `observed` = latest observed evidence per auto key (ISO time or null). `ticks` = manual ticks (item key -> ISO time). Only fresh evidence auto-ticks. */
export function routineState(observed: Partial<Record<AutoKey, string | null>>, ticks: Record<string, string>, now: Date, items: readonly RoutineItem[] = ROUTINE_ITEMS): RoutineStateRow[] {
  return items.map((it) => {
    const seen = it.auto ? observed[it.auto] ?? null : null;
    if (seen && now.getTime() - new Date(seen).getTime() <= it.windowDays * 86_400_000) return { key: it.key, state: "auto", at: seen };
    if (ticks[it.key]) return { key: it.key, state: "marked", at: ticks[it.key]! };
    return { key: it.key, state: "open", at: null };
  });
}
