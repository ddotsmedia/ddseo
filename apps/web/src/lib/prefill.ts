/** /free-ai-check?site=example.com: only a plain host name is accepted for pre-fill (same rule as the API's outreach links). */
export function prefillSite(raw: string | null | undefined): string | null {
  const s = String(raw ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  return /^(?=.{3,100}$)([a-z0-9؀-ۿ]([a-z0-9؀-ۿ-]*[a-z0-9؀-ۿ])?\.)+[a-z؀-ۿ]{2,24}$/.test(s) ? s : null;
}
export const ASSISTANT_TEXT: Record<string, { en: string; ar: string }> = {
  recommends: { en: "Recommends you", ar: "يوصي بك" }, mentions: { en: "Mentions you", ar: "يذكرك" }, not_mentioned: { en: "Not mentioned", ar: "لا يذكرك" }, not_tested: { en: "Not tested", ar: "لم يُختبر" },
};
export const TRUST_TICKS = [{ en: "Free · no card", ar: "مجاني · بلا بطاقة" }, { en: "About a minute", ar: "نحو دقيقة" }, { en: "Results show their evidence", ar: "النتائج تعرض أدلتها" }];
