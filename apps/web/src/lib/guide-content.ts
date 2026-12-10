/** In-app guide sections (Easy mode help). Each has an id so help links can point to /guide#id. */
export const GUIDE: { id: string; title: { en: string; ar: string }; body: { en: string[]; ar: string[] } }[] = [
  { id: "start", title: { en: "Start in one minute", ar: "ابدأ في دقيقة" },
    body: { en: ["Type your website address on the Overview page and press Check my website. DDSEO adds the site, detects the country and language, and starts the first check.", "The first check takes a few minutes. You can leave the page: the results will be there when you come back."], ar: ["اكتب عنوان موقعك في صفحة النظرة العامة واضغط افحص موقعي. يضيف DDSEO الموقع ويكتشف الدولة واللغة ويبدأ الفحص الأول.", "يستغرق الفحص الأول بضع دقائق. يمكنك مغادرة الصفحة وستجد النتائج عند عودتك."] } },
  { id: "do-next", title: { en: "Do this next", ar: "افعل هذا الآن" },
    body: { en: ["The card shows the three fixes that help most for the least effort. Effort is shown as 5 minutes, 30 minutes, or Needs a developer.", "Press Show me how to open the step-by-step fix."], ar: ["تعرض البطاقة أهم ثلاثة إصلاحات بأقل جهد. يظهر الجهد: 5 دقائق أو 30 دقيقة أو يحتاج مطورًا.", "اضغط أرني كيف لفتح الإصلاح خطوة بخطوة."] } },
  { id: "findings", title: { en: "Fixing an issue", ar: "إصلاح مشكلة" },
    body: { en: ["Each issue explains what is wrong, why it matters and how to fix it, with code you can copy and tips for WordPress and Shopify.", "After you fix it, press Mark as fixed and re-check this page. DDSEO fetches the page again and tells you if it is really fixed. Issues that need the whole site checked start a new check instead."], ar: ["تشرح كل مشكلة ما هي ولماذا تهم وكيف تصلحها مع كود يمكنك نسخه ونصائح لووردبريس وشوبيفاي.", "بعد الإصلاح اضغط تم الإصلاح وأعد فحص هذه الصفحة. يجلب DDSEO الصفحة مجددًا ويخبرك إن كانت أُصلحت فعلًا. المشكلات التي تحتاج فحص الموقع كله تبدأ فحصًا جديدًا."] } },
  { id: "progress", title: { en: "Your progress", ar: "تقدمك" },
    body: { en: ["Progress is the share of critical and high issues that are fixed. It starts empty until a check finds at least one such issue; it is never shown as 0% or 100% by default."], ar: ["التقدم هو نسبة المشكلات الحرجة والعالية التي أُصلحت. يبقى فارغًا حتى يجد الفحص مشكلة واحدة على الأقل، ولا يُعرض أبدًا كصفر أو مئة بالمئة افتراضيًا."] } },
  { id: "modes", title: { en: "Simple and Expert", ar: "مبسّط وخبير" },
    body: { en: ["Simple hides rule IDs, technical metrics and secondary tabs. Expert shows everything. Switch any time in the top bar; Simple is the default."], ar: ["يخفي المبسّط معرّفات القواعد والمقاييس التقنية والتبويبات الثانوية. يعرض الخبير كل شيء. بدّل في أي وقت من الشريط العلوي والافتراضي مبسّط."] } },
  { id: "search", title: { en: "Search and shortcuts", ar: "البحث والاختصارات" },
    body: { en: ["Press Ctrl+K (Cmd+K on Mac) to jump to any page, project or issue."], ar: ["اضغط Ctrl+K (أو Cmd+K على ماك) للانتقال إلى أي صفحة أو مشروع أو مشكلة."] } },
  { id: "share", title: { en: "Share and download", ar: "المشاركة والتنزيل" },
    body: { en: ["Share report copies a read-only link that works for 30 days. Turn share links off at any time.", "Download fix list gives your developer the issues, the steps and example pages as CSV or PDF."], ar: ["مشاركة التقرير تنسخ رابط قراءة فقط يعمل 30 يومًا. يمكنك إيقاف الروابط في أي وقت.", "تنزيل قائمة الإصلاحات يعطي المطور المشكلات والخطوات وأمثلة الصفحات بصيغة CSV أو PDF."] } },
  { id: "email", title: { en: "Weekly email", ar: "البريد الأسبوعي" },
    body: { en: ["Every Monday DDSEO sends Your SEO this week: your top 3 wins and top 3 to-dos. Turn it off in Settings."], ar: ["كل اثنين يرسل DDSEO موقعك هذا الأسبوع: أهم 3 إنجازات وأهم 3 مهام. أوقفه من الإعدادات."] } },
];
