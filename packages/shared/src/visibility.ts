import { normalizeText } from "./extraction.js";
import { classifyPlatform } from "./platforms.js";
import { isQuestion } from "./keyword-intel.js";
import { isOwnDomain, type StoredItem } from "./rank-tracker.js";
import { toCsv } from "./roadmap.js";

/** AEO / GEO / search-visibility read models (plan 2Z A1, G1, G2, S1, S4, S5). Pure: every input is stored evidence. Missing data is "unknown", never 0. Bump on any definition change. */
export const VISIBILITY_VERSION = "visibility-v1";
export const SENTIMENT_METHOD = "Generated: word-list rules (sentiment-v1) applied to the sentences that mention your brand. A hint, not a measurement; correct the answer if it is wrong.";

export interface SerpRow { topic: string; keyword: string; engine: string; device: string; status: string | null; rank: number | null; url: string | null; items: StoredItem[]; observedAt: string | null }
const ok = (r: SerpRow) => r.status === "ok";
const google = (r: SerpRow) => r.engine === "google";
const hasType = (r: SerpRow, t: string) => r.items.some((i) => i.type === t);

/** ---- A1: question explorer, PAA tree, snippet opportunities, AI Overview ---- */
export interface QuestionRow { question: string; sources: ("paa" | "labs" | "gsc")[]; topic: string; seenIn: number; ownAnswered: boolean | null; volume: number | null; impressions: number | null }

const words = (s: string) => normalizeText(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2);
export function assignTopic(text: string, topics: Map<string, string[]>): string {
  const w = new Set(words(text));
  let best = "", n = 0;
  for (const [topic, kws] of topics) { const c = new Set(kws.flatMap(words).filter((x) => w.has(x))).size; if (c > n) { n = c; best = topic; } }
  return best || "";
}

export function questionExplorer(rows: SerpRow[], own: string, o: { gsc?: { query: string; impressions: number }[]; labs?: { keyword: string; volume: number | null }[]; topics?: Map<string, string[]> } = {}): QuestionRow[] {
  const by = new Map<string, QuestionRow & { answered: number; withSources: number }>();
  const row = (q: string, topic: string) => { const k = normalizeText(q); if (!by.has(k)) by.set(k, { question: q.trim(), sources: [], topic, seenIn: 0, ownAnswered: null, volume: null, impressions: null, answered: 0, withSources: 0 }); return by.get(k)!; };
  for (const r of rows.filter((x) => ok(x) && google(x))) for (const i of r.items.filter((x) => x.type === "people_also_ask" && x.title)) {
    const e = row(i.title!, r.topic);
    if (!e.sources.includes("paa")) e.sources.push("paa");
    e.seenIn++;
    if (i.sources?.length) { e.withSources++; if (i.sources.some((s) => isOwnDomain(s.domain, own))) e.answered++; }
  }
  for (const l of o.labs ?? []) { const e = row(l.keyword, o.topics ? assignTopic(l.keyword, o.topics) : ""); if (!e.sources.includes("labs")) e.sources.push("labs"); e.volume = l.volume; }
  for (const g of (o.gsc ?? []).filter((x) => isQuestion(x.query))) { const e = row(g.query, o.topics ? assignTopic(g.query, o.topics) : ""); if (!e.sources.includes("gsc")) e.sources.push("gsc"); e.impressions = (e.impressions ?? 0) + g.impressions; }
  return [...by.values()].map(({ answered, withSources, ...q }) => ({ ...q, ownAnswered: withSources === 0 ? null : answered > 0 }))
    .sort((a, b) => a.topic.localeCompare(b.topic) || b.seenIn - a.seenIn || (b.impressions ?? 0) - (a.impressions ?? 0) || a.question.localeCompare(b.question));
}

export interface PaaNode { topic: string; keyword: string; questions: { question: string; answerDomains: string[]; ownCited: boolean | null }[] }
/** PAA tree: topic -> tracked keyword -> the questions Google showed, with who answered them (stored evidence only). */
export function paaTree(rows: SerpRow[], own: string): PaaNode[] {
  const out: PaaNode[] = [];
  for (const r of rows.filter((x) => ok(x) && google(x))) {
    const qs = r.items.filter((i) => i.type === "people_also_ask" && i.title);
    if (!qs.length) continue;
    out.push({ topic: r.topic, keyword: r.keyword, questions: [...new Map(qs.map((i) => [i.title!.trim(), { question: i.title!.trim(), answerDomains: [...new Set((i.sources ?? []).map((s) => s.domain))], ownCited: i.sources?.length ? i.sources.some((s) => isOwnDomain(s.domain, own)) : null }])).values()] });
  }
  return out.sort((a, b) => a.topic.localeCompare(b.topic) || a.keyword.localeCompare(b.keyword));
}

export interface SnippetOpp { topic: string; keyword: string; ownRank: number; snippetDomain: string; snippetUrl: string | null; observedAt: string | null }
/** Featured snippet opportunities: you rank 2-10 and a snippet is shown that is not yours. Also counts snippets you already own. */
export function snippetOpportunities(rows: SerpRow[], own: string): { opportunities: SnippetOpp[]; owned: number; checked: number } {
  const g = rows.filter((x) => ok(x) && google(x));
  const opportunities: SnippetOpp[] = []; let owned = 0;
  for (const r of g) {
    const sn = r.items.find((i) => i.type === "featured_snippet");
    if (!sn) continue;
    if (sn.domain && isOwnDomain(sn.domain, own)) { owned++; continue; }
    if (r.rank !== null && r.rank >= 2 && r.rank <= 10) opportunities.push({ topic: r.topic, keyword: r.keyword, ownRank: r.rank, snippetDomain: sn.domain ?? "", snippetUrl: sn.url ?? null, observedAt: r.observedAt });
  }
  return { opportunities: opportunities.sort((a, b) => a.ownRank - b.ownRank || a.keyword.localeCompare(b.keyword)), owned, checked: g.length };
}

export interface AioRow { topic: string; keyword: string; shown: boolean; ownCited: boolean }
export function aioPresence(rows: SerpRow[], own: string): AioRow[] {
  return rows.filter((x) => ok(x) && google(x)).map((r) => ({ topic: r.topic, keyword: r.keyword, shown: hasType(r, "ai_overview"), ownCited: r.items.some((i) => i.type === "ai_overview" && (i.sources ?? []).some((s) => isOwnDomain(s.domain, own))) }))
    .sort((a, b) => a.topic.localeCompare(b.topic) || a.keyword.localeCompare(b.keyword));
}

/** ---- A1: answer-ready checklist per page (no score) ---- */
export type CheckState = "pass" | "fail" | "unknown";
export interface PageForAnswer { url: string; title: string | null; schemaTypes: string[]; signals: Record<string, unknown> | null }
export interface ReadyCheck { id: string; state: CheckState; label: { en: string; ar: string }; fix: { en: string; ar: string } }
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function answerReady(p: PageForAnswer): ReadyCheck[] {
  const s = p.signals ?? {}, qh = num(s.questionHeadings), qa = Array.isArray(s.questionAnswerWords) ? (s.questionAnswerWords as number[]).filter((n) => typeof n === "number") : null;
  const types = new Set(p.schemaTypes.map((t) => t.toLowerCase()));
  const wc = num(s.wordCount);
  const c = (id: string, state: CheckState, en: string, ar: string, fen: string, far: string): ReadyCheck => ({ id, state, label: { en, ar }, fix: { en: fen, ar: far } });
  return [
    c("question-headings", qh === null ? "unknown" : qh > 0 ? "pass" : "fail", "A heading phrased as a question", "عنوان بصيغة سؤال", "Add a heading that is the question people ask, ending in a question mark.", "أضف عنوانًا بصيغة السؤال الذي يطرحه الناس."),
    c("short-answer", qa === null || qh === null ? "unknown" : qh === 0 ? "fail" : qa.some((n) => n >= 15 && n <= 80) ? "pass" : "fail", "A short direct answer right under it (15-80 words)", "إجابة مباشرة قصيرة تحته (15-80 كلمة)", "Answer the question in the first paragraph under the heading, in 15-80 words.", "أجب عن السؤال في أول فقرة تحت العنوان بـ 15-80 كلمة."),
    c("summary", s.summaryBlock === undefined ? "unknown" : s.summaryBlock ? "pass" : "fail", "A summary or key-points block", "ملخص أو نقاط رئيسية", "Add a short summary near the top.", "أضف ملخصًا قصيرًا في الأعلى."),
    c("faq-schema", types.has("faqpage") || types.has("howto") || types.has("qapage") ? "pass" : "fail", "FAQ, HowTo or Q&A structured data", "بيانات منظمة للأسئلة الشائعة أو الخطوات", "Add FAQPage or HowTo markup that matches visible content.", "أضف وسم FAQPage أو HowTo يطابق المحتوى الظاهر."),
    c("author", s.authorSignal === undefined ? "unknown" : s.authorSignal ? "pass" : "fail", "A named author", "مؤلف مسمّى", "Show who wrote or reviewed the page.", "اذكر من كتب الصفحة أو راجعها."),
    c("dated", s.timeDatetime === undefined ? "unknown" : s.timeDatetime ? "pass" : "fail", "A visible date", "تاريخ ظاهر", "Show the published or updated date in a time tag.", "اعرض تاريخ النشر أو التحديث في وسم time."),
    c("not-thin", wc === null ? "unknown" : wc >= 300 ? "pass" : "fail", "Enough text to answer from (300+ words)", "نص كافٍ للإجابة (300+ كلمة)", "Expand the page with the details people need.", "وسّع الصفحة بالتفاصيل التي يحتاجها الناس."),
  ];
}
export const readyCounts = (cs: ReadyCheck[]) => ({ passed: cs.filter((c) => c.state === "pass").length, failed: cs.filter((c) => c.state === "fail").length, unknown: cs.filter((c) => c.state === "unknown").length });

/** ---- G1: sentiment, answer diff, prompt suggestions ---- */
const POS = ["best", "leading", "top", "trusted", "reliable", "excellent", "great", "recommended", "popular", "professional", "affordable", "quality", "fast", "helpful", "good", "أفضل", "رائد", "موثوق", "ممتاز", "مميز", "محترف", "جيد", "موصى"];
const NEG = ["worst", "poor", "bad", "avoid", "scam", "complaint", "complaints", "expensive", "slow", "unreliable", "problem", "problems", "outdated", "limited", "سيء", "أسوأ", "تجنب", "شكاوى", "شكوى", "مكلف", "بطيء", "مشكلة", "مشاكل"];
const stem = (w: string) => w.replace(/^(وال|بال|لل|ال|و)(?=.{3,})/u, "");
export type AnswerSentiment = "positive" | "neutral" | "negative";
/** AnswerSentiment toward the brand: only sentences that mention an alias are read. null = brand not mentioned (unknown, not neutral). */
export function sentimentOf(text: string | null, aliases: string[]): AnswerSentiment | null {
  if (!text) return null;
  const al = aliases.map(normalizeText).filter((a) => a.length > 1);
  if (!al.length) return null;
  const sentences = text.split(/(?<=[.!?؟\n])\s+/).filter((s) => { const n = normalizeText(s); return al.some((a) => n.includes(a)); });
  if (!sentences.length) return null;
  let pos = 0, neg = 0;
  for (const s of sentences) for (const w of words(s).map(stem)) { if (POS.some((p) => stem(normalizeText(p)) === w)) pos++; if (NEG.some((n) => stem(normalizeText(n)) === w)) neg++; }
  return pos > neg ? "positive" : neg > pos ? "negative" : "neutral";
}

export interface AnswerSnap { observedAt: string; mentionsBrand: boolean; mentions: string[]; citedDomains: string[]; sentiment: AnswerSentiment | null; text: string | null }
export interface AnswerDiff { from: string; to: string; brand: "gained" | "lost" | "same"; citedAdded: string[]; citedRemoved: string[]; mentionsAdded: string[]; mentionsRemoved: string[]; sentiment: { from: AnswerSentiment | null; to: AnswerSentiment | null } | null; wordsChanged: number | null }
const setDiff = (a: string[], b: string[]) => { const sa = new Set(a), sb = new Set(b); return { added: [...sb].filter((x) => !sa.has(x)).sort(), removed: [...sa].filter((x) => !sb.has(x)).sort() }; };
/** Consecutive-answer diff for one prompt/surface/method series (oldest first). */
export function answerHistory(series: AnswerSnap[]): AnswerDiff[] {
  const out: AnswerDiff[] = [];
  for (let i = 1; i < series.length; i++) {
    const a = series[i - 1]!, b = series[i]!, c = setDiff(a.citedDomains, b.citedDomains), m = setDiff(a.mentions.map(normalizeText), b.mentions.map(normalizeText));
    const wa = new Set(words(a.text ?? "")), wb = new Set(words(b.text ?? ""));
    const union = new Set([...wa, ...wb]).size, inter = [...wa].filter((w) => wb.has(w)).length;
    out.push({
      from: a.observedAt, to: b.observedAt, brand: a.mentionsBrand === b.mentionsBrand ? "same" : b.mentionsBrand ? "gained" : "lost",
      citedAdded: c.added, citedRemoved: c.removed, mentionsAdded: m.added, mentionsRemoved: m.removed,
      sentiment: a.sentiment !== b.sentiment ? { from: a.sentiment, to: b.sentiment } : null,
      wordsChanged: a.text && b.text && union ? Math.round((1 - inter / union) * 100) : null,
    });
  }
  return out;
}

export interface PromptSuggestion { text: string; origin: "keyword" | "question"; from: string }
const MARKET_NAMES: Record<string, { en: string; ar: string }> = { AE: { en: "the UAE", ar: "الإمارات" }, SA: { en: "Saudi Arabia", ar: "السعودية" }, QA: { en: "Qatar", ar: "قطر" }, KW: { en: "Kuwait", ar: "الكويت" }, OM: { en: "Oman", ar: "عمان" }, BH: { en: "Bahrain", ar: "البحرين" }, EG: { en: "Egypt", ar: "مصر" }, US: { en: "the US", ar: "أمريكا" }, GB: { en: "the UK", ar: "بريطانيا" } };
/** Prompt suggestions from tracked keywords and questions: what a person would type to an AI assistant. Existing prompts are skipped. */
export function promptSuggestions(o: { keywords: string[]; questions: string[]; region: string; lang: "en" | "ar"; existing: string[]; limit?: number }): PromptSuggestion[] {
  const have = new Set(o.existing.map(normalizeText)), out: PromptSuggestion[] = [], seen = new Set<string>();
  const place = (MARKET_NAMES[o.region.toUpperCase()] ?? { en: o.region, ar: o.region })[o.lang];
  const add = (s: PromptSuggestion) => { const k = normalizeText(s.text); if (have.has(k) || seen.has(k) || s.text.length > 300) return; seen.add(k); out.push(s); };
  for (const q of o.questions) add({ text: /[?؟]$/.test(q.trim()) ? q.trim() : `${q.trim()}${o.lang === "ar" ? "؟" : "?"}`, origin: "question", from: q });
  for (const k of o.keywords) {
    if (isQuestion(k)) { add({ text: `${k.trim()}${o.lang === "ar" ? "؟" : "?"}`, origin: "keyword", from: k }); continue; }
    if (o.lang === "ar") { add({ text: `ما هي أفضل ${k} في ${place}؟`, origin: "keyword", from: k }); add({ text: `هل يمكنك أن تنصحني بـ ${k} في ${place}؟`, origin: "keyword", from: k }); }
    else { add({ text: `What are the best ${k} in ${place}?`, origin: "keyword", from: k }); add({ text: `Can you recommend ${k} in ${place}?`, origin: "keyword", from: k }); }
  }
  return out.slice(0, o.limit ?? 30);
}

/** ---- G2: AI citation opportunities ---- */
export interface CitedAnswerRow { prompt: string; topic: string; surface: string; citations: { url: string; domain: string }[] }
export interface CitationOpp { domain: string; type: string | null; answers: number; prompts: string[]; topics: string[]; surfaces: string[]; sampleUrl: string; competitorsCitedWith: string[] }
/** Domains that AI answers cite where your own site was not cited in that answer. Your own and competitor sites are not outreach targets; competitors co-cited are listed as evidence. */
export function citationOpportunities(answers: CitedAnswerRow[], own: string, competitors: string[]): CitationOpp[] {
  const by = new Map<string, CitationOpp & { p: Set<string>; t: Set<string>; s: Set<string>; c: Set<string> }>();
  for (const a of answers) {
    if (a.citations.some((c) => isOwnDomain(c.domain, own))) continue;
    const comps = [...new Set(a.citations.map((c) => c.domain).filter((d) => competitors.some((x) => isOwnDomain(d, x))))];
    for (const c of a.citations) {
      const d = c.domain.replace(/^www\./, "").toLowerCase();
      if (!d || isOwnDomain(d, own) || competitors.some((x) => isOwnDomain(d, x))) continue;
      const e = by.get(d) ?? { domain: d, type: classifyPlatform(d)?.type ?? null, answers: 0, prompts: [], topics: [], surfaces: [], sampleUrl: c.url, competitorsCitedWith: [], p: new Set(), t: new Set(), s: new Set(), c: new Set() };
      e.answers++; e.p.add(a.prompt); if (a.topic) e.t.add(a.topic); e.s.add(a.surface); comps.forEach((x) => e.c.add(x)); by.set(d, e);
    }
  }
  return [...by.values()].map(({ p, t, s, c, ...e }) => ({ ...e, prompts: [...p].sort().slice(0, 5), topics: [...t].sort(), surfaces: [...s].sort(), competitorsCitedWith: [...c].sort() }))
    .sort((a, b) => b.answers - a.answers || a.domain.localeCompare(b.domain));
}
export const citationCsv = (rows: CitationOpp[], status: Map<string, string> = new Map()) => toCsv(rows.map((r) => ({ domain: r.domain, kind: r.type ?? "", times_cited: r.answers, topics: r.topics.join(" | "), ai_surfaces: r.surfaces.join(" | "), competitors_cited_with: r.competitorsCitedWith.join(" | "), example_page: r.sampleUrl, outreach_status: status.get(r.domain) ?? "new", info_class: "observed" }))) || "domain,kind,times_cited,topics,ai_surfaces,competitors_cited_with,example_page,outreach_status,info_class\r\n";

/** ---- S4: platform presence checklist ---- */
export const PRESENCE_PLATFORMS = [
  { id: "website", host: null, en: "Website", ar: "الموقع", activity: false },
  { id: "google_business_profile", host: /(^|\.)(business\.google\.com|maps\.google\.[a-z.]+|g\.page|goo\.gl|google\.com\/maps)/, en: "Google Business Profile", ar: "ملف نشاطك التجاري على جوجل", activity: false },
  { id: "bing_places", host: /(^|\.)bingplaces\.com|bing\.com\/maps/, en: "Bing Places", ar: "أماكن بينج", activity: false },
  { id: "youtube", host: /(^|\.)(youtube\.com|youtu\.be)$/, en: "YouTube", ar: "يوتيوب", activity: true },
  { id: "linkedin", host: /(^|\.)linkedin\.com$/, en: "LinkedIn", ar: "لينكدإن", activity: true },
  { id: "instagram", host: /(^|\.)instagram\.com$/, en: "Instagram", ar: "إنستجرام", activity: true },
  { id: "facebook", host: /(^|\.)(facebook\.com|fb\.com)$/, en: "Facebook", ar: "فيسبوك", activity: true },
  { id: "x", host: /(^|\.)(x\.com|twitter\.com)$/, en: "X", ar: "إكس", activity: true },
  { id: "tiktok", host: /(^|\.)tiktok\.com$/, en: "TikTok", ar: "تيك توك", activity: true },
  { id: "wikidata", host: /(^|\.)wikidata\.org$/, en: "Wikidata", ar: "ويكي بيانات", activity: false },
] as const;
export type PresencePlatformId = (typeof PRESENCE_PLATFORMS)[number]["id"];
export const PRESENCE_IDS: readonly string[] = PRESENCE_PLATFORMS.map((p) => p.id);

export interface PresenceManual { platform: string; profile_url: string | null; found: boolean | null; name_ok: boolean | null; description_ok: boolean | null; last_activity: string | null; checked_at: string | null }
export interface PresenceRow { id: string; en: string; ar: string; found: boolean | null; profileUrl: string | null; foundBy: "sameAs" | "you" | null; linkedFromSite: boolean | null; nameOk: boolean | null; descriptionOk: boolean | null; lastActivity: string | null; activityPublic: boolean; checkedAt: string | null }
const hostPaths = (u: string): string[] => { try { const x = new URL(u), h = x.hostname.replace(/^www./, "").toLowerCase(); return [h, `${h}${x.pathname.toLowerCase()}`]; } catch { return []; } };
/** "found" comes from the site's own sameAs links or from what you confirmed; otherwise unknown (never "missing" without your say-so). Info only: DDSEO never posts to or manages accounts. */
export function presenceChecklist(sameAs: string[] | null, manual: PresenceManual[], ownHost: string): PresenceRow[] {
  return PRESENCE_PLATFORMS.map((p) => {
    const m = manual.find((x) => x.platform === p.id);
    const sa = p.host ? (sameAs ?? []).find((u) => hostPaths(u).some((h) => p.host!.test(h))) : undefined;
    const base = { id: p.id, en: p.en, ar: p.ar, activityPublic: p.activity, nameOk: m?.name_ok ?? null, descriptionOk: m?.description_ok ?? null, lastActivity: m?.last_activity ?? null, checkedAt: m?.checked_at ?? null };
    if (p.id === "website") return { ...base, found: !!ownHost, profileUrl: ownHost ? `https://${ownHost}/` : null, foundBy: ownHost ? "you" as const : null, linkedFromSite: null };
    const found = m?.found === true || !!sa ? true : m?.found === false ? false : null;
    return { ...base, found, profileUrl: m?.profile_url ?? sa ?? null, foundBy: m?.found === true ? "you" as const : sa ? "sameAs" as const : null, linkedFromSite: sameAs === null ? null : !!sa };
  });
}

/** ---- S5: where you can appear ---- */
export type CellState = "present" | "missing" | "eligible" | "unknown";
export interface Cell { state: CellState; evidence: string }
export const APPEAR_SURFACES = ["google", "bing", "aio", "chatgpt", "gemini", "claude", "perplexity", "youtube"] as const;
export type AppearSurface = (typeof APPEAR_SURFACES)[number];
export interface AiAnswerLite { topic: string; surface: string; status: string; mentionsBrand: boolean }
export interface EngineFlags { bing: boolean; youtube: boolean }

function engineCell(rows: SerpRow[], engine: string, enabled: boolean, label: string): Cell {
  const all = rows.filter((r) => r.engine === engine), oks = all.filter(ok);
  if (!all.length) return { state: "unknown", evidence: enabled ? `No ${label} keyword list for this topic yet.` : `${label} tracking is switched off, so this is unknown (not zero).` };
  if (!oks.length) return { state: "unknown", evidence: `${label} checks have not succeeded yet.` };
  const ranked = oks.filter((r) => r.rank !== null);
  return ranked.length ? { state: "present", evidence: `Ranks for ${ranked.length} of ${oks.length} checked ${label} searches (best #${Math.min(...ranked.map((r) => r.rank!))}).` } : { state: "missing", evidence: `Not in the results of ${oks.length} checked ${label} searches.` };
}

/** One row per topic. present = your site shows up; missing = checked and absent; eligible = the surface exists for this topic but has not shown for you or does not trigger; unknown = not tracked or no data. */
export function whereYouAppear(topics: string[], serps: SerpRow[], answers: AiAnswerLite[], flags: EngineFlags, own: string): { topic: string; cells: Record<AppearSurface, Cell> }[] {
  return topics.map((topic) => {
    const rows = serps.filter((r) => r.topic === topic), ans = answers.filter((a) => a.topic.toLowerCase() === topic.toLowerCase());
    const g = rows.filter((r) => google(r) && ok(r));
    const aio = g.filter((r) => hasType(r, "ai_overview"));
    const aioCell: Cell = !g.length ? { state: "unknown", evidence: "No successful Google check yet." }
      : !aio.length ? { state: "eligible", evidence: `No AI Overview showed on ${g.length} checked searches yet.` }
      : aio.some((r) => r.items.some((i) => i.type === "ai_overview" && (i.sources ?? []).some((x) => isOwnDomain(x.domain, own)))) ? { state: "present", evidence: `Your site is cited in an AI Overview (shown on ${aio.length} of ${g.length} checked searches).` }
      : { state: "missing", evidence: `AI Overview showed on ${aio.length} of ${g.length} checked searches without citing you.` };
    const ai = (surface: string): Cell => {
      const s = ans.filter((a) => a.surface === surface), oks = s.filter((a) => a.status === "ok");
      if (!oks.length) return { state: "unknown", evidence: s.length ? "Collections have not succeeded yet." : "No AI question list collected for this topic yet." };
      const m = oks.filter((a) => a.mentionsBrand).length;
      return m ? { state: "present", evidence: `Mentioned in ${m} of ${oks.length} answers.` } : { state: "missing", evidence: `Not mentioned in ${oks.length} answers.` };
    };
    return { topic, cells: { google: engineCell(rows.filter(google), "google", true, "Google"), bing: engineCell(rows, "bing", flags.bing, "Bing"), aio: aioCell, chatgpt: ai("chatgpt"), gemini: ai("gemini"), claude: ai("claude"), perplexity: ai("perplexity"), youtube: engineCell(rows, "youtube", flags.youtube, "YouTube") } };
  });
}

/** ---- S1: search visibility per topic. Google, AI Overviews and AI answers side by side; deliberately no combined score. ---- */
export interface Frac { numerator: number; denominator: number }
export interface AiAnswerFull extends AiAnswerLite { method: string; citedOwn: boolean; sentiment: AnswerSentiment | null }
export interface TopicVisibility {
  topic: string;
  google: { keywords: number; checked: number; top3: number; top10: number; best: number | null } | null;
  aio: { checked: number; shown: number; citesYou: number } | null;
  ai: { surface: string; method: string; answers: number; mentions: number; citations: number; positive: number; neutral: number; negative: number }[];
}
export function topicVisibility(topics: string[], serps: SerpRow[], answers: AiAnswerFull[], own: string): TopicVisibility[] {
  return topics.map((topic) => {
    const g = serps.filter((r) => r.topic === topic && google(r)), oks = g.filter(ok), ranked = oks.filter((r) => r.rank !== null);
    const aio = oks.filter((r) => hasType(r, "ai_overview"));
    const series = new Map<string, AiAnswerFull[]>();
    for (const a of answers.filter((x) => x.topic.toLowerCase() === topic.toLowerCase() && x.status === "ok")) series.set(`${a.method}:${a.surface}`, [...(series.get(`${a.method}:${a.surface}`) ?? []), a]);
    return {
      topic,
      google: g.length ? { keywords: g.length, checked: oks.length, top3: ranked.filter((r) => r.rank! <= 3).length, top10: ranked.filter((r) => r.rank! <= 10).length, best: ranked.length ? Math.min(...ranked.map((r) => r.rank!)) : null } : null,
      aio: oks.length ? { checked: oks.length, shown: aio.length, citesYou: aio.filter((r) => r.items.some((i) => i.type === "ai_overview" && (i.sources ?? []).some((s) => isOwnDomain(s.domain, own)))).length } : null,
      ai: [...series].map(([k, a]) => ({ method: k.split(":")[0]!, surface: k.split(":")[1]!, answers: a.length, mentions: a.filter((x) => x.mentionsBrand).length, citations: a.filter((x) => x.citedOwn).length, positive: a.filter((x) => x.sentiment === "positive").length, neutral: a.filter((x) => x.sentiment === "neutral").length, negative: a.filter((x) => x.sentiment === "negative").length })).sort((a, b) => a.surface.localeCompare(b.surface) || a.method.localeCompare(b.method)),
    };
  });
}
