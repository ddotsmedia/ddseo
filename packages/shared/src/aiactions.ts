/**
 * AI actions (words only, class `generated`): grouped long-tail ideas and SERP angle analysis. The model proposes; this module validates against the inputs so
 * nothing invented can pass as data: ideas are deduplicated against what the customer already tracks, angle coverage refers only to ranks that were in the stored top 10,
 * and the coverage labels (all / none / some) are computed here, never taken from the model.
 */
export const AI_ACTIONS_VERSION = "ai-actions-v1";

export interface LongTailGroup { theme: string; ideas: string[] }
const clean = (s: unknown, max: number) => (typeof s === "string" ? s.replace(/\s+/g, " ").trim().slice(0, max) : "");
const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
const json = (raw: string) => { const a = raw.indexOf("["), b = raw.indexOf("{"); const open = a >= 0 && (b < 0 || a < b) ? "[" : "{"; const close = open === "[" ? "]" : "}"; return JSON.parse(raw.slice(raw.indexOf(open), raw.lastIndexOf(close) + 1)); };

export const LONG_TAIL_SYSTEM = "You help an SEO team find long-tail search ideas. You are given seed keywords and real search queries from the site. Propose NEW long-tail keyword ideas grouped by theme, in the same language as the seeds. Reply with JSON only: an array of at most 8 objects {\"theme\": string, \"ideas\": string[]} with at most 8 ideas each (3 to 8 words each). Do not repeat any seed or query. Do not include volumes, difficulty or any numbers about demand.";
export function longTailPrompt(seeds: string[], queries: string[]) { return { system: LONG_TAIL_SYSTEM, user: JSON.stringify({ seeds, queries }) }; }
export function parseLongTail(raw: string, known: string[]): LongTailGroup[] {
  const seen = new Set(known.map(norm));
  const arr = json(raw);
  if (!Array.isArray(arr)) throw new Error("not an array");
  const out: LongTailGroup[] = [];
  for (const g of arr.slice(0, 8)) {
    const theme = clean(g?.theme, 60);
    const ideas: string[] = [];
    for (const i of Array.isArray(g?.ideas) ? g.ideas : []) {
      const t = clean(i, 80);
      if (!t || seen.has(norm(t)) || /\d{2,}/.test(t.replace(/20\d\d/g, ""))) continue;   // already known, or smuggles in volume-like numbers
      seen.add(norm(t)); ideas.push(t);
      if (ideas.length === 8) break;
    }
    if (theme && ideas.length) out.push({ theme, ideas });
  }
  return out;
}

export interface SerpItemIn { rank: number; title?: string; url: string; domain?: string }
export interface Angle { angle: string; coveredByRanks: number[]; coverage: "all" | "none" | "some"; covered: number; of: number }
export const SERP_SYSTEM = "You analyse the top search results for one keyword. From the result titles and URLs, name up to 5 distinct content angles (what a page could be about or offer, such as a price guide, a how-to, a comparison, a local list). For each angle say which result ranks cover it. Reply with JSON only: an array of at most 5 objects {\"angle\": string, \"coveredByRanks\": number[]}. Only use the ranks provided.";
export function serpPrompt(keyword: string, items: SerpItemIn[]) { return { system: SERP_SYSTEM, user: JSON.stringify({ keyword, results: items.map((i) => ({ rank: i.rank, title: i.title ?? null, url: i.url })) }) }; }
export function parseAngles(raw: string, items: SerpItemIn[]): Angle[] {
  const ranks = new Set(items.map((i) => i.rank));
  const arr = json(raw);
  if (!Array.isArray(arr)) throw new Error("not an array");
  const out: Angle[] = [];
  for (const a of arr.slice(0, 5)) {
    const angle = clean(a?.angle, 100);
    const covered = [...new Set((Array.isArray(a?.coveredByRanks) ? a.coveredByRanks : []).map(Number).filter((r: number) => ranks.has(r)))].sort((x, y) => (x as number) - (y as number)) as number[];
    if (!angle) continue;
    out.push({ angle, coveredByRanks: covered, covered: covered.length, of: ranks.size, coverage: covered.length === 0 ? "none" : covered.length === ranks.size ? "all" : "some" });
  }
  return out;
}

/** AI brand perception: how an AI answer describes the brand. Every descriptor must be a verbatim phrase from the answer, so the evidence is always the answer itself. */
export const PERCEPTION_VERSION = "perception-v1";
export const SENTIMENTS = ["positive", "neutral", "negative", "mixed"] as const;
export type Sentiment = (typeof SENTIMENTS)[number];
export interface Perception { sentiment: Sentiment; recommended: boolean | null; descriptors: string[] }
export const PERCEPTION_SYSTEM = "You read one AI assistant answer and describe how it talks about ONE brand. Reply with JSON only: {\"sentiment\": \"positive\"|\"neutral\"|\"negative\"|\"mixed\", \"recommended\": true|false|null, \"descriptors\": string[]}. recommended is true only if the answer recommends the brand, false if it advises against it, null if unclear. descriptors are up to 5 short phrases (2 to 8 words) copied EXACTLY from the answer that describe the brand. Never invent or paraphrase a phrase.";
export const perceptionPrompt = (brand: string, answer: string) => ({ system: PERCEPTION_SYSTEM, user: JSON.stringify({ brand, answer: answer.slice(0, 4000) }) });
const squash = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
export function parsePerception(raw: string, answer: string): Perception {
  const o = json(raw);
  if (!o || Array.isArray(o) || !SENTIMENTS.includes(o.sentiment)) throw new Error("bad perception");
  const hay = squash(answer);
  const descriptors = [...new Set((Array.isArray(o.descriptors) ? o.descriptors : []).map((d: unknown) => clean(d, 80)).filter((d: string) => d.split(" ").length >= 2 && hay.includes(squash(d))))].slice(0, 5) as string[];
  return { sentiment: o.sentiment, recommended: o.recommended === true ? true : o.recommended === false ? false : null, descriptors };
}
export function aggregatePerception(rows: Perception[]) {
  const sentiments: Record<string, number> = {}, d = new Map<string, number>();
  let rec = 0, notRec = 0;
  for (const r of rows) {
    sentiments[r.sentiment] = (sentiments[r.sentiment] ?? 0) + 1;
    if (r.recommended === true) rec++; else if (r.recommended === false) notRec++;
    for (const x of new Set(r.descriptors.map(squash))) d.set(x, (d.get(x) ?? 0) + 1);
  }
  return { answers: rows.length, sentiments, recommended: rec, notRecommended: notRec, topDescriptors: [...d].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12).map(([phrase, answers]) => ({ phrase, answers })) };
}

/** Prompt research: which real search queries already read like questions asked of an assistant. Heuristic, versioned, shows its reason. */
export const CONVERSATIONAL_VERSION = "conversational-v1";
const EN_START = /^(who|what|why|how|when|where|which|can|could|does|do|is|are|should|will|best|top|compare|vs)\b/i;
const AR_START = /^(كيف|ما|ماذا|لماذا|أين|اين|متى|هل|أفضل|افضل|أي|اي|من|كم)\s/;
export function conversationalReason(q: string): "question_word" | "long_query" | null {
  const t = q.trim();
  if (!t) return null;
  if (EN_START.test(t) || AR_START.test(t) || /[?؟]$/.test(t)) return "question_word";
  return t.split(/\s+/).length >= 6 ? "long_query" : null;
}

// ---------- S7 content actions: brief v2, title/meta options, content upgrade (all `generated`, validated against the stored inputs) ----------
export interface Brief { title: string; audience: string; outline: { heading: string; points: string[] }[]; questions: string[]; mustCover: string[] }
export const BRIEF_SYSTEM = "You write a content brief for one search keyword. You are given the stored top search results (titles), the People Also Ask questions, the terms most top titles share, and our current page. Reply with JSON only: {\"title\": string, \"audience\": string, \"outline\": [{\"heading\": string, \"points\": string[]}], \"questions\": string[], \"mustCover\": string[]}. outline has at most 8 sections of at most 4 points each. questions must be copied from the People Also Ask list. mustCover must come from the shared terms list. Do not state facts, numbers or statistics about the topic.";
export const briefPrompt = (keyword: string, i: { titles: string[]; paa: string[]; sharedTerms: string[]; ownPage: { title: string | null; headings: string[] } | null }) => ({ system: BRIEF_SYSTEM, user: JSON.stringify({ keyword, ...i }) });
export function parseBrief(raw: string, i: { paa: string[]; sharedTerms: string[] }): Brief {
  const o = json(raw);
  if (!o || Array.isArray(o) || typeof o.title !== "string") throw new Error("bad brief");
  const paa = new Set(i.paa.map(norm)), terms = new Set(i.sharedTerms.map(norm));
  const outline = (Array.isArray(o.outline) ? o.outline : []).slice(0, 8).map((s: any) => ({ heading: clean(s?.heading, 100), points: (Array.isArray(s?.points) ? s.points : []).slice(0, 4).map((p: unknown) => clean(p, 160)).filter(Boolean) })).filter((s: { heading: string }) => s.heading);
  if (!outline.length) throw new Error("empty outline");
  return { title: clean(o.title, 120), audience: clean(o.audience, 160), outline,
    questions: (Array.isArray(o.questions) ? o.questions : []).map((q: unknown) => clean(q, 200)).filter((q: string) => paa.has(norm(q))),
    mustCover: (Array.isArray(o.mustCover) ? o.mustCover : []).map((t: unknown) => clean(t, 40)).filter((t: string) => terms.has(norm(t))) };
}

export interface TitleMeta { title: string; description: string }
export const TITLE_META_LIMITS = { title: [30, 60], description: [70, 155] } as const;
export const TITLE_META_SYSTEM = "You write title tag and meta description options for one page. Reply with JSON only: an array of exactly 5 objects {\"title\": string, \"description\": string}. title is 30 to 60 characters, description is 70 to 155 characters, both in the page's language, both naturally mention the topic. Do not promise results and do not invent facts.";
export const titleMetaPrompt = (keyword: string, page: { title: string | null; h1: string[]; description: string | null }) => ({ system: TITLE_META_SYSTEM, user: JSON.stringify({ keyword, page }) });
/** Length-checked in code, never trusted from the model: options outside the limits, duplicates, or not mentioning a keyword term are dropped. */
export function parseTitleMeta(raw: string, keyword: string): TitleMeta[] {
  const arr = json(raw);
  if (!Array.isArray(arr)) throw new Error("not an array");
  const kw = keyword.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3);
  const seen = new Set<string>(), out: TitleMeta[] = [];
  for (const x of arr.slice(0, 10)) {
    const title = clean(x?.title, 200), description = clean(x?.description, 400);
    const [t0, t1] = TITLE_META_LIMITS.title, [d0, d1] = TITLE_META_LIMITS.description;
    if (title.length < t0 || title.length > t1 || description.length < d0 || description.length > d1) continue;
    if (kw.length && !kw.some((w) => (title + " " + description).toLowerCase().includes(w))) continue;
    if (seen.has(norm(title))) continue;
    seen.add(norm(title)); out.push({ title, description });
    if (out.length === 5) break;
  }
  return out;
}

export interface Upgrade { section: string; reason: string; addTerms: string[] }
export const UPGRADE_SYSTEM = "You suggest how to upgrade one existing page so it covers its topic better. You are given the page's headings and the terms that most top-ranking titles share but the page does not cover. Reply with JSON only: an array of at most 6 objects {\"section\": string, \"reason\": string, \"addTerms\": string[]}. addTerms must come from the missing terms list. Do not state facts or statistics.";
export const upgradePrompt = (keyword: string, page: { title: string | null; headings: string[]; words: number }, missingTerms: string[]) => ({ system: UPGRADE_SYSTEM, user: JSON.stringify({ keyword, page, missingTerms }) });
export function parseUpgrades(raw: string, missingTerms: string[]): Upgrade[] {
  const arr = json(raw);
  if (!Array.isArray(arr)) throw new Error("not an array");
  const ok = new Set(missingTerms.map(norm));
  return arr.slice(0, 6).map((u: any) => ({ section: clean(u?.section, 100), reason: clean(u?.reason, 240), addTerms: (Array.isArray(u?.addTerms) ? u.addTerms : []).map((t: unknown) => clean(t, 40)).filter((t: string) => ok.has(norm(t))) })).filter((u) => u.section && u.reason);
}

/** Deterministic competitor coverage matrix (no AI): which pages have a heading about each topic term. Columns are the pages, rows the terms at least two pages' headings use. */
export function coverageMatrix(pages: { url: string; headings: string[] }[]) {
  const words = (h: string) => new Set(h.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 4));
  const per = pages.map((p) => new Set(p.headings.flatMap((h) => [...words(h)])));
  const count = new Map<string, number>();
  for (const s of per) for (const w of s) count.set(w, (count.get(w) ?? 0) + 1);
  const terms = [...count].filter(([, n]) => n >= 2).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 25).map(([t]) => t);
  return { pages: pages.map((p) => p.url), rows: terms.map((term) => ({ term, covered: per.map((s) => s.has(term)) })) };
}
