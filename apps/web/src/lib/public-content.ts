/** Public-site copy (en/ar). Legal documents are drafts until the owner reviews them. */
export type L = "en" | "ar";
export const t2 = <T,>(o: { en: T; ar: T }, l: string): T => (l === "ar" ? o.ar : o.en);

export interface PublicModule { slug: string; status: "available" | "soon"; title: { en: string; ar: string }; tagline: { en: string; ar: string }; points: { en: string[]; ar: string[] } }
export const PUBLIC_MODULES: PublicModule[] = [
  { slug: "seo", status: "available", title: { en: "SEO", ar: "تحسين محركات البحث" }, tagline: { en: "Rankings, search demand and Google Search Console in one view.", ar: "الترتيب والطلب على البحث وبيانات Google Search Console في عرض واحد." },
    points: { en: ["Track keywords by country, language and device", "Search Console queries joined to pages", "Missing data is shown as missing, never as zero"], ar: ["تتبّع الكلمات المفتاحية حسب الدولة واللغة والجهاز", "ربط استعلامات Search Console بالصفحات", "البيانات الناقصة تظهر كناقصة وليست صفرًا"] } },
  { slug: "aeo", status: "available", title: { en: "AEO — answer engines", ar: "AEO — محركات الإجابة" }, tagline: { en: "Win featured snippets, People Also Ask and AI Overviews.", ar: "اكسب المقتطفات المميزة و«الأسئلة ذات الصلة» ونظرات الذكاء الاصطناعي." },
    points: { en: ["Answer visibility with a stated denominator", "Zero-click exposure and top-10 share", "Question ideas from real search data"], ar: ["ظهور الإجابات مع بيان المقام", "التعرّض بلا نقرات وحصة أفضل عشر نتائج", "أفكار أسئلة من بيانات بحث حقيقية"] } },
  { slug: "geo", status: "available", title: { en: "GEO — AI search visibility", ar: "GEO — الظهور في بحث الذكاء الاصطناعي" }, tagline: { en: "See if ChatGPT, Gemini, Perplexity and Google AI name and cite you.", ar: "اعرف هل تذكرك وتستشهد بك ChatGPT وGemini وPerplexity وGoogle AI." },
    points: { en: ["Prompt cohorts in Arabic and English", "Mention, citation and source share per surface", "Interface and API answers are never merged"], ar: ["مجموعات أسئلة بالعربية والإنجليزية", "الذكر والاستشهاد وحصة المصادر لكل منصة", "لا تُدمج إجابات الواجهة مع إجابات الـ API"] } },
  { slug: "ai-readiness", status: "available", title: { en: "AI readiness", ar: "جاهزية الذكاء الاصطناعي" }, tagline: { en: "Can AI crawlers read your site? Check the signals that matter.", ar: "هل تستطيع زواحف الذكاء الاصطناعي قراءة موقعك؟ افحص الإشارات المهمة." },
    points: { en: ["Per-bot robots.txt access (GPTBot, ClaudeBot, PerplexityBot…)", "llms.txt and structured-data presence", "Reported as evidence, not as a ranking factor"], ar: ["وصول كل زاحف عبر robots.txt", "وجود llms.txt والبيانات المنظمة", "تُعرض كأدلة وليست عامل ترتيب"] } },
  { slug: "sxo", status: "soon", title: { en: "SXO — search experience", ar: "SXO — تجربة البحث" }, tagline: { en: "Match page experience to what searchers actually want.", ar: "طابِق تجربة الصفحة مع ما يريده الباحثون فعلًا." },
    points: { en: ["Intent-to-page fit", "Core Web Vitals field data", "Friction signals from your analytics"], ar: ["ملاءمة النية للصفحة", "بيانات Core Web Vitals الميدانية", "إشارات الاحتكاك من التحليلات"] } },
  { slug: "local-seo", status: "soon", title: { en: "Local SEO", ar: "SEO المحلي" }, tagline: { en: "Google Business Profile, citations and local packs for UAE businesses.", ar: "ملف النشاط التجاري والإشارات والنتائج المحلية للأعمال في الإمارات." },
    points: { en: ["Profile completeness and consistency", "Local pack tracking", "Arabic and English listings"], ar: ["اكتمال الملف واتساقه", "تتبّع النتائج المحلية", "قوائم بالعربية والإنجليزية"] } },
  { slug: "content", status: "soon", title: { en: "Content", ar: "المحتوى" }, tagline: { en: "Find gaps, refresh decaying pages, and write for answers.", ar: "اكتشف الفجوات وجدّد الصفحات المتراجعة واكتب للإجابات." },
    points: { en: ["Refresh queue from decay and rank loss", "Passages AI engines cite", "Briefs linked to evidence"], ar: ["قائمة تجديد من التراجع وفقدان الترتيب", "المقاطع التي تستشهد بها محركات الذكاء", "ملخصات مرتبطة بالأدلة"] } },
  { slug: "technical-audit", status: "available", title: { en: "Technical audit", ar: "الفحص التقني" }, tagline: { en: "A crawl that finds what blocks indexing, with evidence for every finding.", ar: "زحف يكتشف ما يعيق الفهرسة، مع دليل لكل ملاحظة." },
    points: { en: ["Versioned rules, severity and affected URLs", "A finding is resolved only after re-crawl", "HTML and PDF reports"], ar: ["قواعد بإصدارات ودرجة خطورة وروابط متأثرة", "لا تُغلق الملاحظة إلا بعد إعادة الزحف", "تقارير HTML وPDF"] } },
  { slug: "competitor", status: "soon", title: { en: "Competitor intelligence", ar: "تحليل المنافسين" }, tagline: { en: "Who wins the searches and AI answers you want.", ar: "من يفوز بعمليات البحث وإجابات الذكاء التي تريدها." },
    points: { en: ["Share of voice per surface", "Cited-source gaps", "Paid vs organic overlap"], ar: ["حصة الصوت لكل منصة", "فجوات المصادر المستشهد بها", "التداخل بين المدفوع والعضوي"] } },
  { slug: "analytics", status: "soon", title: { en: "Analytics", ar: "التحليلات" }, tagline: { en: "Connect search work to outcomes — as association, not proven cause.", ar: "اربط عمل البحث بالنتائج — كارتباط وليس سببًا مثبتًا." },
    points: { en: ["KPI targets and action outcomes", "Search Console, Bing and Clarity in one dashboard", "Monthly summary"], ar: ["أهداف KPI ونتائج الإجراءات", "Search Console وBing وClarity في لوحة واحدة", "ملخص شهري"] } },
];

export const HOME = {
  title: { en: "Know how you show up in search and in AI answers", ar: "اعرف كيف تظهر في البحث وفي إجابات الذكاء الاصطناعي" },
  sub: { en: "DDSEO audits your site, tracks rankings and measures whether ChatGPT, Gemini, Perplexity and Google AI mention and cite you — in Arabic and English.", ar: "يفحص DDSEO موقعك ويتتبع الترتيب ويقيس هل تذكرك ChatGPT وGemini وPerplexity وGoogle AI وتستشهد بك — بالعربية والإنجليزية." },
  ctaAudit: { en: "Run a free 50-page audit", ar: "افحص موقعك مجانًا (50 صفحة)" },
  ctaAi: { en: "Free AI visibility check", ar: "فحص مجاني للظهور في الذكاء الاصطناعي" },
  ctaLic: { en: "Request a free licence key", ar: "اطلب مفتاح ترخيص مجانيًا" },
  principles: { en: ["Every number says where it came from: observed, estimated or generated.", "Missing data is shown as missing, never as zero.", "Findings link to evidence and close only after a re-crawl."], ar: ["كل رقم يذكر مصدره: مرصود أو مقدَّر أو مُولَّد.", "البيانات الناقصة تظهر كناقصة وليست صفرًا.", "الملاحظات مرتبطة بأدلة ولا تُغلق إلا بعد إعادة الزحف."] },
};

export const METHODOLOGY = {
  title: { en: "Methodology", ar: "المنهجية" },
  intro: { en: "How DDSEO produces and labels its numbers.", ar: "كيف ينتج DDSEO أرقامه ويصنّفها." },
  sections: [
    { h: { en: "Information classes", ar: "فئات المعلومات" }, p: { en: "Every value is labelled observed (we saw it directly, for example in a crawl), estimated (a provider's model, with its methodology stated) or generated (written by AI, linked to the evidence it used). Estimates and generated text are never presented as observed facts.", ar: "كل قيمة موسومة: مرصودة (شاهدناها مباشرة مثل نتائج الزحف)، أو مقدَّرة (نموذج مزوّد مع بيان منهجيته)، أو مُولَّدة (كتبها الذكاء الاصطناعي مع ربطها بالأدلة). لا تُعرض التقديرات والنصوص المولَّدة كحقائق مرصودة." } },
    { h: { en: "Missing data is not zero", ar: "البيانات الناقصة ليست صفرًا" }, p: { en: "If a source fails, is refused or has no data, the metric shows that status and no value. A keyword outside the tracked depth is reported as not ranking within that depth, not as a position.", ar: "إذا فشل المصدر أو رُفض أو لم تتوفر بيانات، تعرض المقاييس الحالة دون قيمة. الكلمة خارج العمق المتتبَّع تُعرض كغير مرتبة ضمن ذلك العمق وليس كمركز." } },
    { h: { en: "Technical audit", ar: "الفحص التقني" }, p: { en: "A polite, robots-aware crawl checks versioned rules. Findings group affected URLs by page template, carry a severity and a confidence, and are resolved only when every affected URL was re-crawled successfully.", ar: "زحف مهذّب يحترم robots يفحص قواعد بإصدارات. تُجمَّع الروابط المتأثرة حسب قالب الصفحة وتحمل درجة خطورة وثقة، ولا تُغلق إلا بعد إعادة زحف ناجحة لكل رابط متأثر." } },
    { h: { en: "AI visibility", ar: "الظهور في الذكاء الاصطناعي" }, p: { en: "We send a fixed, versioned set of prompts to each AI surface and extract brand mentions and cited domains. Rates are shown with their denominator (successful answers) and collection coverage. Interface answers and API answers are separate series and are never merged. Answers vary between runs, so treat single results as samples.", ar: "نرسل مجموعة ثابتة بإصدارات من الأسئلة إلى كل منصة ذكاء اصطناعي ونستخرج ذكر العلامة والنطاقات المستشهد بها. تُعرض النسب مع المقام (الإجابات الناجحة) وتغطية الجمع. إجابات الواجهة وإجابات الـ API سلسلتان منفصلتان ولا تُدمجان. تختلف الإجابات بين التشغيلات لذا تُعامل النتيجة الواحدة كعيّنة." } },
    { h: { en: "Association, not cause", ar: "ارتباط لا سببية" }, p: { en: "When we show an outcome after an action, it is an association over time. It is not proof that the action caused the change.", ar: "عندما نعرض نتيجة بعد إجراء فهي ارتباط عبر الزمن وليست دليلًا على أن الإجراء سبّب التغيير." } },
    { h: { en: "llms.txt and AI-readiness signals", ar: "llms.txt وإشارات الجاهزية" }, p: { en: "We report whether signals such as llms.txt, structured data and AI-crawler access are present. They are evidence about readiness, not a ranking factor, and we do not combine them into a single invented score.", ar: "نبلّغ عن وجود إشارات مثل llms.txt والبيانات المنظمة والسماح لزواحف الذكاء. هي أدلة على الجاهزية وليست عامل ترتيب، ولا ندمجها في درجة واحدة مختلقة." } },
  ],
};

const DRAFT = { en: "Draft — owner review. Not legal advice; not yet in force.", ar: "مسودة — بانتظار مراجعة المالك. ليست استشارة قانونية ولم تدخل حيز التنفيذ بعد." };
export const LEGAL: Record<string, { title: { en: string; ar: string }; draft: { en: string; ar: string }; sections: { h: { en: string; ar: string }; p: { en: string; ar: string } }[] }> = {
  terms: { title: { en: "Terms of Service", ar: "شروط الخدمة" }, draft: DRAFT, sections: [
    { h: { en: "The service", ar: "الخدمة" }, p: { en: "DDSEO provides SEO and AI-search analysis tools. Results are informational and depend on third-party data sources.", ar: "يوفر DDSEO أدوات تحليل SEO والبحث بالذكاء الاصطناعي. النتائج للاسترشاد وتعتمد على مصادر بيانات خارجية." } },
    { h: { en: "Licence", ar: "الترخيص" }, p: { en: "Access requires a licence key. A free launch licence lasts 90 days and is limited to your organisation. After expiry the workspace is read-only.", ar: "يتطلب الوصول مفتاح ترخيص. الترخيص المجاني للإطلاق مدته 90 يومًا ومقصور على مؤسستك. بعد الانتهاء تصبح مساحة العمل للقراءة فقط." } },
    { h: { en: "Acceptable use", ar: "الاستخدام المقبول" }, p: { en: "Audit only sites you own or are authorised to audit. Do not misuse the service, resell it or attempt to bypass limits.", ar: "افحص فقط المواقع التي تملكها أو لديك تفويض بفحصها. لا تسئ استخدام الخدمة ولا تعد بيعها ولا تحاول تجاوز الحدود." } },
    { h: { en: "Liability and governing law", ar: "المسؤولية والقانون الواجب التطبيق" }, p: { en: "[Owner to complete: limitation of liability, governing law and jurisdiction in the UAE.]", ar: "[على المالك استكماله: حدود المسؤولية والقانون الواجب التطبيق والاختصاص القضائي في الإمارات.]" } },
  ] },
  privacy: { title: { en: "Privacy Policy (UAE PDPL)", ar: "سياسة الخصوصية (قانون حماية البيانات الشخصية الإماراتي)" }, draft: DRAFT, sections: [
    { h: { en: "What we collect", ar: "ما نجمعه" }, p: { en: "Account email and name, organisation and project details you enter, data from connectors you authorise (for example Google Search Console), and crawl results of your sites. For the free tools we keep only a hashed network address for rate limiting.", ar: "بريدك الإلكتروني واسمك وتفاصيل المؤسسة والمشاريع التي تدخلها وبيانات الموصلات التي تأذن بها (مثل Search Console) ونتائج زحف مواقعك. في الأدوات المجانية نحتفظ فقط بعنوان شبكة مُجزَّأ لتحديد المعدل." } },
    { h: { en: "Why and legal basis", ar: "الغرض والأساس النظامي" }, p: { en: "To provide the service you requested, secure it, and send service emails. Marketing email only with consent. [Owner to confirm legal bases under the UAE Federal Decree-Law No. 45 of 2021 (PDPL).]", ar: "لتقديم الخدمة التي طلبتها وتأمينها وإرسال رسائل الخدمة. البريد التسويقي بموافقتك فقط. [على المالك تأكيد الأسس النظامية بموجب المرسوم بقانون اتحادي رقم 45 لسنة 2021.]" } },
    { h: { en: "Your rights", ar: "حقوقك" }, p: { en: "You may ask to access, correct, export or delete your personal data, or withdraw consent, by contacting us. [Owner: contact address and data-protection officer details.]", ar: "يمكنك طلب الاطلاع على بياناتك الشخصية أو تصحيحها أو تصديرها أو حذفها أو سحب موافقتك بالتواصل معنا. [المالك: عنوان التواصل وبيانات مسؤول حماية البيانات.]" } },
    { h: { en: "Processors and transfers", ar: "المعالجون والنقل" }, p: { en: "We use hosting, email (Resend), bot protection (Cloudflare Turnstile) and data providers. [Owner to list processors and cross-border transfer safeguards.]", ar: "نستخدم الاستضافة والبريد (Resend) والحماية من الروبوتات (Cloudflare Turnstile) ومزودي البيانات. [على المالك سرد المعالجين وضمانات النقل خارج الدولة.]" } },
    { h: { en: "Security", ar: "الأمن" }, p: { en: "Tenant data is isolated per organisation, access tokens are encrypted, licence keys are stored only as hashes.", ar: "تُعزل بيانات كل مؤسسة، وتُشفَّر رموز الوصول، وتُخزَّن مفاتيح الترخيص كقيم مُجزَّأة فقط." } },
  ] },
  refund: { title: { en: "Refund Policy", ar: "سياسة الاسترداد" }, draft: DRAFT, sections: [
    { h: { en: "Free launch licence", ar: "ترخيص الإطلاق المجاني" }, p: { en: "The launch licence is free, so no refund applies.", ar: "ترخيص الإطلاق مجاني لذا لا ينطبق استرداد." } },
    { h: { en: "Paid plans", ar: "الخطط المدفوعة" }, p: { en: "[Owner to define: refund window, pro-rata rules and how to request a refund once paid plans exist.]", ar: "[على المالك تحديد: مدة الاسترداد وقواعد التناسب وطريقة طلب الاسترداد عند توفر الخطط المدفوعة.]" } },
  ] },
  "data-retention": { title: { en: "Data Retention", ar: "الاحتفاظ بالبيانات" }, draft: DRAFT, sections: [
    { h: { en: "While your licence is active", ar: "أثناء سريان الترخيص" }, p: { en: "Crawl data and observations are kept for the life of the project. Stored page evidence is kept 30 days; generated reports are kept 12 months.", ar: "تُحفظ بيانات الزحف والملاحظات طوال عمر المشروع. تُحفظ أدلة الصفحات 30 يومًا وتُحفظ التقارير المولَّدة 12 شهرًا." } },
    { h: { en: "After expiry", ar: "بعد الانتهاء" }, p: { en: "The workspace becomes read-only. We notify you, and your data is deleted 30 days after expiry unless the licence is renewed.", ar: "تصبح مساحة العمل للقراءة فقط. نرسل إشعارًا ونحذف بياناتك بعد 30 يومًا من الانتهاء ما لم يُجدَّد الترخيص." } },
    { h: { en: "Free tools", ar: "الأدوات المجانية" }, p: { en: "Free audit and AI-check results are held in memory for up to one hour and are not stored. Network addresses are kept only as a hash for rate limiting.", ar: "تُحفظ نتائج الفحص المجاني في الذاكرة حتى ساعة ولا تُخزَّن. تُحفظ عناوين الشبكة كقيمة مُجزَّأة فقط لتحديد المعدل." } },
    { h: { en: "Deletion requests", ar: "طلبات الحذف" }, p: { en: "You can ask us to delete your account and data at any time. [Owner: process and timeline.]", ar: "يمكنك طلب حذف حسابك وبياناتك في أي وقت. [المالك: الإجراء والمدة.]" } },
  ] },
};

/** Tool comparison: the questions worth asking ANY SEO / AI-visibility tool, with DDSEO's answer. No claims about named competitors (owner can add verified ones). */
export const COMPARE = {
  title: { en: "How to compare SEO and AI-visibility tools", ar: "كيف تقارن أدوات السيو وأدوات الظهور في الذكاء الاصطناعي" },
  intro: { en: "Ten questions to put to any tool before you trust its numbers, and how DDSEO answers each. Ask the same of every vendor, including us.", ar: "عشرة أسئلة اطرحها على أي أداة قبل أن تثق بأرقامها، وكيف يجيب عنها DDSEO. اطرحها على كل مورّد، ونحن منهم." },
  draft: { en: "Draft — owner review. Statements about DDSEO must be checked by the owner before publishing.", ar: "مسودة — بانتظار مراجعة المالك. يجب أن يراجع المالك العبارات عن DDSEO قبل النشر." },
  rows: [
    { q: { en: "Does a missing number show as zero?", ar: "هل يظهر الرقم الناقص كصفر؟" }, a: { en: "No. If a source fails or has no data, DDSEO shows a dash and the reason. Zero only ever means zero.", ar: "لا. إذا فشل المصدر أو لم تتوفر بيانات يعرض DDSEO شرطة وسبب ذلك. الصفر يعني صفرًا فقط." } },
    { q: { en: "Is every number labelled observed, estimated or connected?", ar: "هل كل رقم موسوم بأنه مرصود أو مقدَّر أو متصل؟" }, a: { en: "Yes, and estimates carry the provider's method. See the methodology page.", ar: "نعم، وتحمل التقديرات طريقة المزوّد. راجع صفحة المنهجية." } },
    { q: { en: "How is a fix proven?", ar: "كيف يثبت أن الإصلاح تم؟" }, a: { en: "A finding is resolved only after every affected page, and every page its evidence depends on, is re-crawled and passes.", ar: "لا يُغلق الاكتشاف إلا بعد إعادة زحف كل صفحة متأثرة وكل صفحة يعتمد عليها دليله ونجاحها." } },
    { q: { en: "Are AI answers sampled the same way every time?", ar: "هل تُؤخذ إجابات الذكاء الاصطناعي بالطريقة نفسها كل مرة؟" }, a: { en: "A fixed, versioned prompt set per market. Chat-interface results and model-API results are never merged.", ar: "مجموعة أسئلة ثابتة ومُرقَّمة لكل سوق. نتائج واجهة الدردشة ونتائج واجهة النموذج لا تُدمج أبدًا." } },
    { q: { en: "Is there one big score?", ar: "هل هناك درجة واحدة كبيرة؟" }, a: { en: "No composite score. Each stage of the journey (found, cited, visited, chosen) shows its own metric and source.", ar: "لا توجد درجة مركّبة. كل مرحلة (يُعثر عليك، تُذكر، تُزار، تُختار) تعرض مقياسها ومصدرها." } },
    { q: { en: "Does it claim an action caused a result?", ar: "هل يدّعي أن إجراءً سبّب نتيجة؟" }, a: { en: "No. Outcomes are labelled association over time, not proven cause.", ar: "لا. النتائج موسومة بأنها ارتباط عبر الزمن لا سببية مثبتة." } },
    { q: { en: "Where does AI-written text appear, and how is it checked?", ar: "أين يظهر النص المكتوب بالذكاء الاصطناعي وكيف يُتحقق منه؟" }, a: { en: "It is always labelled AI-written. In reports, every sentence cites the metrics behind it and is dropped if a number cannot be traced.", ar: "يوسم دائمًا بأنه مكتوب بالذكاء الاصطناعي. في التقارير تذكر كل جملة مقاييسها وتُحذف إن تعذّر تتبّع رقم فيها." } },
    { q: { en: "Does it make changes to your site on its own?", ar: "هل يعدّل موقعك من تلقاء نفسه؟" }, a: { en: "No. DDSEO reports and suggests. It does not publish or change your site automatically.", ar: "لا. يقدّم DDSEO تقارير واقتراحات، ولا ينشر ولا يغيّر موقعك تلقائيًا." } },
    { q: { en: "Can it handle Arabic and right-to-left?", ar: "هل يدعم العربية والكتابة من اليمين لليسار؟" }, a: { en: "Yes: the app, this site and AI-answer extraction (including Arabic brand names with attached prefixes) work in Arabic and English.", ar: "نعم: التطبيق وهذا الموقع واستخراج إجابات الذكاء الاصطناعي (بما فيها الأسماء العربية ببادئاتها) تعمل بالعربية والإنجليزية." } },
    { q: { en: "What does it cost to start?", ar: "كم تكلفة البدء؟" }, a: { en: "A free licence key gives 90 days with usage limits. No payment details are collected.", ar: "مفتاح ترخيص مجاني يمنحك 90 يومًا بحدود استخدام. لا نجمع بيانات دفع." } },
  ],
};

/** "Old SEO vs new SEO": retrieval → citation → trust → conversion, mapped to modules. */
export const OLD_NEW = {
  title: { en: "Old SEO vs new SEO", ar: "السيو القديم والسيو الجديد" },
  intro: { en: "Ranking on a results page still matters. But people now also get answers from AI assistants, so the work has four steps.", ar: "ما زال الترتيب في نتائج البحث مهمًا. لكن الناس يحصلون الآن على إجابات من مساعدي الذكاء الاصطناعي أيضًا، لذا للعمل أربع خطوات." },
  draft: { en: "Draft — owner review.", ar: "مسودة — بانتظار مراجعة المالك." },
  steps: [
    { k: { en: "1. Retrieval", ar: "1. الاسترجاع" }, old: { en: "Old: get crawled and indexed, then rank for keywords.", ar: "القديم: أن تُزحف وتُفهرس ثم تترتب على الكلمات." }, now: { en: "New: also be fetchable by AI crawlers, with clear, extractable text and structured data.", ar: "الجديد: وأن تكون متاحًا لزواحف الذكاء الاصطناعي بنص واضح قابل للاستخراج وبيانات منظّمة." }, modules: ["technical-audit", "ai-readiness", "seo"] },
    { k: { en: "2. Citation", ar: "2. الاستشهاد" }, old: { en: "Old: a blue link in position 1 to 10.", ar: "القديم: رابط أزرق في المركز 1 إلى 10." }, now: { en: "New: be named and cited inside the answer, for the questions your buyers ask.", ar: "الجديد: أن تُذكر وتُقتبس داخل الإجابة عن أسئلة مشتريك." }, modules: ["geo", "aeo"] },
    { k: { en: "3. Trust", ar: "3. الثقة" }, old: { en: "Old: links and keywords as signals.", ar: "القديم: الروابط والكلمات كإشارات." }, now: { en: "New: proof an assistant can verify: named authors, original data, case studies, consistent brand facts.", ar: "الجديد: دليل يستطيع المساعد التحقق منه: مؤلفون معروفون وبيانات أصلية ودراسات حالة وحقائق علامة متسقة." }, modules: ["content", "local-seo"] },
    { k: { en: "4. Conversion", ar: "4. التحويل" }, old: { en: "Old: count visits.", ar: "القديم: عدّ الزيارات." }, now: { en: "New: count the leads and revenue that come from search and from AI, side by side, without one made-up score.", ar: "الجديد: عدّ العملاء والإيراد من البحث ومن الذكاء الاصطناعي جنبًا إلى جنب بلا درجة مصطنعة." }, modules: ["sxo", "analytics"] },
  ],
};
