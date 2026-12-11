// Post-launch P2 (plan 2T): Arabic-first page signals (presence/counts only; no scores).
export interface ArabicSignals {
  htmlLang: string | null;
  htmlDir: string | null;
  bodyDir: string | null;
  arabicWords: number;
  arabicShare: number;              // share of words written in Arabic script (0..1)
  indicDigits: number;              // Arabic-Indic and Eastern Arabic-Indic digits in the visible text
  westernDigits: number;
  fontDeclared: boolean;            // a web font known to cover Arabic is loaded, or an @font-face with an Arabic unicode-range
}
const AR_LETTER = /[ء-يٱ-ۓۺ-ۿݐ-ݿࢠ-ࣿﭐ-﷿ﹰ-﻿]/;
export const ARABIC_FONTS = /\b(cairo|tajawal|almarai|amiri|noto\s*(sans|naskh|kufi)\s*arabic|ibm\s*plex\s*sans\s*arabic|harmattan|scheherazade|lateef|changa|el\s*messiri|readex\s*pro|reem\s*kufi|markazi|mada|lalezar|baloo\s*bhaijaan|vazirmatn|alexandria|rubik|dubai|droid\s*arabic)\b/i;

/** Pure: derives the Arabic signals from already-extracted pieces. fontCss = inline <style> text and stylesheet/font link hrefs joined. */
export function arabicSignals(o: { htmlLang: string | null; htmlDir: string | null; bodyDir: string | null; text: string; fontCss: string }): ArabicSignals {
  const words = o.text.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const ar = words.filter((w) => AR_LETTER.test(w)).length;
  const indic = (o.text.match(/[٠-٩۰-۹]/g) ?? []).length, west = (o.text.match(/[0-9]/g) ?? []).length;
  const css = o.fontCss;
  const fontDeclared = ARABIC_FONTS.test(css) || /subset=arabic|unicode-range:[^;}]*U\+06/i.test(css);
  return { htmlLang: o.htmlLang?.toLowerCase().trim() || null, htmlDir: o.htmlDir?.toLowerCase().trim() || null, bodyDir: o.bodyDir?.toLowerCase().trim() || null, arabicWords: ar, arabicShare: words.length ? ar / words.length : 0, indicDigits: indic, westernDigits: west, fontDeclared };
}
