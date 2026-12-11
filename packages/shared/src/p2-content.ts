// Post-launch P2 (plan 2T): content checker. A checklist for a draft or a page; there is deliberately no score.
import { scriptStats } from "./p2-arabic.js";

export interface DraftHeading { level: number; text: string; /** words in the first paragraph after this heading (null = none) */ firstParaWords: number | null; firstPara: string | null }
export interface DraftDoc {
  lang: string | null; dir: string | null; title: string | null;
  headings: DraftHeading[]; h1Count: number;
  /** paragraphs before the first heading after the H1 (the opening) */
  openingPara: string | null;
  text: string; wordCount: number;
  schemaTypes: string[];
  hasList: boolean; hasOrderedList: boolean; hasTable: boolean;
  priceText: boolean;
}

/** Plain pasted text: "#"-prefixed lines are headings, blank lines split paragraphs. */
export function docFromText(raw: string): DraftDoc {
  const blocks = raw.replace(/\r/g, "").split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const headings: DraftHeading[] = []; let opening: string | null = null, cur: DraftHeading | null = null, seenH1 = false; const body: string[] = [];
  for (const b of blocks) {
    const m = /^(#{1,6})\s+(.+)$/.exec(b.split("\n")[0]!) ;
    if (m && !b.includes("\n")) { cur = { level: m[1]!.length, text: m[2]!.trim(), firstParaWords: null, firstPara: null }; headings.push(cur); if (cur.level === 1) seenH1 = true; continue; }
    body.push(b);
    if (cur && cur.firstPara === null) { cur.firstPara = b; cur.firstParaWords = b.split(/\s+/).filter(Boolean).length; }
    else if (!cur && opening === null && !seenH1) opening = b;
    if (!cur && opening === null) opening = b;
  }
  if (opening === null && headings[0]?.firstPara) opening = headings[0].firstPara;
  const text = [...headings.map((h) => h.text), ...body].join("\n\n");
  return { lang: null, dir: null, title: headings.find((h) => h.level === 1)?.text ?? null, headings, h1Count: headings.filter((h) => h.level === 1).length, openingPara: opening, text, wordCount: text.split(/\s+/).filter(Boolean).length, schemaTypes: [], hasList: /^\s*([-*•]|\d+[.)])\s/m.test(raw), hasOrderedList: /^\s*\d+[.)]\s/m.test(raw), hasTable: /\|.+\|/.test(raw), priceText: /(?:[$€£] ?\d|\d ?(?:aed|usd|eur|gbp|sar|درهم|ريال)|(?:aed|usd|eur|gbp|sar) ?\d)/i.test(raw) };
}

export type CheckStatus = "pass" | "fail" | "info" | "unknown";
export interface BiText { en: string; ar: string }
export interface CheckItem { id: string; status: CheckStatus; title: BiText; detail: BiText; items?: string[] }
const bi = (en: string, ar: string): BiText => ({ en, ar });

const THROAT = /^(in today'?s|welcome to|in this (article|post|guide)|have you ever|are you looking|when it comes to|in the (fast|ever)|مرحبًا بك|في هذا (المقال|الدليل)|هل تبحث|في عالم اليوم|عندما يتعلق الأمر)/i;
const STOP = new Set("this that with from have been were will your their about which there would could should what when where than then them they also into more most some such only other these those very much many each just like over under between because while after before during".split(" "));
const AR_STOP = new Set(["التي", "الذي", "الذين", "هذا", "هذه", "ذلك", "تلك", "على", "عن", "من", "إلى", "في", "مع", "كان", "كانت", "يكون", "أو", "ثم", "لكن", "قد", "كل", "بعد", "قبل", "حيث", "عند", "بين", "منذ", "خلال", "أكثر", "أيضا", "أيضًا", "هناك", "الى"]);

/** Terms a draft is probably expected to mention: mid-sentence capitalised phrases, acronyms, and repeated content words (Arabic or Latin). Honest name: "terms", not entities. */
export function termCandidates(text: string): Map<string, number> {
  const out = new Map<string, number>(), add = (t: string) => out.set(t, (out.get(t) ?? 0) + 1);
  for (const m of text.matchAll(/(?<![.!?؟]\s)(?<!^)\b([A-Z][a-zA-Z]{2,}(?:\s+[A-Z][a-zA-Z]{2,}){0,3})\b/gm)) add(m[1]!.toLowerCase());
  for (const m of text.matchAll(/\b[A-Z]{2,6}\b/g)) add(m[0].toLowerCase());
  const freq = new Map<string, number>();
  for (const w of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) { if (w.length < 4 || STOP.has(w) || AR_STOP.has(w) || /^\d+$/.test(w)) continue; freq.set(w, (freq.get(w) ?? 0) + 1); }
  for (const [w, n] of freq) if (n >= 3) add(w);
  return out;
}
export function missingTerms(draft: string, competitors: string[], limit = 12): string[] {
  if (!competitors.length) return [];
  const own = draft.toLowerCase(), need = competitors.length >= 3 ? 2 : 1, tally = new Map<string, number>();
  for (const c of competitors) for (const t of termCandidates(c).keys()) tally.set(t, (tally.get(t) ?? 0) + 1);
  return [...tally].filter(([t, n]) => n >= need && !own.includes(t)).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([t]) => t);
}

export function suggestSchema(doc: DraftDoc): { type: "FAQPage" | "HowTo" | "Product" | "Article"; why: BiText } {
  const q = doc.headings.filter((h) => /[?؟]$/.test(h.text) && h.firstPara).length;
  if (doc.priceText && /(buy|price|add to cart|اشترِ|السعر|أضف إلى السلة|shop)/i.test(doc.text)) return { type: "Product", why: bi("A price and buying wording appear in the text.", "يظهر سعر وصياغة شراء في النص.") };
  if (q >= 3) return { type: "FAQPage", why: bi(`${q} question headings are followed by answers.`, `${q} عناوين أسئلة يليها إجابات.`) };
  if (doc.hasOrderedList || doc.headings.filter((h) => /^(step|الخطوة)\s*\d/i.test(h.text)).length >= 3) return { type: "HowTo", why: bi("The text is built from numbered steps.", "النص مبني على خطوات مرقمة.") };
  return { type: "Article", why: bi("A general explanatory text: describe it as an Article with author and dates.", "نص تعريفي عام: صِفه كمقال مع المؤلف والتواريخ.") };
}

export function checkContent(doc: DraftDoc, o: { competitorTexts?: string[]; competitorsGiven?: number } = {}): CheckItem[] {
  const out: CheckItem[] = [];
  // 1 headline
  out.push(doc.h1Count === 1 ? { id: "h1", status: "pass", title: bi("One main heading", "عنوان رئيسي واحد"), detail: bi("The draft has exactly one H1.", "المسودة فيها H1 واحد فقط.") }
    : { id: "h1", status: "fail", title: bi("One main heading", "عنوان رئيسي واحد"), detail: doc.h1Count === 0 ? bi("There is no H1. Add one line that says what the page answers.", "لا يوجد H1. أضف سطرًا يوضح ما تجيب عنه الصفحة.") : bi(`There are ${doc.h1Count} H1 headings. Keep one.`, `يوجد ${doc.h1Count} من عناوين H1. أبقِ واحدًا.`) });
  // 2 answer first
  if (!doc.openingPara) out.push({ id: "answer-first", status: "unknown", title: bi("Answer first", "الإجابة أولًا"), detail: bi("No opening paragraph was found to check.", "لم تُعثر على فقرة افتتاحية للفحص.") });
  else {
    const w = doc.openingPara.split(/\s+/).filter(Boolean).length, throat = THROAT.test(doc.openingPara.trim());
    out.push(!throat && w >= 15 && w <= 70 ? { id: "answer-first", status: "pass", title: bi("Answer first", "الإجابة أولًا"), detail: bi(`The opening gives a direct statement in ${w} words.`, `تقدّم الافتتاحية جملة مباشرة في ${w} كلمة.`) }
      : { id: "answer-first", status: "fail", title: bi("Answer first", "الإجابة أولًا"), detail: throat ? bi("The opening starts with a warm-up phrase. Start with the answer in one or two sentences, then explain.", "تبدأ الافتتاحية بعبارة تمهيدية. ابدأ بالإجابة في جملة أو جملتين ثم اشرح.") : w < 15 ? bi(`The opening is only ${w} words: say what the page answers and the key fact.`, `الافتتاحية ${w} كلمة فقط: اذكر ما تجيب عنه الصفحة والمعلومة الأساسية.`) : bi(`The opening is ${w} words. Tighten it to about 40 to 60 words with the answer up front.`, `الافتتاحية ${w} كلمة. اختصرها إلى 40–60 كلمة تبدأ بالإجابة.`) });
  }
  // 3 question headings
  const qh = doc.headings.filter((h) => h.level >= 2 && /[?؟]$/.test(h.text));
  out.push(qh.length >= 2 ? { id: "question-headings", status: "pass", title: bi("Question headings", "عناوين على شكل أسئلة"), detail: bi(`${qh.length} sub-headings are written as questions.`, `${qh.length} عناوين فرعية مكتوبة كأسئلة.`) }
    : doc.wordCount < 300 ? { id: "question-headings", status: "info", title: bi("Question headings", "عناوين على شكل أسئلة"), detail: bi("A short text does not need them. Longer guides do better with 2 or more questions people really ask.", "النص القصير لا يحتاجها. الأدلة الأطول تستفيد من سؤالين أو أكثر يسألهما الناس فعلًا.") }
      : { id: "question-headings", status: "fail", title: bi("Question headings", "عناوين على شكل أسئلة"), detail: bi("Add 2 or more sub-headings phrased as the questions your readers ask. Assistants lift answers from them.", "أضف عنوانين فرعيين أو أكثر بصيغة أسئلة القراء. تستخرج المساعدات الإجابات منها.") });
  const long = qh.filter((h) => (h.firstParaWords ?? 0) > 80);
  if (qh.length) out.push(long.length === 0 ? { id: "short-answers", status: "pass", title: bi("Short answers under questions", "إجابات قصيرة تحت الأسئلة"), detail: bi("Each question is followed by a paragraph of 80 words or fewer.", "تتبع كل سؤال فقرة من 80 كلمة أو أقل.") }
    : { id: "short-answers", status: "fail", title: bi("Short answers under questions", "إجابات قصيرة تحت الأسئلة"), detail: bi("Start these answers with 40 to 60 words, then add detail below.", "ابدأ هذه الإجابات بـ 40–60 كلمة ثم أضف التفاصيل بعدها."), items: long.map((h) => h.text) });
  // 4 terms vs top results
  const comps = o.competitorTexts ?? [];
  if (!comps.length) out.push({ id: "terms-vs-results", status: "unknown", title: bi("Terms the top results cover", "مصطلحات تغطيها النتائج الأولى"), detail: bi(`Add the addresses of 2 or 3 pages that rank for your topic${o.competitorsGiven ? ` (${o.competitorsGiven} could not be read)` : ""}. DDSEO then lists terms they use that your draft does not. Without them nothing is guessed.`, `أضف عناوين صفحتين أو ثلاث تتصدر موضوعك${o.competitorsGiven ? ` (تعذّرت قراءة ${o.competitorsGiven})` : ""}. سيعرض DDSEO المصطلحات التي تستخدمها ولا تذكرها مسودتك. بدونها لا نخمّن شيئًا.`) });
  else { const miss = missingTerms(doc.text, comps); out.push(miss.length === 0 ? { id: "terms-vs-results", status: "pass", title: bi("Terms the top results cover", "مصطلحات تغطيها النتائج الأولى"), detail: bi(`Your draft mentions the terms shared by the ${comps.length} pages compared.`, `تذكر مسودتك المصطلحات المشتركة في الصفحات الـ${comps.length} المقارَنة.`) }
    : { id: "terms-vs-results", status: "fail", title: bi("Terms the top results cover", "مصطلحات تغطيها النتائج الأولى"), detail: bi(`Used by the ${comps.length} page(s) compared and missing from your draft. Add the ones that fit; leave out the rest.`, `استخدمتها ${comps.length} صفحة مقارَنة وتغيب عن مسودتك. أضف ما يناسب ودع الباقي.`), items: miss }); }
  // 5 schema
  const s = suggestSchema(doc), has = doc.schemaTypes.includes(s.type);
  out.push({ id: "schema", status: doc.schemaTypes.length === 0 && doc.lang === null && doc.dir === null && !doc.title ? "info" : has ? "pass" : "info", title: bi("Structured data suggestion", "اقتراح البيانات المنظمة"), detail: bi(`${s.type}: ${s.why.en}${has ? " Already present." : " Not found in the page markup (a pasted draft has none yet)."} For machines only: Google no longer shows FAQ or HowTo rich results for most sites.`, `${s.type}: ${s.why.ar}${has ? " موجود بالفعل." : " غير موجود في وسوم الصفحة (المسودة الملصقة لا تحتوي أيًا منها بعد)."} للآلات فقط: لم تعد جوجل تعرض نتائج FAQ وHowTo المميزة لمعظم المواقع.`) });
  // 6 Arabic / RTL
  const st = scriptStats(doc.text), arabic = st.arabicShare >= 0.3 || (doc.lang ?? "").startsWith("ar");
  if (arabic) {
    const rtl = (doc.dir ?? "").toLowerCase() === "rtl";
    out.push(doc.dir === null && doc.lang === null ? { id: "rtl", status: "info", title: bi("Arabic: direction and language", "العربية: الاتجاه واللغة"), detail: bi("This is Arabic text. On the page, set lang=\"ar\" and dir=\"rtl\" on <html> (a pasted draft has no page attributes to check).", "هذا نص عربي. في الصفحة ضع lang=\"ar\" وdir=\"rtl\" على وسم <html> (المسودة الملصقة لا تحتوي سمات صفحة للفحص).") }
      : rtl && (doc.lang ?? "").startsWith("ar") ? { id: "rtl", status: "pass", title: bi("Arabic: direction and language", "العربية: الاتجاه واللغة"), detail: bi("lang=ar and dir=rtl are set.", "تم ضبط lang=ar وdir=rtl.") }
        : { id: "rtl", status: "fail", title: bi("Arabic: direction and language", "العربية: الاتجاه واللغة"), detail: bi(`The text is Arabic but ${!rtl ? "dir is not rtl" : ""}${!rtl && !(doc.lang ?? "").startsWith("ar") ? " and " : ""}${!(doc.lang ?? "").startsWith("ar") ? "lang is not ar" : ""}. Set lang="ar" dir="rtl" on <html>.`, `النص عربي لكن ${!rtl ? "الاتجاه ليس rtl" : ""}${!rtl && !(doc.lang ?? "").startsWith("ar") ? " و" : ""}${!(doc.lang ?? "").startsWith("ar") ? "اللغة ليست ar" : ""}. ضع lang="ar" dir="rtl" على <html>.`) });
    out.push(st.mixedNumerals ? { id: "numerals", status: "fail", title: bi("Arabic: numerals", "العربية: الأرقام"), detail: bi("Arabic-Indic and Western digits are mixed. Pick one style for the whole text.", "الأرقام الهندية والغربية مختلطة. اختر نمطًا واحدًا للنص كله.") }
      : { id: "numerals", status: "pass", title: bi("Arabic: numerals", "العربية: الأرقام"), detail: bi("One numeral style is used.", "يُستخدم نمط أرقام واحد.") });
    const latinMarks = (doc.text.match(/\p{Script=Arabic}[^.\n]{0,80}[?,]/gu) ?? []).length;
    out.push(latinMarks ? { id: "punctuation", status: "info", title: bi("Arabic: punctuation", "العربية: علامات الترقيم"), detail: bi(`${latinMarks} sentence(s) use a Latin ? or comma inside Arabic text. Use ؟ and ، instead.`, `${latinMarks} جملة تستخدم ? أو , لاتينيتين داخل نص عربي. استخدم ؟ و ، بدلًا منهما.`) } : { id: "punctuation", status: "pass", title: bi("Arabic: punctuation", "العربية: علامات الترقيم"), detail: bi("Arabic punctuation looks consistent.", "علامات الترقيم العربية تبدو متسقة.") });
    const lat = doc.text.split(/\s+/).filter((w) => /^[A-Za-z]{3,}$/.test(w)).length, ar = st.arabicWords;
    if (ar && lat / (ar + lat) > 0.25) out.push({ id: "mixed-script", status: "info", title: bi("Arabic: mixed Arabic and Latin words", "العربية: خلط الكلمات العربية واللاتينية"), detail: bi("Many Latin words sit inside Arabic text. Check the brand and product names read correctly from right to left, and add the Arabic spelling once.", "كلمات لاتينية كثيرة داخل نص عربي. تأكد أن أسماء العلامة والمنتجات تُقرأ بصورة صحيحة من اليمين لليسار، وأضف الكتابة العربية مرة واحدة.") });
  }
  out.push({ id: "length", status: "info", title: bi("Length", "الطول"), detail: bi(`${doc.wordCount} words. There is no right length: cover what the reader needs, then stop.`, `${doc.wordCount} كلمة. لا يوجد طول صحيح: غطِّ ما يحتاجه القارئ ثم توقف.`) });
  return out;
}
