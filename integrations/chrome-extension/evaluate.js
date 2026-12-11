// DDSEO page check: turns the facts collected from a tab into a checklist. Pure functions (no DOM, no chrome.* calls) so they can be tested in Node.
// No score and no network: the popup collects the facts, this file only judges them.

export const AI_BOTS = ["GPTBot", "ChatGPT-User", "OAI-SearchBot", "ClaudeBot", "Claude-Web", "anthropic-ai", "PerplexityBot", "Google-Extended", "Applebot-Extended", "CCBot", "Bytespider", "Meta-ExternalAgent", "cohere-ai"];

/** Which AI crawlers the robots.txt blocks from the whole site. null robotsTxt = no robots.txt (everything allowed). */
export function aiBotAccess(robotsTxt, bots = AI_BOTS) {
  const groups = [];
  let cur = null, lastWasAgent = false;
  for (const raw of String(robotsTxt ?? "").split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const k = m[1].toLowerCase(), v = m[2].trim();
    if (k === "user-agent") { if (!lastWasAgent) { cur = { agents: [], rules: [] }; groups.push(cur); } cur.agents.push(v.toLowerCase()); lastWasAgent = true; continue; }
    lastWasAgent = false;
    if (cur && (k === "disallow" || k === "allow")) cur.rules.push([k, v]);
  }
  const pick = (bot) => groups.find((g) => g.agents.includes(bot.toLowerCase())) ?? groups.find((g) => g.agents.includes("*")) ?? null;
  return bots.map((bot) => {
    const g = pick(bot);
    if (!g) return { bot, status: "allowed", specific: false };
    const specific = g.agents.includes(bot.toLowerCase());
    const dis = g.rules.filter(([k, v]) => k === "disallow" && v !== ""), allowAll = g.rules.some(([k, v]) => k === "allow" && v === "/");
    const full = dis.some(([, v]) => v === "/" || v === "/*");
    return { bot, status: full && allowAll ? "allowed" : full ? "blocked" : dis.length ? "partly" : "allowed", specific };
  });
}

const T = {
  en: {
    title: "Title", titleMissing: "No title tag.", titleLen: (n) => `${n} characters${n < 20 ? ": short, say more about the page" : n > 65 ? ": long, Google may cut it" : ""}.`,
    desc: "Meta description", descMissing: "No meta description: Google will pick text from the page.", descLen: (n) => `${n} characters${n < 70 ? ": short" : n > 170 ? ": long, it will be cut" : ""}.`,
    h1: "Main heading (H1)", h1None: "No H1 found.", h1One: (t) => `One H1: "${t}"`, h1Many: (n) => `${n} H1 headings. Keep one.`,
    outline: "Heading order", outlineSkip: (a, b) => `The outline jumps from H${a} to H${b}.`, outlineOk: (n) => `${n} headings, in order.`, outlineNone: "No H2 or H3 headings: long pages read better with sections.",
    questions: "Question headings", questionsN: (n) => `${n} heading(s) phrased as a question: good for AI answers.`, questionsNone: "No question headings. Add the questions people ask, with a short answer under each.",
    canonical: "Canonical", canonicalMissing: "No canonical tag.", canonicalSelf: "Points to this page.", canonicalOther: (u) => `Points to another address: ${u}`,
    robots: "Indexing", indexable: "No noindex found.", noindex: "This page has noindex: search engines will not list it.",
    lang: "Language and direction", langOk: (l, d) => `lang="${l}", dir="${d}".`, langMissing: "No lang attribute on <html>.", rtlMissing: "Arabic page without dir=\"rtl\".", langMismatch: "Arabic text but the lang attribute is not Arabic.",
    hreflang: "Hreflang", hreflangNone: "None (fine for a single-language page).", hreflangN: (n) => `${n} alternate(s)`, hreflangSelf: "No self-reference: add the page itself to the set.", hreflangDefault: "No x-default.",
    schema: "Structured data (JSON-LD)", schemaNone: "No JSON-LD found.", schemaTypes: (t) => `Types: ${t}.`, schemaBad: (n) => `${n} block(s) are not valid JSON.`,
    og: "Social preview", ogOk: "og:title, og:description and og:image are present.", ogMissing: (m) => `Missing: ${m}.`,
    img: "Image alt text", imgOk: (n) => `${n} image(s), all have alt text.`, imgMissing: (a, n) => `${a} of ${n} image(s) have no alt attribute.`, imgNone: "No images.",
    ai: "AI crawlers in robots.txt", aiNoRobots: "No robots.txt found: nothing is blocked.", aiAll: "No AI crawler is blocked.", aiBlocked: (l) => `Blocked from the whole site: ${l}.`, aiUnknown: "robots.txt could not be read.",
    open: "Open in DDSEO", copy: "Copy report", noData: "This page cannot be checked (browser pages and the Chrome store are off limits).", checking: "Checking…",
    privacy: "Nothing is stored or sent. The free DDSEO check opens only when you press the button.",
  },
  ar: {
    title: "العنوان", titleMissing: "لا يوجد وسم title.", titleLen: (n) => `${n} حرفًا${n < 20 ? ": قصير، اذكر المزيد عن الصفحة" : n > 65 ? ": طويل وقد تقتطعه جوجل" : ""}.`,
    desc: "الوصف التعريفي", descMissing: "لا يوجد وصف تعريفي: ستختار جوجل نصًا من الصفحة.", descLen: (n) => `${n} حرفًا${n < 70 ? ": قصير" : n > 170 ? ": طويل وسيُقتطع" : ""}.`,
    h1: "العنوان الرئيسي (H1)", h1None: "لم يُعثر على H1.", h1One: (t) => `H1 واحد: "${t}"`, h1Many: (n) => `${n} عناوين H1. أبقِ واحدًا.`,
    outline: "ترتيب العناوين", outlineSkip: (a, b) => `يقفز التسلسل من H${a} إلى H${b}.`, outlineOk: (n) => `${n} عنوانًا بترتيب سليم.`, outlineNone: "لا توجد عناوين H2 أو H3: الصفحات الطويلة تُقرأ أفضل بأقسام.",
    questions: "عناوين على شكل أسئلة", questionsN: (n) => `${n} عنوان بصيغة سؤال: جيد لإجابات الذكاء الاصطناعي.`, questionsNone: "لا توجد عناوين أسئلة. أضف أسئلة الناس مع إجابة قصيرة تحت كل منها.",
    canonical: "الرابط الأساسي (canonical)", canonicalMissing: "لا يوجد وسم canonical.", canonicalSelf: "يشير إلى هذه الصفحة.", canonicalOther: (u) => `يشير إلى عنوان آخر: ${u}`,
    robots: "الفهرسة", indexable: "لا يوجد noindex.", noindex: "هذه الصفحة عليها noindex: لن تدرجها محركات البحث.",
    lang: "اللغة والاتجاه", langOk: (l, d) => `lang="${l}"، dir="${d}".`, langMissing: "لا توجد سمة lang على <html>.", rtlMissing: "صفحة عربية بدون dir=\"rtl\".", langMismatch: "النص عربي لكن سمة lang ليست عربية.",
    hreflang: "Hreflang", hreflangNone: "لا يوجد (مناسب لصفحة بلغة واحدة).", hreflangN: (n) => `${n} بديلًا`, hreflangSelf: "لا توجد إشارة للصفحة نفسها: أضفها إلى المجموعة.", hreflangDefault: "لا يوجد x-default.",
    schema: "البيانات المنظمة (JSON-LD)", schemaNone: "لم يُعثر على JSON-LD.", schemaTypes: (t) => `الأنواع: ${t}.`, schemaBad: (n) => `${n} كتلة ليست JSON صالحًا.`,
    og: "المعاينة الاجتماعية", ogOk: "og:title وog:description وog:image موجودة.", ogMissing: (m) => `ناقص: ${m}.`,
    img: "النص البديل للصور", imgOk: (n) => `${n} صورة، لكلها نص بديل.`, imgMissing: (a, n) => `${a} من ${n} صورة بلا سمة alt.`, imgNone: "لا توجد صور.",
    ai: "زواحف الذكاء الاصطناعي في robots.txt", aiNoRobots: "لا يوجد robots.txt: لا شيء محظور.", aiAll: "لا يُحظر أي زاحف ذكاء اصطناعي.", aiBlocked: (l) => `محظورة من الموقع كله: ${l}.`, aiUnknown: "تعذرت قراءة robots.txt.",
    open: "افتح في DDSEO", copy: "انسخ التقرير", noData: "لا يمكن فحص هذه الصفحة (صفحات المتصفح ومتجر كروم محظورة).", checking: "جارٍ الفحص…",
    privacy: "لا يُخزَّن ولا يُرسل شيء. يُفتح فحص DDSEO المجاني فقط عند ضغط الزر.",
  },
};
const ARABIC = /[ء-يٱ-ۓ]/g;

/** facts: { url, lang, dir, title, description, robotsMeta, canonical, h1: string[], headings: [{level,text}], hreflang: [{lang,href}], jsonld: [{ok, types}], og: {title,description,image}, images: {total, missingAlt}, bodyText } */
export function evaluate(facts, robotsTxt, lang = "en") {
  const t = T[lang === "ar" ? "ar" : "en"], out = [];
  const add = (id, status, title, detail) => out.push({ id, status, title, detail });
  const title = (facts.title ?? "").trim(), desc = (facts.description ?? "").trim();
  if (!title) add("title", "fail", t.title, t.titleMissing); else add("title", title.length < 20 || title.length > 65 ? "warn" : "pass", t.title, t.titleLen(title.length));
  if (!desc) add("description", "warn", t.desc, t.descMissing); else add("description", desc.length < 70 || desc.length > 170 ? "warn" : "pass", t.desc, t.descLen(desc.length));
  const h1 = facts.h1 ?? [];
  add("h1", h1.length === 1 ? "pass" : "fail", t.h1, h1.length === 0 ? t.h1None : h1.length === 1 ? t.h1One(h1[0].slice(0, 70)) : t.h1Many(h1.length));
  const hs = facts.headings ?? [];
  let skip = null; for (let i = 1; i < hs.length; i++) if (hs[i].level - hs[i - 1].level > 1) { skip = [hs[i - 1].level, hs[i].level]; break; }
  add("outline", hs.filter((h) => h.level >= 2).length === 0 ? "info" : skip ? "warn" : "pass", t.outline, hs.filter((h) => h.level >= 2).length === 0 ? t.outlineNone : skip ? t.outlineSkip(...skip) : t.outlineOk(hs.length));
  const q = hs.filter((h) => h.level >= 2 && /[?؟]\s*$/.test(h.text)).length;
  add("questions", q > 0 ? "pass" : "info", t.questions, q > 0 ? t.questionsN(q) : t.questionsNone);
  const cu = facts.canonical;
  add("canonical", !cu ? "warn" : "pass", t.canonical, !cu ? t.canonicalMissing : norm(cu) === norm(facts.url) ? t.canonicalSelf : t.canonicalOther(cu));
  const noindex = /noindex/i.test(facts.robotsMeta ?? "");
  add("robots", noindex ? "fail" : "pass", t.robots, noindex ? t.noindex : t.indexable);
  const arabic = ((facts.bodyText ?? "").match(ARABIC) ?? []).length > 40 || (facts.lang ?? "").toLowerCase().startsWith("ar");
  if (!facts.lang) add("lang", "warn", t.lang, t.langMissing);
  else if (arabic && (facts.dir ?? "").toLowerCase() !== "rtl") add("lang", "fail", t.lang, t.rtlMissing);
  else if (arabic && !facts.lang.toLowerCase().startsWith("ar")) add("lang", "warn", t.lang, t.langMismatch);
  else add("lang", "pass", t.lang, t.langOk(facts.lang, facts.dir || "ltr"));
  const hl = facts.hreflang ?? [];
  if (!hl.length) add("hreflang", "info", t.hreflang, t.hreflangNone);
  else { const self = hl.some((h) => norm(h.href) === norm(facts.url)), def = hl.some((h) => h.lang.toLowerCase() === "x-default"); add("hreflang", !self ? "warn" : !def ? "info" : "pass", t.hreflang, `${t.hreflangN(hl.length)}${!self ? ` · ${t.hreflangSelf}` : ""}${!def ? ` · ${t.hreflangDefault}` : ""}`); }
  const ld = facts.jsonld ?? [], bad = ld.filter((b) => !b.ok).length, types = [...new Set(ld.flatMap((b) => b.types ?? []))];
  add("schema", ld.length === 0 ? "info" : bad ? "fail" : "pass", t.schema, ld.length === 0 ? t.schemaNone : `${types.length ? t.schemaTypes(types.join(", ")) : ""}${bad ? ` ${t.schemaBad(bad)}` : ""}`.trim());
  const og = facts.og ?? {}, miss = ["title", "description", "image"].filter((k) => !og[k]).map((k) => `og:${k}`);
  add("og", miss.length ? "info" : "pass", t.og, miss.length ? t.ogMissing(miss.join(", ")) : t.ogOk);
  const im = facts.images ?? { total: 0, missingAlt: 0 };
  add("images", im.total === 0 ? "info" : im.missingAlt ? "warn" : "pass", t.img, im.total === 0 ? t.imgNone : im.missingAlt ? t.imgMissing(im.missingAlt, im.total) : t.imgOk(im.total));
  if (robotsTxt === undefined) add("ai", "info", t.ai, t.aiUnknown);
  else if (robotsTxt === null) add("ai", "pass", t.ai, t.aiNoRobots);
  else { const blocked = aiBotAccess(robotsTxt).filter((b) => b.status === "blocked").map((b) => b.bot); add("ai", blocked.length ? "warn" : "pass", t.ai, blocked.length ? t.aiBlocked(blocked.join(", ")) : t.aiAll); }
  return out;
}
const norm = (u) => { try { const x = new URL(u); return `${x.origin}${x.pathname.replace(/\/+$/, "")}${x.search}`; } catch { return String(u); } };

export const ddseoUrl = (pageUrl, lang = "en", base = "https://ddotsseo.com") => {
  let host = ""; try { host = new URL(pageUrl).hostname; } catch { return `${base}/${lang === "ar" ? "ar" : "en"}/free-ai-check`; }
  return `${base}/${lang === "ar" ? "ar" : "en"}/free-ai-check?site=${encodeURIComponent(host)}&utm_source=chrome_extension`;
};
export const reportText = (url, items) => `DDSEO page check: ${url}\n\n` + items.map((i) => `[${i.status.toUpperCase()}] ${i.title}: ${i.detail}`).join("\n");
export const STRINGS = T;
