/** Plain-language wording for the five instant-check results (en/ar). Short sentences, no jargon on first view. */
export type CheckStatus = "good" | "warn" | "bad" | "unknown";
export interface InstantCheck { id: "indexable" | "ai_crawlers" | "title_meta" | "mobile_speed" | "schema"; status: CheckStatus; facts: Record<string, string | number | boolean | null> }
type Lang = "en" | "ar";

const TITLES: Record<InstantCheck["id"], { en: string; ar: string }> = {
  indexable: { en: "Can Google find your home page?", ar: "هل يستطيع Google العثور على صفحتك الرئيسية؟" },
  ai_crawlers: { en: "Can AI assistants read your site?", ar: "هل تستطيع مساعدات الذكاء الاصطناعي قراءة موقعك؟" },
  title_meta: { en: "Are your title and description good?", ar: "هل العنوان والوصف جيدان؟" },
  mobile_speed: { en: "How fast is it on a phone?", ar: "ما سرعته على الهاتف؟" },
  schema: { en: "Do you tell search engines what your business is?", ar: "هل تخبر محركات البحث ما هو نشاطك؟" },
};

const len = (n: number | null | undefined, lo: number, hi: number, l: Lang) => (!n ? (l === "ar" ? "مفقود" : "missing") : n < lo ? (l === "ar" ? "قصير جداً" : "too short") : n > hi ? (l === "ar" ? "طويل جداً" : "too long") : l === "ar" ? "بطول مناسب" : "a good length");

export function explain(c: InstantCheck, l: Lang): { title: string; text: string } {
  const f = c.facts, n = (k: string) => (typeof f[k] === "number" ? (f[k] as number) : null);
  const title = TITLES[c.id][l];
  const unknown = l === "ar" ? "لم نتمكن من التأكد." : "We could not tell.";
  let text = unknown;
  switch (c.id) {
    case "indexable":
      if (c.status === "good") text = l === "ar" ? "نعم. الصفحة تفتح ولا شيء يطلب من Google تجاهلها." : "Yes. The page loads and nothing tells Google to skip it.";
      else if (c.status === "warn") text = l === "ar" ? "غالباً نعم. لم نتمكن من قراءة ملف robots.txt للتأكد." : "Probably. We could not read your robots.txt file to be sure.";
      else if (c.status === "bad") text = f.noindex ? (l === "ar" ? "لا. الصفحة تطلب من محركات البحث عدم فهرستها." : "No. The page asks search engines not to list it.") : f.robotsBlocked ? (l === "ar" ? "لا. ملف robots.txt يمنع Google من هذه الصفحة." : "No. Your robots.txt file keeps Google out of this page.") : (l === "ar" ? `لا. الصفحة ردّت بخطأ ${n("httpStatus")}.` : `No. The page answered with error ${n("httpStatus")}.`);
      break;
    case "ai_crawlers":
      if (c.status === "good") text = l === "ar" ? `نعم. لا يوجد حظر لأي من ${n("total")} زواحف ذكاء اصطناعي فحصناها.` : `Yes. None of the ${n("total")} AI crawlers we checked are blocked.`;
      else if (c.status === "warn") text = l === "ar" ? `جزئياً. ${n("blocked")} من ${n("total")} زواحف ذكاء اصطناعي محظورة.` : `Partly. ${n("blocked")} of ${n("total")} AI crawlers are blocked.`;
      else if (c.status === "bad") text = l === "ar" ? "لا. كل زواحف الذكاء الاصطناعي التي فحصناها محظورة." : "No. Every AI crawler we checked is blocked.";
      break;
    case "title_meta":
      if (c.status === "good") text = l === "ar" ? "نعم. العنوان والوصف موجودان وبطول مناسب." : "Yes. Both are there and a good length.";
      else if (c.status === "bad") text = l === "ar" ? "لا يوجد عنوان للصفحة الرئيسية." : "Your home page has no title.";
      else if (c.status === "warn") text = l === "ar" ? `العنوان ${len(n("titleLength"), 15, 65, l)}، والوصف ${len(n("descriptionLength"), 70, 170, l)}.` : `The title is ${len(n("titleLength"), 15, 65, l)} and the description is ${len(n("descriptionLength"), 70, 170, l)}.`;
      break;
    case "mobile_speed": {
      const ms = n("responseMs"), kb = n("pageKb");
      const tail = l === "ar" ? " (تقدير من زيارة واحدة، وليس اختباراً مخبرياً)" : " (estimated from one visit, not a lab test)";
      if (c.status === "good") text = (l === "ar" ? `سريع. ردّت الصفحة في ${ms} مللي ثانية وحجمها ${kb} كيلوبايت.` : `Fast. The page answered in ${ms} ms and is light (${kb} KB).`) + tail;
      else if (c.status === "warn") text = (f.viewport === false ? (l === "ar" ? "مقبول. لا توجد علامة عرض للهاتف في الصفحة." : "Fair. The page has no mobile viewport tag.") : l === "ar" ? `مقبول. ردّت في ${ms} مللي ثانية وحجمها ${kb} كيلوبايت؛ يمكن أن تكون أسرع.` : `Fair. It answered in ${ms} ms and is ${kb} KB; it could be faster.`) + tail;
      else if (c.status === "bad") text = (l === "ar" ? `بطيء. ردّت في ${ms} مللي ثانية وحجمها ${kb} كيلوبايت.` : `Slow. It answered in ${ms} ms and is ${kb} KB.`) + tail;
      break;
    }
    case "schema":
      if (c.status === "good") text = l === "ar" ? `نعم. وجدنا: ${f.types}.` : `Yes. We found: ${f.types}.`;
      else if (c.status === "warn") text = l === "ar" ? "لم نجد. البيانات المنظمة تساعد البحث والذكاء الاصطناعي على فهم نشاطك." : "Not found. This helps search and AI understand your business.";
      break;
  }
  return { title, text };
}
