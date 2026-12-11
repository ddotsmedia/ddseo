import type { TabGroup } from "@/components/nav";

const ar = (l: string, en: string, a: string) => (l === "ar" ? a : en);

/** Module sub-pages shown as tabs on the module's pages (RUN.md 2W). Paths are without the locale prefix. */
export function tabGroups(l: string): TabGroup[] {
  return [
    { match: ["/search-visibility", "/where-you-appear", "/aeo", "/citation-opportunities", "/platform-presence", "/ai-routine", "/search-console-reports"], tabs: [
      { href: "/search-visibility", label: ar(l, "Search visibility", "ظهورك في البحث") }, { href: "/where-you-appear", label: ar(l, "Where you can appear", "أين يمكنك الظهور") }, { href: "/aeo", label: ar(l, "Answer engine (AEO)", "محركات الإجابة (AEO)") },
      { href: "/citation-opportunities", label: ar(l, "AI citation opportunities", "فرص الذكر في الذكاء الاصطناعي") }, { href: "/platform-presence", label: ar(l, "Platform profiles", "ملفات المنصات") }, { href: "/search-console-reports", label: ar(l, "Search Console reports", "تقارير Search Console") }] },
    { match: ["/keywords", "/keyword-explorer", "/domain-overview", "/keyword-gap", "/keyword-lists", "/rank-tracker", "/keyword-map", "/backlinks", "/quick-wins", "/opportunities", "/competitor-watch"], tabs: [{ href: "/keywords", label: ar(l, "Keywords", "الكلمات المفتاحية") }, { href: "/keyword-explorer", label: ar(l, "Keyword explorer", "مستكشف الكلمات") }, { href: "/domain-overview", label: ar(l, "Domain overview", "نظرة على موقع") }, { href: "/keyword-gap", label: ar(l, "Keyword gap", "فجوة الكلمات") }, { href: "/keyword-lists", label: ar(l, "Saved lists", "القوائم المحفوظة") }, { href: "/rank-tracker", label: ar(l, "Rank tracker", "متتبع الترتيب") }, { href: "/keyword-map", label: ar(l, "Keyword map", "خريطة الكلمات") }, { href: "/quick-wins", label: ar(l, "Quick wins", "فرص سريعة") }, { href: "/opportunities", label: ar(l, "Opportunities", "الفرص") }, { href: "/competitor-watch", label: ar(l, "Competitor watch", "مراقبة المنافسين") }, { href: "/backlinks", label: ar(l, "Backlinks", "الروابط الخلفية") }] },
    { match: ["/geo", "/prompt-research"], tabs: [
      { href: "/geo", label: ar(l, "Overview", "نظرة عامة") }, { href: "/geo/prompts", label: ar(l, "Prompts", "الأسئلة") }, { href: "/geo/sources", label: ar(l, "Sources", "المصادر") },
      { href: "/geo/models", label: ar(l, "Models", "النماذج") }, { href: "/geo/competitors", label: ar(l, "Competitors", "المنافسون") }] },
    { match: ["/site-health", "/rendering", "/logs", "/changes", "/merge-planner", "/monitor", "/migration", "/redirects", "/fixes", "/client-audit"], tabs: [
      { href: "/site-health", label: ar(l, "Site health", "صحة الموقع") }, { href: "/monitor", label: ar(l, "Monitor", "المراقبة") }, { href: "/migration", label: ar(l, "Migration", "النقل") }, { href: "/merge-planner", label: ar(l, "Merge planner", "مخطط الدمج") }, { href: "/redirects", label: ar(l, "Redirect cleanup", "تنظيف التحويلات") }, { href: "/fixes", label: ar(l, "Speed and duplicate fixes", "إصلاحات السرعة والتكرار") }, { href: "/client-audit", label: ar(l, "Client audit", "تدقيق العميل") }, { href: "/rendering", label: ar(l, "Rendering and shopping", "العرض والتسوق") },
      { href: "/logs", label: ar(l, "Bot logs", "سجلات الزواحف") }, { href: "/changes", label: ar(l, "Changes", "التغييرات") }] },
    { match: ["/content", "/ai-actions", "/reputation", "/brand-voice", "/content-check"], tabs: [
      { href: "/content-check", label: ar(l, "Content checker", "فاحص المحتوى") },
      { href: "/content", label: ar(l, "Intelligence", "ذكاء المحتوى") }, { href: "/ai-actions", label: ar(l, "AI suggestions", "اقتراحات الذكاء الاصطناعي") }, { href: "/reputation", label: ar(l, "Reputation", "السمعة") }, { href: "/brand-voice", label: ar(l, "Brand voice", "صوت العلامة") }] },
    { match: ["/analytics", "/behaviour"], tabs: [{ href: "/analytics", label: ar(l, "Unified analytics", "التحليلات الموحدة") }, { href: "/behaviour", label: ar(l, "Visitor behaviour", "سلوك الزوار") }] },
  ];
}
