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
