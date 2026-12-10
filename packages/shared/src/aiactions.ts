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
