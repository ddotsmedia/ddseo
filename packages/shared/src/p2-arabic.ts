// Post-launch P2 (plan 2T): Arabic-first helpers: script stats, numeral mix, matching normalisation, transliterated brand variants. Pure.

const AR_RE = /[ء-يٱ-ۓۺ-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
export const isArabicWord = (w: string) => AR_RE.test(w);

export function scriptStats(text: string) {
  const words = text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const ar = words.filter(isArabicWord).length;
  const latin = words.filter((w) => /[A-Za-z]/.test(w)).length;
  const indic = (text.match(/[٠-٩۰-۹]/g) ?? []).length, western = (text.match(/[0-9]/g) ?? []).length;
  return { words: words.length, arabicWords: ar, latinWords: latin, arabicShare: words.length ? ar / words.length : 0, indicDigits: indic, westernDigits: western, mixedNumerals: indic >= 3 && western >= 3 };
}

/** Matching form: strips diacritics and tatweel, unifies alef/hamza, ya/alef maqsura, ta marbuta. Lower-cases Latin. */
export function normaliseArabic(s: string): string {
  return s.normalize("NFKC").replace(/[ً-ٰٟۖ-ۭـ]/g, "").replace(/[أإآٱ]/g, "ا").replace(/ى/g, "ي").replace(/ة/g, "ه").replace(/ؤ/g, "و").replace(/ئ/g, "ي").toLowerCase().replace(/\s+/g, " ").trim();
}

const LA2AR: [string, string][] = [["sh", "ش"], ["kh", "خ"], ["th", "ث"], ["gh", "غ"], ["dh", "ذ"], ["ch", "تش"], ["ph", "ف"], ["oo", "و"], ["ee", "ي"], ["ou", "و"], ["aa", "ا"], ["ai", "اي"], ["ay", "اي"], ["ck", "ك"], ["qu", "كو"],
  ["b", "ب"], ["c", "ك"], ["d", "د"], ["f", "ف"], ["g", "ج"], ["h", "ه"], ["j", "ج"], ["k", "ك"], ["l", "ل"], ["m", "م"], ["n", "ن"], ["p", "ب"], ["q", "ق"], ["r", "ر"], ["s", "س"], ["t", "ت"], ["v", "ف"], ["w", "و"], ["x", "كس"], ["y", "ي"], ["z", "ز"]];
const VOWELS = new Set(["a", "e", "i", "o", "u"]);
/** Rough phonetic Latin -> Arabic. withVowels adds long-vowel letters (ا و ي); without, only consonants and word-initial alef. Suggestions only: a person confirms them. */
export function latinToArabic(s: string, withVowels: boolean): string {
  const out: string[] = [];
  for (const word of s.toLowerCase().split(/[\s\-_.]+/).filter(Boolean)) {
    let i = 0, r = "";
    while (i < word.length) {
      const two = word.slice(i, i + 2), hit2 = LA2AR.find(([k]) => k.length === 2 && k === two);
      if (hit2) { r += hit2[1]; i += 2; continue; }
      const ch = word[i]!;
      if (VOWELS.has(ch)) { if (i === 0) r += ch === "u" || ch === "o" ? "او" : ch === "i" || ch === "e" ? "ا" : "ا"; else if (withVowels) r += ch === "o" || ch === "u" ? "و" : ch === "i" || ch === "e" ? "ي" : "ا"; i++; continue; }
      const hit = LA2AR.find(([k]) => k === ch); if (hit) r += hit[1]; i++;
    }
    if (r) out.push(r);
  }
  return out.join(" ");
}
const AR2LA: Record<string, string> = { "ا": "a", "أ": "a", "إ": "i", "آ": "aa", "ب": "b", "ت": "t", "ث": "th", "ج": "j", "ح": "h", "خ": "kh", "د": "d", "ذ": "dh", "ر": "r", "ز": "z", "س": "s", "ش": "sh", "ص": "s", "ض": "d", "ط": "t", "ظ": "z", "ع": "a", "غ": "gh", "ف": "f", "ق": "q", "ك": "k", "ل": "l", "م": "m", "ن": "n", "ه": "h", "ة": "a", "و": "w", "ي": "y", "ى": "a", "ؤ": "w", "ئ": "y", "ء": "" };
export function arabicToLatin(s: string, vowelStyle: boolean): string {
  return normaliseArabic(s).replace(/[ً-ٟ]/g, "").split("").map((c) => (vowelStyle && c === "و" ? "u" : vowelStyle && c === "ي" ? "i" : c in AR2LA ? AR2LA[c]! : c)).join("").replace(/\s+/g, " ").trim();
}

export interface VariantSuggestion { alias: string; script: "latin" | "arabic" | "transliterated"; reason: string }
/**
 * Spelling variants of a brand people may use in Arabic prompts and keywords: script switch, with/without long vowels, spaced/joined/hyphenated,
 * "al"/"ال" prefix, hamza/alef forms. Everything here is GENERATED guesswork (the brand owner knows the real spellings): the UI says so and the person confirms.
 */
export function brandVariants(brand: string, existing: string[] = []): VariantSuggestion[] {
  const b = brand.trim().replace(/\s+/g, " ");
  if (!b || b.length > 80) return [];
  const seen = new Set([b, ...existing].map((x) => normaliseArabic(x))), out: VariantSuggestion[] = [];
  const add = (alias: string, script: VariantSuggestion["script"], reason: string) => { const k = normaliseArabic(alias); if (alias && !seen.has(k)) { seen.add(k); out.push({ alias, script, reason }); } };
  if (isArabicWord(b)) {
    add(arabicToLatin(b, true), "transliterated", "Latin spelling (vowel style)"); add(arabicToLatin(b, false), "transliterated", "Latin spelling (consonant style)");
    if (/[أإآٱ]/.test(b)) add(b.replace(/[أإآٱ]/g, "ا"), "arabic", "alef without hamza");
    if (/ة/.test(b)) add(b.replace(/ة/g, "ه"), "arabic", "ta marbuta written as ha");
    if (/\s/.test(b)) add(b.replace(/\s/g, ""), "arabic", "written as one word");
    if (b.startsWith("ال")) add(b.replace(/^ال\s*/, ""), "arabic", "without ال"); else add(`ال${b}`, "arabic", "with ال");
  } else {
    add(latinToArabic(b, true), "transliterated", "Arabic spelling with long vowels"); add(latinToArabic(b, false), "transliterated", "Arabic spelling, consonants only");
    if (/\s/.test(b)) { add(b.replace(/\s+/g, ""), "latin", "written as one word"); add(b.replace(/\s+/g, "-"), "latin", "hyphenated"); }
    if (/[-_]/.test(b)) add(b.replace(/[-_]+/g, " "), "latin", "with spaces");
    if (/^al[\s-]/i.test(b)) add(b.replace(/^al[\s-]*/i, ""), "latin", "without the Al prefix"); else if (/\b(ai|ei)$/i.test(b) === false && b.split(" ").length === 1) add(`Al ${b}`, "latin", "with the Al prefix");
    if (/k/i.test(b)) add(b.replace(/k/gi, (m) => (m === "K" ? "C" : "c")), "latin", "k written as c");
    if (/c/i.test(b)) add(b.replace(/c/gi, (m) => (m === "C" ? "K" : "k")), "latin", "c written as k");
  }
  return out.slice(0, 12);
}

/** A tracked keyword or prompt for each spelling: base text with the brand swapped for its variant. Used to offer "also track this spelling". */
export function swapBrand(text: string, brand: string, variant: string): string | null {
  const i = text.toLowerCase().indexOf(brand.toLowerCase());
  return i < 0 ? null : `${text.slice(0, i)}${variant}${text.slice(i + brand.length)}`;
}
