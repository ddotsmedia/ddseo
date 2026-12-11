/** Public read-only demo workspace: invented sample data for a fictional clinic. Never real customer data; always shown with the "Sample data" badge. */
type Bi = { en: string; ar: string };
export const DEMO = {
  site: "example-clinic.ae",
  progress: 62,
  doNext: [
    { title: { en: "Add a title to 4 pages", ar: "أضف عنوانًا لـ 4 صفحات" } as Bi, effort: { en: "5 minutes", ar: "5 دقائق" } as Bi },
    { title: { en: "Fix 2 broken internal links", ar: "أصلح رابطين داخليين معطلين" } as Bi, effort: { en: "30 minutes", ar: "30 دقيقة" } as Bi },
    { title: { en: "Let AI crawlers read your site (robots.txt)", ar: "اسمح لزواحف الذكاء بقراءة موقعك (robots.txt)" } as Bi, effort: { en: "Needs a developer", ar: "يحتاج مطورًا" } as Bi },
  ],
  severity: [["critical", 1], ["high", 4], ["medium", 9], ["low", 14]] as [string, number][],
  assistants: [
    { name: "ChatGPT", status: "recommends" }, { name: "Gemini", status: "mentions" }, { name: "Claude", status: "not_mentioned" }, { name: "Perplexity", status: "mentions" }, { name: "Google AI Overviews", status: "not_tested" },
  ],
  quickWins: [["dental implants dubai", "12", "+2"], ["teeth whitening cost", "14", "+4"], ["pediatric dentist near me", "18", "+8"]] as [string, string, string][],
  merge: { keep: "/services/dental-implants", from: ["/blog/implants-guide-old", "/implants-2019"] },
};
