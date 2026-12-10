import type { TabGroup } from "@/components/nav";

const ar = (l: string, en: string, a: string) => (l === "ar" ? a : en);

/** Module sub-pages shown as tabs on the module's pages (RUN.md 2W). Paths are without the locale prefix. */
export function tabGroups(l: string): TabGroup[] {
  return [
    { match: ["/keywords", "/backlinks"], tabs: [{ href: "/keywords", label: ar(l, "Keywords", "الكلمات المفتاحية") }, { href: "/backlinks", label: ar(l, "Backlinks", "الروابط الخلفية") }] },
    { match: ["/geo", "/prompt-research"], tabs: [
      { href: "/geo", label: ar(l, "Overview", "نظرة عامة") }, { href: "/geo/prompts", label: ar(l, "Prompts", "الأسئلة") }, { href: "/geo/sources", label: ar(l, "Sources", "المصادر") },
      { href: "/geo/models", label: ar(l, "Models", "النماذج") }, { href: "/geo/competitors", label: ar(l, "Competitors", "المنافسون") }] },
    { match: ["/site-health", "/rendering", "/logs", "/changes"], tabs: [
      { href: "/site-health", label: ar(l, "Site health", "صحة الموقع") }, { href: "/rendering", label: ar(l, "Rendering and shopping", "العرض والتسوق") },
      { href: "/logs", label: ar(l, "Bot logs", "سجلات الزواحف") }, { href: "/changes", label: ar(l, "Changes", "التغييرات") }] },
    { match: ["/content", "/ai-actions", "/reputation"], tabs: [
      { href: "/content", label: ar(l, "Intelligence", "ذكاء المحتوى") }, { href: "/ai-actions", label: ar(l, "AI suggestions", "اقتراحات الذكاء الاصطناعي") }, { href: "/reputation", label: ar(l, "Reputation", "السمعة") }] },
    { match: ["/analytics", "/behaviour"], tabs: [{ href: "/analytics", label: ar(l, "Unified analytics", "التحليلات الموحدة") }, { href: "/behaviour", label: ar(l, "Visitor behaviour", "سلوك الزوار") }] },
  ];
}
