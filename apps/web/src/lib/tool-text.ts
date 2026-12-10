/** Wording (en/ar) for the issue codes returned by the free-tool API. One place so both languages stay in step. */
export interface Issue { code: string; severity: "error" | "warn"; type?: string; prop?: string; value?: string }
type Fn = (i: Issue) => string;
export const ISSUE_TEXT: Record<string, { en: Fn; ar: Fn }> = {
  missing_required: { en: (i) => `${i.type}: required property “${i.prop}” is missing.`, ar: (i) => `${i.type}: الخاصية المطلوبة «${i.prop}» مفقودة.` },
  missing_recommended: { en: (i) => `${i.type}: recommended property “${i.prop}” is missing.`, ar: (i) => `${i.type}: الخاصية الموصى بها «${i.prop}» مفقودة.` },
  type_not_checked: { en: (i) => `${i.type}: we do not check this type's properties yet.`, ar: (i) => `${i.type}: لا نفحص خصائص هذا النوع بعد.` },
  empty_value: { en: (i) => `${i.type}: “${i.prop}” is empty.`, ar: (i) => `${i.type}: «${i.prop}» فارغة.` },
  missing_context: { en: () => "The block has no @context (use https://schema.org).", ar: () => "الكتلة بلا @context (استخدم https://schema.org)." },
  no_type: { en: () => "No @type found in this block.", ar: () => "لا يوجد @type في هذه الكتلة." },
  none_found: { en: () => "No hreflang links found on this page.", ar: () => "لا توجد روابط hreflang في هذه الصفحة." },
  bad_code: { en: (i) => `“${i.value}” is not a valid language code (use for example en, ar, ar-AE or x-default).`, ar: (i) => `«${i.value}» ليس رمز لغة صالحًا (استخدم مثلًا en أو ar أو ar-AE أو x-default).` },
  relative_url: { en: (i) => `“${i.value}” is not a full URL. hreflang needs absolute URLs.`, ar: (i) => `«${i.value}» ليس رابطًا كاملًا. يحتاج hreflang إلى روابط مطلقة.` },
  duplicate_lang: { en: (i) => `Language “${i.value}” is listed more than once.`, ar: (i) => `اللغة «${i.value}» مذكورة أكثر من مرة.` },
  no_self_reference: { en: () => "This page does not list itself. Each version should include its own link.", ar: () => "هذه الصفحة لا تدرج نفسها. يجب أن تتضمن كل نسخة رابطها." },
  no_x_default: { en: () => "No x-default link. It tells search engines which version to use for everyone else.", ar: () => "لا يوجد رابط x-default. وهو يحدد النسخة المستخدمة لبقية الزوار." },
  canonical_differs: { en: (i) => `The canonical points elsewhere (${i.value}). hreflang pages should usually be their own canonical.`, ar: (i) => `وسم canonical يشير إلى رابط آخر (${i.value}). الأصل أن تكون صفحات hreflang canonical لنفسها.` },
  no_h1: { en: () => "The file does not start with a # title.", ar: () => "الملف لا يبدأ بعنوان # ." },
  no_summary: { en: () => "No summary line (> …) under the title.", ar: () => "لا يوجد سطر ملخص (> …) تحت العنوان." },
  no_links: { en: () => "No Markdown links found.", ar: () => "لم نجد روابط Markdown." },
  looks_like_html: { en: () => "This looks like an HTML page, not a Markdown llms.txt file.", ar: () => "يبدو هذا صفحة HTML وليس ملف llms.txt بصيغة Markdown." },
};
export function issueText(i: Issue, locale: string): string {
  const f = ISSUE_TEXT[i.code];
  return f ? (locale === "ar" ? f.ar(i) : f.en(i)) : i.code;
}
