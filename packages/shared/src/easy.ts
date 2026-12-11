// Easy mode (plan 2X): plain-language fix guides, market detection, "Do this next", progress, weekly digest text.
// Pure functions only. Every guide has English and Arabic text.
export type Lang = "en" | "ar";
export type Bi = { en: string; ar: string };
export type Effort = "5min" | "30min" | "developer";

export interface FixGuide {
  what: Bi; why: Bi; steps: Bi[];
  /** Copy-ready code or text (language-neutral). */
  snippet?: string;
  wp?: Bi; shopify?: Bi;
  effort: Effort;
  /** True when one page can be re-checked alone (the rule looks only at that page). */
  pageLocal?: boolean;
}
export interface LocalGuide { what: string; why: string; steps: string[]; snippet?: string; wp?: string; shopify?: string; effort: Effort; pageLocal: boolean; generic: boolean }

const b = (en: string, ar: string): Bi => ({ en, ar });

export const FIX_GUIDES: Record<string, FixGuide> = {
  "arabic-dir-not-rtl": { effort: "5min", pageLocal: true,
    what: b("This Arabic page is not set to read from right to left.", "هذه الصفحة العربية غير مضبوطة على الاتجاه من اليمين إلى اليسار."),
    why: b("Without dir=rtl, punctuation, numbers, lists and forms are placed on the wrong side and the page looks broken.", "بدون dir=rtl تظهر علامات الترقيم والأرقام والقوائم والنماذج في الجهة الخاطئة وتبدو الصفحة معطوبة."),
    steps: [b("Add dir=\"rtl\" to the <html> element of Arabic pages.", "أضف dir=\"rtl\" إلى وسم <html> في الصفحات العربية."), b("Check the page on a phone, then run a new crawl.", "افحص الصفحة على الهاتف ثم شغّل زحفًا جديدًا.")],
    snippet: '<html lang="ar" dir="rtl">' },
  "arabic-lang-missing": { effort: "5min", pageLocal: true,
    what: b("This Arabic page does not declare that it is Arabic.", "هذه الصفحة العربية لا تعلن أن لغتها العربية."),
    why: b("Search engines, screen readers and translation tools use the lang attribute to choose the right language.", "تستخدم محركات البحث وقارئات الشاشة وأدوات الترجمة وسم lang لاختيار اللغة الصحيحة."),
    steps: [b("Set lang=\"ar\" (or ar-AE, ar-SA) on the <html> element.", "ضع lang=\"ar\" (أو ar-AE أو ar-SA) على وسم <html>."), b("Run a new crawl to confirm.", "شغّل زحفًا جديدًا للتأكد.")],
    snippet: '<html lang="ar" dir="rtl">' },
  "arabic-mixed-numerals": { effort: "30min",
    what: b("Arabic-Indic (٠١٢) and Western (012) digits are both used on this page.", "تُستخدم الأرقام الهندية (٠١٢) والغربية (012) معًا في هذه الصفحة."),
    why: b("Mixed numerals confuse readers and break copy, paste and search for prices, dates and phone numbers.", "تربك الأرقام المختلطة القارئ وتخرّب النسخ واللصق والبحث عن الأسعار والتواريخ وأرقام الهاتف."),
    steps: [b("Choose one style for the whole page.", "اختر نمطًا واحدًا للصفحة كلها."), b("Update prices, dates and phone numbers to match.", "حدّث الأسعار والتواريخ وأرقام الهاتف لتتوافق.")] },
  "arabic-font-not-declared": { effort: "30min",
    what: b("No web font that covers Arabic is loaded on this page.", "لا يوجد خط ويب يدعم العربية محمّل في هذه الصفحة."),
    why: b("Arabic text then uses the visitor's device font, which can look uneven or cramped.", "فيستخدم النص العربي خط جهاز الزائر وقد يبدو غير متناسق أو متزاحمًا."),
    steps: [b("Load an Arabic-capable font such as Cairo, Tajawal or IBM Plex Sans Arabic.", "حمّل خطًا يدعم العربية مثل Cairo أو Tajawal أو IBM Plex Sans Arabic."), b("Use font-display: swap so text shows while the font loads.", "استخدم font-display: swap ليظهر النص أثناء تحميل الخط.")],
    snippet: "@font-face { font-family: Cairo; src: url(/fonts/cairo.woff2) format('woff2'); font-display: swap; }" },
  "title-missing": { effort: "5min", pageLocal: true,
    what: b("This page has no title, so search engines and AI assistants have no headline for it.", "هذه الصفحة بلا عنوان، فلا يجد محرك البحث ولا المساعد الذكي عنوانًا لها."),
    why: b("The title is the clickable headline in Google and the first thing AI tools read to understand the page.", "العنوان هو السطر القابل للنقر في جوجل وأول ما تقرؤه أدوات الذكاء الاصطناعي لفهم الصفحة."),
    steps: [b("Write a title of 30 to 60 characters that says what the page is about.", "اكتب عنوانًا من 30 إلى 60 حرفًا يوضح موضوع الصفحة."), b("Put the main topic first and your brand name last.", "ضع الموضوع الرئيسي أولًا واسم علامتك أخيرًا."), b("Save, then press Mark as fixed to re-check this page.", "احفظ ثم اضغط تم الإصلاح لإعادة فحص هذه الصفحة.")],
    snippet: "<title>Main topic of the page | Your brand</title>",
    wp: b("In Yoast or Rank Math, open the page and fill in the SEO title.", "في Yoast أو Rank Math افتح الصفحة واملأ عنوان السيو."), shopify: b("Edit the page, then Search engine listing preview, then Page title.", "عدّل الصفحة ثم معاينة قائمة محرك البحث ثم عنوان الصفحة.") },
  "title-duplicate": { effort: "30min",
    what: b("Several pages share the same title.", "عدة صفحات تحمل العنوان نفسه."),
    why: b("Search engines cannot tell which page to show, and visitors see the same headline for different pages.", "لا يستطيع محرك البحث تحديد الصفحة التي سيعرضها، ويرى الزائر العنوان نفسه لصفحات مختلفة."),
    steps: [b("Open each listed page.", "افتح كل صفحة في القائمة."), b("Give each page its own title that names what is different about it.", "أعطِ كل صفحة عنوانها الخاص الذي يوضح ما يميزها."), b("Run a new crawl to confirm.", "شغّل زحفًا جديدًا للتأكد.")],
    wp: b("Use a title template in your SEO plugin, for example %%title%% | %%sitename%%.", "استخدم قالب عنوان في إضافة السيو مثل %%title%% | %%sitename%%."), shopify: b("Edit each product or page and change its Page title.", "عدّل كل منتج أو صفحة وغيّر عنوان الصفحة.") },
  "meta-description-missing": { effort: "5min", pageLocal: true,
    what: b("This page has no meta description.", "هذه الصفحة بلا وصف ميتا."),
    why: b("Google shows it under the title. Without it Google guesses, and the snippet is often weaker.", "تعرضه جوجل تحت العنوان. بدونه تخمّن جوجل وغالبًا يكون المقتطف أضعف."),
    steps: [b("Write 120 to 160 characters that promise what the visitor will get.", "اكتب من 120 إلى 160 حرفًا تعد الزائر بما سيجده."), b("Use the words people would search for, and end with a reason to click.", "استخدم الكلمات التي يبحث بها الناس وأنهِ بسبب للنقر."), b("Save and press Mark as fixed.", "احفظ ثم اضغط تم الإصلاح.")],
    snippet: '<meta name="description" content="One or two sentences that say what this page offers.">',
    wp: b("In your SEO plugin, fill in the Meta description box under the editor.", "في إضافة السيو املأ خانة وصف الميتا أسفل المحرر."), shopify: b("Edit the page, then Search engine listing preview, then Meta description.", "عدّل الصفحة ثم معاينة قائمة محرك البحث ثم وصف الميتا.") },
  "meta-description-duplicate": { effort: "30min",
    what: b("Several pages share the same meta description.", "عدة صفحات تحمل وصف الميتا نفسه."),
    why: b("Identical snippets make different pages look like the same page in results.", "تجعل المقتطفات المتطابقة الصفحات المختلفة تبدو كصفحة واحدة في النتائج."),
    steps: [b("Rewrite the description of each page so it describes only that page.", "أعد كتابة وصف كل صفحة ليصف تلك الصفحة فقط."), b("Run a new crawl to confirm.", "شغّل زحفًا جديدًا للتأكد.")] },
  "h1-missing": { effort: "5min", pageLocal: true,
    what: b("This page has no main heading (H1).", "هذه الصفحة بلا عنوان رئيسي (H1)."),
    why: b("The main heading tells visitors and machines what the page is about in one line.", "يخبر العنوان الرئيسي الزائر والآلة بموضوع الصفحة في سطر واحد."),
    steps: [b("Add one visible heading at the top of the page content.", "أضف عنوانًا مرئيًا واحدًا أعلى محتوى الصفحة."), b("Use the page's main topic in plain words.", "استخدم موضوع الصفحة الرئيسي بكلمات واضحة.")],
    snippet: "<h1>Main topic of the page</h1>",
    wp: b("In the editor, set the first heading block to Heading 1, or check that your theme prints the page title as H1.", "في المحرر اجعل أول كتلة عنوان من النوع H1 أو تأكد أن القالب يطبع عنوان الصفحة كـ H1."), shopify: b("Most themes print the page title as H1; if not, edit the theme's page template.", "معظم القوالب تطبع عنوان الصفحة كـ H1، وإن لم يحدث عدّل قالب الصفحة.") },
  "canonical-missing": { effort: "5min", pageLocal: true,
    what: b("This page does not say which web address is its main one.", "هذه الصفحة لا تحدد أي عنوان هو العنوان الرئيسي لها."),
    why: b("Without a canonical tag, copies of the page (with tracking codes, for example) can compete with each other.", "بدون وسم canonical قد تتنافس نسخ الصفحة (مثل الروابط ذات رموز التتبع) فيما بينها."),
    steps: [b("Add a canonical tag that points to this page's own clean address.", "أضف وسم canonical يشير إلى العنوان النظيف لهذه الصفحة نفسها."), b("Press Mark as fixed to re-check this page.", "اضغط تم الإصلاح لإعادة فحص هذه الصفحة.")],
    snippet: '<link rel="canonical" href="https://www.example.com/this-page/">',
    wp: b("Yoast and Rank Math add it automatically; check the plugin is active and the page is not excluded.", "تضيفه Yoast وRank Math تلقائيًا؛ تأكد أن الإضافة مفعّلة وأن الصفحة غير مستثناة."), shopify: b("Shopify adds canonical tags by default; check the theme still includes {{ canonical_url }}.", "تضيف Shopify وسم canonical افتراضيًا؛ تأكد أن القالب ما زال يتضمن {{ canonical_url }}.") },
  "canonical-multiple": { effort: "30min", pageLocal: true,
    what: b("This page declares more than one canonical address.", "هذه الصفحة تعلن أكثر من عنوان canonical."),
    why: b("Search engines ignore conflicting hints, so none of them works.", "تتجاهل محركات البحث الإشارات المتعارضة فلا تعمل أي منها."),
    steps: [b("Find which plugin or theme adds the extra tag.", "اعرف أي إضافة أو قالب يضيف الوسم الزائد."), b("Keep one canonical tag and remove the others.", "أبقِ وسم canonical واحدًا واحذف الباقي.")],
    wp: b("Usually two SEO plugins are active; turn one off.", "غالبًا تكون إضافتا سيو مفعّلتين؛ أوقف إحداهما.") },
  "canonical-target-not-ok": { effort: "30min",
    what: b("The canonical address of this page leads to an error, a redirect or a hidden page.", "عنوان canonical لهذه الصفحة يقود إلى خطأ أو إعادة توجيه أو صفحة مخفية."),
    why: b("Google then ignores the hint and may pick the wrong version of your page.", "تتجاهل جوجل الإشارة وقد تختار نسخة خاطئة من صفحتك."),
    steps: [b("Point the canonical at a working, indexable address, usually the page itself.", "اجعل canonical يشير إلى عنوان يعمل وقابل للفهرسة، وغالبًا الصفحة نفسها.")] },
  "http-error-status": { effort: "30min", pageLocal: true,
    what: b("This address shows an error page instead of content.", "هذا العنوان يعرض صفحة خطأ بدل المحتوى."),
    why: b("Visitors and search engines hit a dead end, and links to it are wasted.", "يصل الزوار ومحركات البحث إلى طريق مسدود وتضيع الروابط المشيرة إليه."),
    steps: [b("If the page should exist, bring it back.", "إن كان يجب أن توجد الصفحة فأعدها."), b("If it is gone for good, redirect it to the closest matching page.", "إن حُذفت نهائيًا فأعد توجيهها إلى أقرب صفحة مطابقة."), b("Update links that still point to it.", "حدّث الروابط التي ما زالت تشير إليها.")],
    snippet: "Redirect 301 /old-page/ https://www.example.com/new-page/",
    wp: b("Use the Redirection plugin or your SEO plugin's redirect manager.", "استخدم إضافة Redirection أو مدير التحويلات في إضافة السيو."), shopify: b("Online Store, Navigation, View URL Redirects, Create URL redirect.", "المتجر الإلكتروني ثم التنقل ثم عرض تحويلات الروابط ثم إنشاء تحويل.") },
  "broken-internal-link": { effort: "30min",
    what: b("Links on your site lead to pages that show an error.", "روابط في موقعك تقود إلى صفحات تعرض خطأ."),
    why: b("Visitors get stuck and search engines waste time on dead ends.", "يعلق الزوار وتضيع محركات البحث وقتها في طرق مسدودة."),
    steps: [b("Open the page that holds the link (shown in the list).", "افتح الصفحة التي تحتوي الرابط (تظهر في القائمة)."), b("Change the link to a working page, or remove it.", "غيّر الرابط إلى صفحة تعمل أو احذفه.")] },
  "redirect-chain": { effort: "developer",
    what: b("Some addresses redirect through two or more steps before reaching the page.", "بعض العناوين تُحوَّل عبر خطوتين أو أكثر قبل الوصول للصفحة."),
    why: b("Every extra step slows the page and loses a little search value.", "كل خطوة إضافية تبطئ الصفحة وتفقد بعض قيمة البحث."),
    steps: [b("Make the first address redirect straight to the final address.", "اجعل العنوان الأول يحوّل مباشرة إلى العنوان النهائي."), b("Update internal links to use the final address.", "حدّث الروابط الداخلية لتستخدم العنوان النهائي.")] },
  "internal-link-to-redirect": { effort: "30min",
    what: b("Links on your site point to addresses that redirect.", "روابط في موقعك تشير إلى عناوين تُحوَّل."),
    why: b("It works, but each click takes an extra step.", "تعمل لكن كل نقرة تأخذ خطوة إضافية."),
    steps: [b("Replace the link with the final address.", "استبدل الرابط بالعنوان النهائي.")] },
  "redirect-loop": { effort: "developer",
    what: b("These addresses redirect in a circle and never load.", "هذه العناوين تُحوَّل في حلقة ولا تفتح أبدًا."),
    why: b("Nobody can reach the page, including Google.", "لا أحد يصل للصفحة بمن فيهم جوجل."),
    steps: [b("Ask your developer to find the two rules that point at each other.", "اطلب من المطور إيجاد القاعدتين اللتين تشيران إلى بعضهما."), b("Remove one of them.", "احذف إحداهما.")] },
  "noindex-in-sitemap": { effort: "30min",
    what: b("Your sitemap lists pages that are marked do-not-index.", "خريطة موقعك تسرد صفحات موسومة بعدم الفهرسة."),
    why: b("The sitemap says one thing and the page says the opposite, which confuses search engines.", "الخريطة تقول شيئًا والصفحة تقول العكس، مما يربك محركات البحث."),
    steps: [b("Decide: should the page appear in Google? If yes, remove noindex. If no, remove it from the sitemap.", "قرر: هل يجب أن تظهر الصفحة في جوجل؟ إن نعم أزل noindex وإن لا أزلها من الخريطة.")] },
  "sitemap-url-not-200": { effort: "30min",
    what: b("Your sitemap lists addresses that do not load normally.", "خريطة موقعك تسرد عناوين لا تفتح بشكل طبيعي."),
    why: b("A sitemap should only list pages that work.", "يجب ألا تسرد الخريطة إلا الصفحات التي تعمل."),
    steps: [b("Remove the broken addresses from the sitemap, or fix the pages.", "أزل العناوين المعطلة من الخريطة أو أصلح الصفحات.")] },
  "image-alt-missing": { effort: "30min", pageLocal: true,
    what: b("Some images on this page have no description (alt text).", "بعض الصور في هذه الصفحة بلا وصف (نص بديل)."),
    why: b("Screen readers, Google Images and AI tools rely on it to understand the picture.", "يعتمد عليه قارئ الشاشة وصور جوجل وأدوات الذكاء الاصطناعي لفهم الصورة."),
    steps: [b("Describe each meaningful image in a short phrase.", "صف كل صورة مهمة بعبارة قصيرة."), b("Leave the alt text empty only for pure decoration.", "اترك النص البديل فارغًا للزينة فقط.")],
    snippet: '<img src="photo.jpg" alt="Short description of the photo">',
    wp: b("Media Library, click the image, fill in Alternative Text.", "مكتبة الوسائط ثم انقر الصورة واملأ النص البديل."), shopify: b("Products, click the image, Add alt text.", "المنتجات ثم انقر الصورة ثم أضف نصًا بديلًا.") },
  "https-mixed-content": { effort: "developer", pageLocal: true,
    what: b("This secure page loads some files over an insecure address.", "هذه الصفحة الآمنة تحمّل ملفات عبر عنوان غير آمن."),
    why: b("Browsers may block those files or show a warning, which hurts trust.", "قد تحجب المتصفحات تلك الملفات أو تعرض تحذيرًا يضر بالثقة."),
    steps: [b("Change every http:// image, script or style address to https://.", "غيّر كل عنوان صورة أو سكربت أو ستايل من http:// إلى https://.")] },
  "http-not-redirected-to-https": { effort: "developer",
    what: b("The insecure version of your site does not send visitors to the secure one.", "النسخة غير الآمنة من موقعك لا تحوّل الزوار إلى الآمنة."),
    why: b("Some visitors land on an unsafe page, and Google may index two copies.", "يصل بعض الزوار إلى صفحة غير آمنة وقد تفهرس جوجل نسختين."),
    steps: [b("Ask your host to add a site-wide redirect from http to https.", "اطلب من الاستضافة إضافة تحويل شامل من http إلى https.")],
    snippet: "return 301 https://$host$request_uri;" },
  "robots-txt-error": { effort: "developer",
    what: b("Your robots.txt file returns an error.", "ملف robots.txt لديك يعيد خطأ."),
    why: b("Crawlers do not know what they may visit, and some may stay away.", "لا تعرف الزواحف ما يُسمح لها بزيارته وقد يبتعد بعضها."),
    steps: [b("Make /robots.txt load with status 200.", "اجعل /robots.txt يفتح بحالة 200.")],
    snippet: "User-agent: *\nAllow: /\nSitemap: https://www.example.com/sitemap.xml" },
  "schema-organization-missing": { effort: "30min",
    what: b("Your home page does not tell machines who you are (no Organization data).", "صفحتك الرئيسية لا تعرّف الآلات بك (بلا بيانات Organization)."),
    why: b("AI assistants and Google use it to connect your name, logo and profiles to your site.", "تستخدمها المساعدات الذكية وجوجل لربط اسمك وشعارك وحساباتك بموقعك."),
    steps: [b("Add the snippet below to the home page and fill in your details.", "أضف المقتطف أدناه إلى الصفحة الرئيسية واملأ بياناتك.")],
    snippet: '<script type="application/ld+json">\n{"@context":"https://schema.org","@type":"Organization","name":"Your brand","url":"https://www.example.com/","logo":"https://www.example.com/logo.png","sameAs":["https://www.linkedin.com/company/your-brand"]}\n</script>',
    wp: b("Rank Math or Yoast: Search Appearance, Knowledge Graph, fill in the organisation.", "Rank Math أو Yoast: ظهور البحث ثم Knowledge Graph واملأ بيانات المنظمة."), shopify: b("Add the snippet in the theme's theme.liquid, inside head.", "أضف المقتطف في theme.liquid داخل head.") },
  "schema-json-invalid": { effort: "developer", pageLocal: true,
    what: b("The structured data on this page is broken.", "البيانات المنظمة في هذه الصفحة معطلة."),
    why: b("Broken data is ignored, so you lose rich results and clear signals to AI tools.", "تُتجاهل البيانات المعطلة فتخسر النتائج المميزة والإشارات الواضحة لأدوات الذكاء الاصطناعي."),
    steps: [b("Paste the markup into a JSON validator and fix the error (often a missing comma or quote).", "الصق الكود في مدقق JSON وأصلح الخطأ (غالبًا فاصلة أو علامة اقتباس ناقصة).")] },
  "schema-article-missing": { effort: "30min", pageLocal: true,
    what: b("This article has no Article structured data.", "هذا المقال بلا بيانات Article منظمة."),
    why: b("It helps search and AI tools see the author, date and headline.", "تساعد البحث وأدوات الذكاء الاصطناعي على معرفة الكاتب والتاريخ والعنوان."),
    steps: [b("Add Article markup with headline, author and dates.", "أضف وسم Article بالعنوان والكاتب والتواريخ.")],
    snippet: '<script type="application/ld+json">\n{"@context":"https://schema.org","@type":"Article","headline":"Title","author":{"@type":"Person","name":"Author"},"datePublished":"2026-01-01","dateModified":"2026-01-01"}\n</script>',
    wp: b("Yoast and Rank Math add Article data for posts; check the post type setting.", "تضيف Yoast وRank Math بيانات Article للتدوينات؛ تحقق من إعداد نوع المحتوى.") },
  "hreflang-missing-return": { effort: "developer",
    what: b("Your language versions do not link back to each other.", "نسخ اللغات لا ترتبط ببعضها."),
    why: b("Google ignores language links unless both pages point to each other.", "تتجاهل جوجل روابط اللغة ما لم تشر الصفحتان إلى بعضهما."),
    steps: [b("On every language version, list all versions including itself.", "في كل نسخة لغة اذكر كل النسخ بما فيها نفسها.")],
    snippet: '<link rel="alternate" hreflang="en" href="https://www.example.com/en/">\n<link rel="alternate" hreflang="ar" href="https://www.example.com/ar/">' },
  "hreflang-self-reference-missing": { effort: "developer",
    what: b("A language version does not list itself.", "نسخة لغة لا تذكر نفسها."),
    why: b("The set is incomplete, so Google may ignore it.", "المجموعة ناقصة وقد تتجاهلها جوجل."),
    steps: [b("Add the page's own address to its hreflang list.", "أضف عنوان الصفحة نفسها إلى قائمة hreflang.")] },
  "hreflang-x-default-missing": { effort: "30min",
    what: b("No default language page is set (x-default).", "لم تُحدد صفحة اللغة الافتراضية (x-default)."),
    why: b("Visitors from other countries may land on the wrong language.", "قد يصل زوار الدول الأخرى إلى لغة غير مناسبة."),
    steps: [b("Add an x-default link to the page you want for everyone else.", "أضف رابط x-default للصفحة التي تريدها لبقية الزوار.")],
    snippet: '<link rel="alternate" hreflang="x-default" href="https://www.example.com/">' },
  "ssl-expiry-soon": { effort: "developer",
    what: b("Your security certificate (HTTPS) expires soon.", "شهادة الأمان (HTTPS) تنتهي قريبًا."),
    why: b("When it expires, browsers show a scary warning and visitors leave.", "عند انتهائها تعرض المتصفحات تحذيرًا مخيفًا ويغادر الزوار."),
    steps: [b("Renew the certificate, or check that auto-renewal works.", "جدد الشهادة أو تأكد أن التجديد التلقائي يعمل.")] },
  "main-text-missing": { effort: "developer", pageLocal: true,
    what: b("This page has almost no text in its raw HTML.", "هذه الصفحة بلا نص تقريبًا في HTML الخام."),
    why: b("Many crawlers and AI tools do not run scripts, so they see an empty page.", "كثير من الزواحف وأدوات الذكاء الاصطناعي لا تشغّل السكربتات فترى صفحة فارغة."),
    steps: [b("Make the main text part of the HTML the server sends (server-side rendering).", "اجعل النص الرئيسي ضمن HTML الذي يرسله الخادم (عرض من جهة الخادم).")] },
  "eeat-author-missing": { effort: "5min", pageLocal: true,
    what: b("This article does not show who wrote it.", "هذا المقال لا يظهر من كتبه."),
    why: b("A named author builds trust with readers and with AI tools choosing sources.", "يبني الكاتب المسمّى الثقة لدى القراء وأدوات الذكاء الاصطناعي التي تختار المصادر."),
    steps: [b("Show the author's name near the title, with a link to a short bio.", "أظهر اسم الكاتب قرب العنوان مع رابط لنبذة قصيرة.")],
    wp: b("Make sure the theme shows the post author, and fill in the author's profile.", "تأكد أن القالب يعرض كاتب التدوينة واملأ ملف الكاتب.") },
  "visible-date-missing": { effort: "5min", pageLocal: true,
    what: b("This article shows no clear publish or update date.", "هذا المقال لا يظهر تاريخ نشر أو تحديث واضحًا."),
    why: b("Readers and AI tools prefer fresh, dated content.", "يفضل القراء وأدوات الذكاء الاصطناعي المحتوى الحديث المؤرخ."),
    steps: [b("Show the date in the page and mark it up as a time element.", "أظهر التاريخ في الصفحة ووسمه بعنصر time.")],
    snippet: '<time datetime="2026-01-01">1 January 2026</time>' },
  "breadcrumb-missing": { effort: "30min", pageLocal: true,
    what: b("Deep pages have no breadcrumb trail.", "الصفحات العميقة بلا مسار تنقل."),
    why: b("Breadcrumbs show where the page sits in your site, for people and for Google.", "يوضح مسار التنقل موقع الصفحة في موقعك للناس ولجوجل."),
    steps: [b("Turn on breadcrumbs in your theme or SEO plugin.", "فعّل مسار التنقل في القالب أو إضافة السيو.")],
    wp: b("Yoast or Rank Math: Breadcrumbs setting, then add the breadcrumb block.", "Yoast أو Rank Math: إعداد Breadcrumbs ثم أضف الكتلة.") },
  "ai-bot-meta-noindex": { effort: "5min", pageLocal: true,
    what: b("This page tells an AI crawler not to use it.", "هذه الصفحة تطلب من زاحف ذكاء اصطناعي ألا يستخدمها."),
    why: b("That AI assistant will never quote or recommend this page.", "لن يقتبس ذلك المساعد هذه الصفحة ولن يوصي بها."),
    steps: [b("If you want to appear in AI answers, remove the bot-specific noindex tag.", "إن أردت الظهور في إجابات الذكاء الاصطناعي فأزل وسم noindex الخاص بالروبوت.")] },
  "orphan-in-sitemap": { effort: "30min",
    what: b("These pages are in the sitemap but no page links to them.", "هذه الصفحات في الخريطة لكن لا صفحة تشير إليها."),
    why: b("Pages nobody links to look unimportant and are found late.", "تبدو الصفحات التي لا يربطها أحد غير مهمة ويتأخر اكتشافها."),
    steps: [b("Add a link to each page from a related page or a menu.", "أضف رابطًا لكل صفحة من صفحة ذات صلة أو من قائمة.")] },
  "broken-external-link": { effort: "30min",
    what: b("Your pages link to other websites that no longer work.", "صفحاتك تشير إلى مواقع أخرى لم تعد تعمل."),
    why: b("It frustrates readers and makes content look old.", "تزعج القراء وتجعل المحتوى يبدو قديمًا."),
    steps: [b("Replace the link with a working source or remove it.", "استبدل الرابط بمصدر يعمل أو احذفه.")] },
  "security-headers-missing": { effort: "developer",
    what: b("Your site does not send standard security headers.", "موقعك لا يرسل ترويسات الأمان القياسية."),
    why: b("They protect visitors against common attacks. This is information only, not a ranking factor.", "تحمي الزوار من هجمات شائعة. معلومة فقط وليست عامل ترتيب."),
    steps: [b("Ask your developer or host to add them.", "اطلب من المطور أو الاستضافة إضافتها.")] },
  "near-duplicate-content": { effort: "developer",
    what: b("Some pages are almost copies of each other.", "بعض الصفحات شبه نسخ من بعضها."),
    why: b("They compete with each other and dilute your strength.", "تتنافس فيما بينها وتضعف قوتك."),
    steps: [b("Merge them into one stronger page, or rewrite so each has its own purpose.", "ادمجها في صفحة أقوى أو أعد الكتابة ليكون لكل صفحة غرضها.")] },
  "soft-404-suspect": { effort: "30min",
    what: b("These pages look like error pages but say everything is fine.", "هذه الصفحات تبدو كصفحات خطأ لكنها تعلن أن كل شيء سليم."),
    why: b("Google may drop them and waste time on them.", "قد تسقطها جوجل وتهدر وقتها عليها."),
    steps: [b("Return a real 404 status, or put real content on the page.", "أعد حالة 404 حقيقية أو ضع محتوى حقيقيًا في الصفحة.")] },
  "sxo-cta-missing": { effort: "30min", pageLocal: true,
    what: b("This sales page has no clear button to act.", "صفحة البيع هذه بلا زر واضح للإجراء."),
    why: b("Visitors who are ready to buy or call have nowhere obvious to click.", "الزائر الجاهز للشراء أو الاتصال لا يجد مكانًا واضحًا للنقر."),
    steps: [b("Add one clear button such as Get a quote, Book now or Contact us.", "أضف زرًا واضحًا مثل اطلب عرضًا أو احجز الآن أو اتصل بنا.")] },
  "product-schema-incomplete": { effort: "30min",
    what: b("Product data is missing price, rating, brand or an ID.", "بيانات المنتج ينقصها السعر أو التقييم أو العلامة أو المعرّف."),
    why: b("Complete product data lets Google and AI shopping tools show your product properly.", "تتيح بيانات المنتج الكاملة لجوجل وأدوات التسوق الذكية عرض منتجك جيدًا."),
    steps: [b("Fill in the missing fields in your product template or plugin.", "املأ الحقول الناقصة في قالب المنتج أو الإضافة.")],
    shopify: b("Use a theme that outputs full Product data, or an app such as JSON-LD for SEO.", "استخدم قالبًا يخرج بيانات المنتج كاملة أو تطبيقًا مثل JSON-LD for SEO.") },
  "summary-block-missing": { effort: "5min", pageLocal: true,
    what: b("This article has no short summary at the top.", "هذا المقال بلا ملخص قصير في الأعلى."),
    why: b("A two-sentence answer at the top is what AI assistants quote.", "الجواب في جملتين أعلى الصفحة هو ما تقتبسه المساعدات الذكية."),
    steps: [b("Add a 2 to 3 sentence summary or key takeaways under the title.", "أضف ملخصًا من جملتين إلى ثلاث أو أهم النقاط تحت العنوان.")] },
  "extract-question-headings-missing": { effort: "30min", pageLocal: true,
    what: b("This article has no headings written as questions.", "هذا المقال بلا عناوين فرعية على شكل أسئلة."),
    why: b("People ask AI assistants questions; matching headings make your answer easy to find.", "يسأل الناس المساعدات الذكية أسئلة؛ والعناوين المطابقة تجعل إجابتك سهلة الإيجاد."),
    steps: [b("Turn two or three sub-headings into the questions your customers ask, and answer each in the next sentence.", "حوّل عنوانين أو ثلاثة إلى الأسئلة التي يطرحها عملاؤك وأجب في الجملة التالية.")] },
};

/** Rules whose result depends only on the page itself, so one page can be re-checked alone. */
export const PAGE_LOCAL_RULES: ReadonlySet<string> = new Set([...Object.entries(FIX_GUIDES).filter(([, g]) => g.pageLocal).map(([k]) => k), "dom-nodes-high", "html-size-high"]);

/** Guide for a rule in one language; unknown rules get a generic guide built from the rule's own recommendation. */
export function guideFor(ruleId: string, lang: Lang, fallback: { title?: string; recommendation?: string } = {}): LocalGuide {
  const g = FIX_GUIDES[ruleId];
  if (g) return { what: g.what[lang], why: g.why[lang], steps: g.steps.map((s) => s[lang]), snippet: g.snippet, wp: g.wp?.[lang], shopify: g.shopify?.[lang], effort: g.effort, pageLocal: PAGE_LOCAL_RULES.has(ruleId), generic: false };
  const ar = lang === "ar";
  const title = fallback.title ?? ruleId;
  return {
    what: ar ? `تم رصد مشكلة: ${title}.` : `We found an issue: ${title}.`,
    why: ar ? "تؤثر هذه المشكلة على قدرة محركات البحث وأدوات الذكاء الاصطناعي على فهم موقعك أو الوثوق به." : "This issue makes it harder for search engines and AI tools to understand or trust your site.",
    steps: [fallback.recommendation ?? (ar ? "اطلب من المطور مراجعة الصفحات المتأثرة." : "Ask your developer to review the affected pages."), ar ? "شغّل زحفًا جديدًا للتأكد من الإصلاح." : "Run a new crawl to confirm the fix."],
    effort: "developer", pageLocal: PAGE_LOCAL_RULES.has(ruleId), generic: true,
  };
}

export const EFFORT_LABEL: Record<Effort, Bi> = { "5min": b("5 minutes", "5 دقائق"), "30min": b("30 minutes", "30 دقيقة"), developer: b("Needs a developer", "يحتاج مطورًا") };

// ---- market detection (no network: the site's TLD and the UI language only)
const TLD_MARKET: Record<string, { country: string; lang: Lang }> = {
  ae: { country: "AE", lang: "en" }, sa: { country: "SA", lang: "ar" }, qa: { country: "QA", lang: "ar" }, kw: { country: "KW", lang: "ar" },
  om: { country: "OM", lang: "ar" }, bh: { country: "BH", lang: "ar" }, eg: { country: "EG", lang: "ar" }, jo: { country: "JO", lang: "ar" },
  lb: { country: "LB", lang: "ar" }, ma: { country: "MA", lang: "ar" }, uk: { country: "GB", lang: "en" }, us: { country: "US", lang: "en" },
};
/** Market and language for a new site. Defaults to the UAE; Arabic only when the TLD is Arabic-speaking or the UI is Arabic. Both stay editable. */
export function detectMarket(host: string, uiLocale: Lang = "en"): { country: string; lang: Lang; basis: string } {
  const tld = host.toLowerCase().replace(/\.$/, "").split(".").pop() ?? "";
  const hit = TLD_MARKET[tld];
  if (hit) return { ...hit, lang: uiLocale === "ar" ? "ar" : hit.lang, basis: `tld:.${tld}` };
  return { country: "AE", lang: uiLocale, basis: "default" };
}

/** Accepts "example.com" or "https://example.com/x" and returns the site root, or null when it is not a usable address. */
export function normaliseSite(raw: string): { rootUrl: string; host: string } | null {
  const s = raw.trim();
  if (!s || /\s/.test(s)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".")) return null;
    return { rootUrl: `${u.protocol}//${u.host}/`, host: u.hostname.toLowerCase().replace(/^www\./, "") };
  } catch { return null; }
}

// ---- "Do this next" and progress
export interface FindingLite { id: string; ruleId: string; severity: string; affected: number; title?: string | null }
const SEV_W: Record<string, number> = { critical: 8, high: 4, medium: 2, low: 1 };
const EFFORT_W: Record<Effort, number> = { "5min": 1, "30min": 2, developer: 4 };
const EFFORT_MIN: Record<Effort, number> = { "5min": 5, "30min": 30, developer: 240 };

/** The most valuable actions: severity weight and reach, divided by effort (quick wins first). Deterministic. */
export function doNext(findings: FindingLite[], lang: Lang = "en", limit = 3) {
  return findings
    .filter((f) => f.affected > 0 || f.severity === "critical")
    .map((f) => {
      const g = guideFor(f.ruleId, lang, { title: f.title ?? undefined });
      const score = ((SEV_W[f.severity] ?? 1) * (1 + Math.log10(1 + Math.max(0, f.affected)))) / EFFORT_W[g.effort];
      return { findingId: f.id, ruleId: f.ruleId, severity: f.severity, affected: f.affected, title: f.title ?? f.ruleId, headline: g.what, effort: g.effort, effortMinutes: EFFORT_MIN[g.effort], effortLabel: EFFORT_LABEL[g.effort][lang], score };
    })
    .sort((a, b2) => b2.score - a.score || a.findingId.localeCompare(b2.findingId))
    .slice(0, limit);
}

export interface ProgressPoint { at: string; open: number; resolved: number }
/** Share of critical and high issues fixed. null when no critical/high issue has ever been seen (never 0 or 100 by default). */
export function progressSummary(points: ProgressPoint[]) {
  if (!points.length) return { percent: null as number | null, open: null as number | null, resolved: null as number | null, trend: [] as number[] };
  const last = points[points.length - 1]!;
  const total = last.open + last.resolved;
  return { percent: total === 0 ? null : Math.round((last.resolved / total) * 100), open: last.open, resolved: last.resolved, trend: points.map((p) => (p.open + p.resolved === 0 ? 0 : Math.round((p.resolved / (p.open + p.resolved)) * 100))) };
}

// ---- fix list (CSV for developers)
export function fixListRows(items: { severity: string; title: string; affected: number; effort: Effort; urls: string[]; steps: string[] }[], lang: Lang = "en") {
  return items.map((i) => ({ severity: i.severity, issue: i.title, pages_affected: i.affected, effort: EFFORT_LABEL[i.effort][lang], how_to_fix: i.steps.join(" "), example_pages: i.urls.slice(0, 5).join(" ") }));
}

// ---- weekly email "Your SEO this week"
export function weeklyDigestText(o: { project: string; wins: { title: string; pages?: number }[]; todos: { title: string; effortLabel: string }[]; link: string; lang: Lang; extra?: string[] }): { subject: string; body: string } {
  const ar = o.lang === "ar";
  const wins = o.wins.slice(0, 3), todos = o.todos.slice(0, 3);
  const lines: string[] = [];
  lines.push(ar ? `هذا ملخص أسبوعك لموقع ${o.project}.` : `Here is your week for ${o.project}.`, "");
  lines.push(ar ? "أفضل 3 إنجازات" : "Top 3 wins");
  lines.push(...(wins.length ? wins.map((w, i) => `${i + 1}. ${w.title}${w.pages ? (ar ? ` (${w.pages} صفحة)` : ` (${w.pages} pages)`) : ""}`) : [ar ? "لا مشكلات حُلّت هذا الأسبوع بعد. ابدأ بالمهمة الأولى أدناه." : "No issues were fixed this week yet. Start with the first to-do below."]));
  lines.push("", ar ? "أهم 3 مهام" : "Top 3 to-dos");
  lines.push(...(todos.length ? todos.map((t, i) => `${i + 1}. ${t.title} - ${t.effortLabel}`) : [ar ? "لا مهام عاجلة. أحسنت." : "Nothing urgent. Well done."]));
  if (o.extra?.length) lines.push(...o.extra);
  lines.push("", `${ar ? "افتح لوحتك" : "Open your dashboard"}: ${o.link}`, "", ar ? "لإيقاف هذا البريد افتح الإعدادات وأوقف الملخص الأسبوعي." : "To stop this email, open Settings and turn off the weekly summary.");
  return { subject: ar ? `موقعك هذا الأسبوع: ${o.project}` : `Your SEO this week: ${o.project}`, body: lines.join("\n") };
}
