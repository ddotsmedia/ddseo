/** Rule-based extraction of brand mentions and cited domains from an AI answer. Output is class `generated`; analysts can correct it. */
export const EXTRACTOR_VERSION = "rules-v1";

export interface Extraction { mentions: string[]; mentionsBrand: boolean; citedDomains: string[]; extractor: string }

const AR_DIACRITICS = /[ً-ٰٟـ]/g;

/** Normalisation shared by aliases and answers: lowercase, strip Arabic diacritics/tatweel, unify alef/yaa/taa-marbuta forms, collapse whitespace. */
export function normalizeText(s: string): string {
  return s.normalize("NFKC").toLowerCase().replace(AR_DIACRITICS, "").replace(/[أإآ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/\s+/g, " ").trim();
}

const isWordChar = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

/** Whole-word occurrence (so "ace" does not match "place"). */
function containsAlias(hay: string, alias: string): boolean {
  let i = hay.indexOf(alias);
  while (i !== -1) {
    if (!isWordChar(hay[i - 1]) && !isWordChar(hay[i + alias.length])) return true;
    i = hay.indexOf(alias, i + 1);
  }
  return false;
}

export function domainOf(urlOrHost: string): string | null {
  try { return new URL(/^https?:\/\//i.test(urlOrHost) ? urlOrHost : `https://${urlOrHost}`).hostname.replace(/^www\./, "").toLowerCase(); } catch { return null; }
}

/** aliases: every spelling of the brand (Latin, Arabic, transliterated). Empty answer text is an extraction failure, not "no mention". */
export function extractAnswer(answerText: string | null, citations: { url: string }[], aliases: string[], competitors: string[] = []): Extraction | null {
  if (!answerText || !answerText.trim()) return null;
  const hay = normalizeText(answerText);
  const found = (list: string[]) => list.filter((a) => { const n = normalizeText(a); return n.length >= 2 && containsAlias(hay, n); });
  const brand = found(aliases);
  const comps = found(competitors);
  return {
    mentions: [...new Set([...brand, ...comps])].sort(),
    mentionsBrand: brand.length > 0,
    citedDomains: [...new Set(citations.map((c) => domainOf(c.url)).filter((d): d is string => !!d))].sort(),
    extractor: EXTRACTOR_VERSION,
  };
}
