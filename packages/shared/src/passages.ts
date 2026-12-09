import { normalizeText } from "./extraction.js";

export interface PageSection { heading: string | null; text: string }

/** Splits page text into sections at headings. Input is already-extracted text blocks: ["# Heading", "paragraph", ...] where headings start with '#'. */
export function sectionsFromBlocks(blocks: string[]): PageSection[] {
  const out: PageSection[] = []; let cur: PageSection = { heading: null, text: "" };
  for (const b of blocks) {
    if (b.startsWith("#")) { if (cur.text.trim() || cur.heading) out.push(cur); cur = { heading: b.replace(/^#+\s*/, ""), text: "" }; }
    else cur.text += (cur.text ? " " : "") + b;
  }
  if (cur.text.trim() || cur.heading) out.push(cur);
  return out;
}

const STOP = new Set(["about", "our", "your", "this", "that", "from", "their", "they", "have", "has", "can", "will", "text", "the", "a", "an", "and", "or", "of", "to", "in", "for", "on", "is", "are", "with", "at", "by", "من", "في", "على", "و", "عن", "إلى"]);
const tokens = (s: string) => normalizeText(s).split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 2 && !STOP.has(t));

/**
 * Cited-passage finder: which section of the customer's page does an AI answer most likely draw on?
 * Score = share of the section's distinctive tokens (3+ chars, no stopwords) found in the answer, plus a heading bonus. Heuristic: a candidate, not proof.
 */
export function findCitedPassage(answerText: string, sections: PageSection[], minScore = 0.2): { index: number; heading: string | null; score: number; snippet: string } | null {
  const answer = new Set(tokens(answerText));
  let best: { index: number; score: number } | null = null;
  for (let index = 0; index < sections.length; index++) {
    const s = sections[index]!;
    const body = [...new Set(tokens(s.text))];
    if (body.length < 4) continue;
    const hit = body.filter((t) => answer.has(t)).length / body.length;
    const head = s.heading ? tokens(s.heading) : [];
    const bonus = head.length && head.every((t) => answer.has(t)) ? 0.15 : 0;
    const score = Math.min(1, hit + bonus);
    if (!best || score > best.score) best = { index, score };
  }
  if (!best || best.score < minScore) return null;
  const s = sections[best.index]!;
  return { index: best.index, heading: s.heading, score: Math.round(best.score * 100) / 100, snippet: s.text.slice(0, 200) };
}
