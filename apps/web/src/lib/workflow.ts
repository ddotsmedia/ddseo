/** Easy mode home: Find / Write / Fix / Prove. Every link points to an existing page; no new data (plan 2S). */
export const WORKFLOW: { id: "find" | "write" | "fix" | "prove"; title: { en: string; ar: string }; sub: { en: string; ar: string }; links: { href: string; label: { en: string; ar: string } }[] }[] = [
  { id: "find", title: { en: "1. Find", ar: "1. اكتشف" }, sub: { en: "What people ask and where you can win.", ar: "ما يسأل عنه الناس وأين تستطيع الفوز." }, links: [
    { href: "/keywords", label: { en: "Questions and topic map", ar: "الأسئلة وخريطة المواضيع" } }, { href: "/geo/competitors", label: { en: "Rival pages", ar: "صفحات المنافسين" } },
    { href: "/quick-wins", label: { en: "Page-2 keywords", ar: "كلمات الصفحة الثانية" } }, { href: "/actions", label: { en: "Priority list", ar: "قائمة الأولويات" } }] },
  { id: "write", title: { en: "2. Write", ar: "2. اكتب" }, sub: { en: "Pages that answer clearly.", ar: "صفحات تجيب بوضوح." }, links: [
    { href: "/ai-actions", label: { en: "Briefs and drafts", ar: "الملخصات والمسودات" } }, { href: "/content", label: { en: "Refresh old pages", ar: "تحديث الصفحات القديمة" } }, { href: "/brand-voice", label: { en: "Voice check", ar: "فحص الصوت" } }] },
  { id: "fix", title: { en: "3. Fix", ar: "3. أصلح" }, sub: { en: "Titles, links, schema, speed.", ar: "العناوين والروابط والمخطط والسرعة." }, links: [
    { href: "/site-health", label: { en: "Site health", ar: "صحة الموقع" } }, { href: "/merge-planner", label: { en: "Merge duplicate pages", ar: "دمج الصفحات المتكررة" } }, { href: "/changes", label: { en: "Approved changes", ar: "التغييرات المعتمدة" } }] },
  { id: "prove", title: { en: "4. Prove", ar: "4. أثبت" }, sub: { en: "Did it work?", ar: "هل نجح؟" }, links: [
    { href: "/keywords", label: { en: "Ranks", ar: "الترتيب" } }, { href: "/geo", label: { en: "AI answers and sources", ar: "إجابات الذكاء ومصادرها" } }, { href: "/kpis", label: { en: "Leads and goals", ar: "العملاء والأهداف" } }, { href: "/experiments", label: { en: "Experiment log", ar: "سجل التجارب" } }] },
];
