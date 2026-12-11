// Complete suite, chunk C4a (plan 2Z S7-S10). Pure helpers, no I/O. DDSEO never writes to a customer site: these build exports and proposals only.
import { pathOf, pathSimilarity } from "./p2-migration.js";
import { toCsv } from "./roadmap.js";

// ---- S7 Redirect and 404 cleanup ------------------------------------------------------------

export interface RedirectPair { from: string; to: string }
export interface CollapsedRedirect { from: string; to: string; hops: number; status: 301 }
/** Collapses chains to one hop. Loops and chains that never end are reported, not exported. */
export function collapseRedirects(input: RedirectPair[]): { rows: CollapsedRedirect[]; loops: string[] } {
  const map = new Map<string, string>();
  for (const r of input) if (r.from && r.to && r.from !== r.to && !map.has(r.from)) map.set(r.from, r.to);
  const rows: CollapsedRedirect[] = [], loops: string[] = [];
  for (const from of map.keys()) {
    const seen = new Set<string>([from]);
    let cur = map.get(from)!, hops = 1, bad = false;
    while (map.has(cur)) {
      if (seen.has(cur) || hops >= 20) { bad = true; break; }
      seen.add(cur); cur = map.get(cur)!; hops++;
    }
    if (bad || seen.has(cur)) { loops.push(from); continue; }
    rows.push({ from, to: cur, hops, status: 301 });
  }
  return { rows, loops };
}

/** Pairs from a crawl's redirect chain (ordered URLs, first = requested URL, last = final). */
export const chainPairs = (chain: string[]): RedirectPair[] => chain.slice(1).map((to, i) => ({ from: chain[i]!, to }));

export const REDIRECT_FORMATS = ["nginx", "apache", "cloudflare", "vercel", "netlify", "wordpress"] as const;
export type RedirectFormat = (typeof REDIRECT_FORMATS)[number];
export interface RedirectExport { format: RedirectFormat; filename: string; contentType: string; body: string; rules: number; note: string }

/** One export per host platform. Rules come from collapsed rows only; a row without a target is never exported. */
export function redirectExport(rows: CollapsedRedirect[], format: RedirectFormat): RedirectExport {
  const esc = (s: string) => s.replace(/[.+?^$()[\]{}|\\]/g, "\\$&");
  const all = rows.filter((r) => r.to && r.from !== r.to);
  // Server rules match the path only (no query string), so query-string rows go to the full-URL formats only.
  const pathRows = all.filter((r) => !pathOf(r.from).includes("?"));
  const skipped = all.length - pathRows.length;
  const fullUrl = format === "cloudflare" || format === "wordpress";
  const list = fullUrl ? all : pathRows;
  const at = (f: string, body: string, filename: string, contentType: string, note: string): RedirectExport => ({ format, filename, contentType, body, rules: list.length, note: skipped && !fullUrl ? `${note} ${skipped} query-string URL(s) need the Cloudflare or WordPress export.` : note });
  switch (format) {
    case "nginx":
      return at("nginx", list.map((r) => `rewrite ^${esc(pathOf(r.from))}$ ${r.to} permanent;`).join("\n") + (list.length ? "\n" : ""), "ddseo-redirects.nginx.conf", "text/plain; charset=utf-8", "Paste inside the server block, then run nginx -t and reload. Hand this to your developer.");
    case "apache":
      return at("apache", list.map((r) => `Redirect 301 ${pathOf(r.from)} ${r.to}`).join("\n") + (list.length ? "\n" : ""), "ddseo-redirects.htaccess", "text/plain; charset=utf-8", "Add to .htaccess above the WordPress block, or to the vhost config.");
    case "cloudflare":
      return at("cloudflare", toCsv(list.map((r) => ({ redirect_source_url: r.from, redirect_target_url: r.to, status_code: 301, include_subdomains: "FALSE", subpath_matching: "FALSE", preserve_query_string: "FALSE", preserve_path_suffix: "FALSE" }))) || "redirect_source_url,redirect_target_url,status_code,include_subdomains,subpath_matching,preserve_query_string,preserve_path_suffix\r\n", "ddseo-redirects.cloudflare.csv", "text/csv; charset=utf-8", "Upload under Bulk Redirects in the Cloudflare dashboard.");
    case "vercel":
      return at("vercel", JSON.stringify({ redirects: list.map((r) => ({ source: pathOf(r.from), destination: r.to, permanent: true })) }, null, 2) + "\n", "ddseo-vercel.json", "application/json; charset=utf-8", "Merge the redirects array into vercel.json.");
    case "netlify":
      return at("netlify", list.map((r) => `${pathOf(r.from)} ${r.to} 301`).join("\n") + (list.length ? "\n" : ""), "ddseo-_redirects", "text/plain; charset=utf-8", "Save as _redirects in the publish folder.");
    case "wordpress":
      return at("wordpress", toCsv(list.map((r) => ({ source: pathOf(r.from), target: r.to, code: 301 }))) || "source,target,code\r\n", "ddseo-redirection.csv", "text/csv; charset=utf-8", "Import in the Redirection plugin (Import, CSV). Check the preview after import.");
  }
}

/** Best live page for a broken URL by path similarity. Null when nothing is close enough: a person chooses then. */
export function bestLiveTarget(broken: string, live: string[], min = 0.5): { to: string | null; score: number | null } {
  let best: string | null = null, score = -1;
  for (const u of live) { const s = pathSimilarity(pathOf(broken), pathOf(u)); if (s > score) { score = s; best = u; } }
  return score >= min && best ? { to: best, score } : { to: null, score: score < 0 ? null : score };
}

// ---- S8 Core Web Vitals fix list ----------------------------------------------------------------

export interface PsiAudit { id: string; savingsMs?: number | null; savingsBytes?: number | null }
export interface PsiPage { url: string; device: "mobile" | "desktop"; lcpMs?: number | null; cls?: number | null; inpMs?: number | null; audits: PsiAudit[] }
export type CwvRating = "good" | "needs_work" | "poor";
export const rateLcp = (v?: number | null): CwvRating | null => (v == null ? null : v <= 2500 ? "good" : v <= 4000 ? "needs_work" : "poor");
export const rateCls = (v?: number | null): CwvRating | null => (v == null ? null : v <= 0.1 ? "good" : v <= 0.25 ? "needs_work" : "poor");
export const rateInp = (v?: number | null): CwvRating | null => (v == null ? null : v <= 200 ? "good" : v <= 500 ? "needs_work" : "poor");

/** Lighthouse audit ids we turn into fixes. Order here is only the tie-breaker; the list is sorted by estimated saving. */
export const CWV_FIXES: Record<string, { area: string; en: string; ar: string }> = {
  "largest-contentful-paint-element": { area: "lcp", en: "Make the largest element (LCP) load first: preload it and do not lazy-load it", ar: "اجعل أكبر عنصر (LCP) يُحمَّل أولاً: حمّله مسبقاً ولا تؤخر تحميله" },
  "uses-optimized-images": { area: "images", en: "Compress and resize images", ar: "اضغط الصور وصغّرها" },
  "modern-image-formats": { area: "images", en: "Serve WebP or AVIF instead of JPEG or PNG", ar: "قدّم صيغ WebP أو AVIF بدلاً من JPEG أو PNG" },
  "image-size-responsive": { area: "images", en: "Serve images at the size they are shown", ar: "قدّم الصور بالحجم الذي تظهر به" },
  "offscreen-images": { area: "images", en: "Lazy-load images below the fold", ar: "أخّر تحميل الصور أسفل الشاشة الأولى" },
  "render-blocking-resources": { area: "render", en: "Inline critical CSS; defer other CSS and JavaScript", ar: "ضمّن CSS الحرج؛ وأجّل باقي CSS وJavaScript" },
  "unused-css-rules": { area: "css", en: "Remove unused CSS", ar: "أزل CSS غير المستخدم" },
  "unused-javascript": { area: "js", en: "Remove or split unused JavaScript", ar: "أزل أو قسّم JavaScript غير المستخدم" },
  "font-display": { area: "fonts", en: "Set font-display: swap and preload the main font", ar: "اضبط font-display: swap وحمّل الخط الرئيسي مسبقاً" },
  "server-response-time": { area: "server", en: "Reduce server response time (TTFB)", ar: "قلّل زمن استجابة الخادم (TTFB)" },
};

export interface CwvFix { fixId: string; area: string; text: string; estimatedSavingMs: number | null; estimatedSavingBytes: number | null; info_class: "estimated"; methodology: "psi-savings-v1" }
export interface CwvPageResult { url: string; device: string; status: "ok" | "no_data"; lcp: { ms: number | null; rating: CwvRating | null }; cls: { value: number | null; rating: CwvRating | null }; inp: { ms: number | null; rating: CwvRating | null }; fixes: CwvFix[]; info_class: "observed" }

/** Fixes for one page, ordered by estimated saving (unknown savings last, never counted as 0). Page without any metric and without audits is no_data. */
export function cwvFixes(p: PsiPage, lang: "en" | "ar" = "en"): CwvPageResult {
  const lcp = { ms: p.lcpMs ?? null, rating: rateLcp(p.lcpMs) }, cls = { value: p.cls ?? null, rating: rateCls(p.cls) }, inp = { ms: p.inpMs ?? null, rating: rateInp(p.inpMs) };
  const hasAny = lcp.ms != null || cls.value != null || inp.ms != null || p.audits.length > 0;
  const fixes: CwvFix[] = p.audits.filter((a) => CWV_FIXES[a.id]).map((a) => ({
    fixId: a.id, area: CWV_FIXES[a.id]!.area, text: CWV_FIXES[a.id]![lang], estimatedSavingMs: a.savingsMs ?? null, estimatedSavingBytes: a.savingsBytes ?? null, info_class: "estimated" as const, methodology: "psi-savings-v1" as const,
  }));
  fixes.sort((a, b) => (b.estimatedSavingMs ?? -1) - (a.estimatedSavingMs ?? -1) || (b.estimatedSavingBytes ?? -1) - (a.estimatedSavingBytes ?? -1) || a.fixId.localeCompare(b.fixId));
  return { url: p.url, device: p.device, status: hasAny ? "ok" : "no_data", lcp, cls, inp, fixes, info_class: "observed" };
}

/** Pages sorted worst first (poor LCP, then needs work, then no data at the end). */
export const cwvSort = (rows: CwvPageResult[]) => {
  const rank = (r: CwvPageResult) => (r.status === "no_data" ? 3 : [r.lcp.rating, r.cls.rating, r.inp.rating].includes("poor") ? 0 : [r.lcp.rating, r.cls.rating, r.inp.rating].includes("needs_work") ? 1 : 2);
  return [...rows].sort((a, b) => rank(a) - rank(b) || a.url.localeCompare(b.url));
};

/** Sample pages used until PAGESPEED_API_KEY exists. Labelled as sample by the API. */
export const CWV_SAMPLE: PsiPage[] = [
  { url: "https://example.com/", device: "mobile", lcpMs: 3900, cls: 0.02, inpMs: 180, audits: [{ id: "uses-optimized-images", savingsBytes: 480000, savingsMs: 620 }, { id: "modern-image-formats", savingsBytes: 310000, savingsMs: 300 }, { id: "render-blocking-resources", savingsMs: 450 }, { id: "font-display", savingsMs: 120 }] },
  { url: "https://example.com/products/chair", device: "mobile", lcpMs: 2300, cls: 0.31, inpMs: 240, audits: [{ id: "unused-javascript", savingsBytes: 210000, savingsMs: 380 }, { id: "image-size-responsive", savingsBytes: 90000 }] },
];

/** Parses a PageSpeed Insights v5 response (lighthouseResult) into the page shape. Missing audits are left out, never 0. */
export function parsePsi(json: any, device: "mobile" | "desktop" = "mobile"): PsiPage | null {
  const lr = json?.lighthouseResult;
  if (!lr?.audits) return null;
  const a = lr.audits as Record<string, { numericValue?: number; details?: { overallSavingsMs?: number; overallSavingsBytes?: number } }>;
  const num = (k: string) => (typeof a[k]?.numericValue === "number" ? a[k]!.numericValue! : null);
  const audits: PsiAudit[] = Object.keys(CWV_FIXES).filter((id) => a[id]).map((id) => ({ id, savingsMs: a[id]!.details?.overallSavingsMs ?? null, savingsBytes: a[id]!.details?.overallSavingsBytes ?? null }));
  return { url: String(lr.requestedUrl ?? json?.id ?? ""), device, lcpMs: num("largest-contentful-paint"), cls: num("cumulative-layout-shift"), inpMs: num("interaction-to-next-paint"), audits };
}

// ---- S9 Duplicate fixes ---------------------------------------------------------------------------

export interface DupUrl { url: string; status?: number | null; canonical?: string | null; inSitemap?: boolean | null; noindex?: boolean | null }
export interface CanonicalPlan { target: string | null; reason: string; members: { url: string; pointsTo: string | null }[]; info_class: "generated" }

/** Picks one canonical target per duplicate group: live 200, indexable, in the sitemap, no query string, lowercase, https, shortest path. Nothing is written to the site. */
export function canonicalPlan(group: DupUrl[]): CanonicalPlan | null {
  const urls = [...new Map(group.map((g) => [g.url, g])).values()];
  if (urls.length < 2) return null;
  const score = (u: DupUrl) => {
    let s = 0;
    if (u.status === 200) s += 8; else if (u.status == null) s += 0; else s -= 20;
    if (u.noindex !== true) s += 4;
    if (u.inSitemap === true) s += 3;
    if (u.canonical && u.canonical === u.url) s += 2;
    try { const x = new URL(u.url); if (x.search) s -= 3; if (x.protocol === "https:") s += 1; if (x.pathname !== x.pathname.toLowerCase()) s -= 2; s -= x.pathname.length / 1000; } catch { s -= 5; }
    return s;
  };
  const ranked = [...urls].sort((a, b) => score(b) - score(a) || a.url.localeCompare(b.url));
  const best = ranked[0]!;
  if (best.status != null && best.status !== 200) return { target: null, reason: "No member returns 200. A person must choose the target.", members: urls.map((u) => ({ url: u.url, pointsTo: null })), info_class: "generated" };
  const why = best.inSitemap === true ? "In the sitemap and returns 200" : best.status === 200 ? "Returns 200 with the shortest clean path" : "Shortest clean path (status not observed)";
  return { target: best.url, reason: why, members: ranked.slice(1).map((u) => ({ url: u.url, pointsTo: best.url })), info_class: "generated" };
}

// ---- Six-step client audit (S10) ------------------------------------------------------------------

export const AUDIT_STEPS = ["crawl", "speed", "titles", "content", "links", "plan"] as const;
export type AuditStepKey = (typeof AUDIT_STEPS)[number];
export type AuditSeverity = "critical" | "high" | "medium" | "low";
export interface AuditIssue { severity: AuditSeverity; count: number; title: string; fix: string; source: string }
export interface AuditStepInput { key: Exclude<AuditStepKey, "plan">; available: boolean; issues: AuditIssue[] }
export interface AuditStepOut { key: AuditStepKey; status: "ok" | "issues" | "no_data"; issueCount: number; top: AuditIssue[]; fix: string | null }
export interface ClientAudit { version: "client-audit-v1"; steps: AuditStepOut[]; plan: AuditIssue[]; info_class: "observed" }
const SEV: Record<AuditSeverity, number> = { critical: 4, high: 3, medium: 2, low: 1 };

/** Six steps in fixed order. Missing data is no_data (never "ok"). No overall score is produced. */
export function buildClientAudit(inputs: AuditStepInput[]): ClientAudit {
  const steps: AuditStepOut[] = AUDIT_STEPS.filter((k) => k !== "plan").map((k) => {
    const i = inputs.find((x) => x.key === k);
    const issues = (i?.issues ?? []).filter((x) => x.count > 0).sort((a, b) => SEV[b.severity] - SEV[a.severity] || b.count - a.count);
    if (!i?.available) return { key: k, status: "no_data", issueCount: 0, top: [], fix: null };
    return { key: k, status: issues.length ? "issues" : "ok", issueCount: issues.length, top: issues.slice(0, 3), fix: issues[0]?.fix ?? null };
  });
  const plan = steps.flatMap((s) => s.top).sort((a, b) => SEV[b.severity] - SEV[a.severity] || b.count - a.count).slice(0, 5);
  return { version: "client-audit-v1", steps: [...steps, { key: "plan", status: plan.length ? "issues" : steps.some((s) => s.status === "no_data") ? "no_data" : "ok", issueCount: plan.length, top: plan.slice(0, 3), fix: plan[0]?.fix ?? null }], plan, info_class: "observed" };
}

// ---- Plain labels + step mapping shared by the client audit, share link, print page and the free audit
/** Plain labels for the six-step audit. Issue text is English + Arabic here; rule titles stay in the rules pack. */
export const AUDIT_TEXT: Record<string, { en: string; ar: string; fixEn: string; fixAr: string }> = {
  "http-error-status": { en: "Pages return 4xx or 5xx", ar: "صفحات ترجع 4xx أو 5xx", fixEn: "Redirect or fix the broken pages (Redirect cleanup)", fixAr: "حوّل الصفحات المعطلة أو أصلحها (تنظيف التحويلات)" },
  "broken-internal-link": { en: "Internal links to error pages", ar: "روابط داخلية إلى صفحات خطأ", fixEn: "Update the links to point at a live page", fixAr: "حدّث الروابط لتشير إلى صفحة تعمل" },
  "redirect-loop": { en: "Redirect loops", ar: "حلقات تحويل", fixEn: "Break the loop so each URL ends on one page", fixAr: "اكسر الحلقة ليصل كل رابط إلى صفحة واحدة" },
  "redirect-chain": { en: "Redirect chains", ar: "سلاسل تحويل", fixEn: "Point the first URL straight at the final page (one hop)", fixAr: "وجّه الرابط الأول مباشرة إلى الصفحة النهائية (قفزة واحدة)" },
  "title-missing": { en: "Pages without a title", ar: "صفحات بلا عنوان", fixEn: "Write a unique title for each page", fixAr: "اكتب عنواناً فريداً لكل صفحة" },
  "title-duplicate": { en: "Duplicate titles", ar: "عناوين مكررة", fixEn: "Give each page its own title (Duplicate fixes)", fixAr: "امنح كل صفحة عنواناً خاصاً (إصلاح التكرار)" },
  "meta-description-missing": { en: "Pages without a meta description", ar: "صفحات بلا وصف ميتا", fixEn: "Write a short description for each key page", fixAr: "اكتب وصفاً قصيراً لكل صفحة مهمة" },
  "meta-description-duplicate": { en: "Duplicate meta descriptions", ar: "أوصاف ميتا مكررة", fixEn: "Write a unique description for each page", fixAr: "اكتب وصفاً فريداً لكل صفحة" },
  "thin-page-vs-template": { en: "Thin pages", ar: "صفحات ضعيفة المحتوى", fixEn: "Add useful text or merge the page (Merge planner)", fixAr: "أضف محتوى مفيداً أو ادمج الصفحة (مخطط الدمج)" },
  "thin-collection-page": { en: "Thin category pages", ar: "صفحات فئات ضعيفة", fixEn: "Add a short intro and the key questions to each category", fixAr: "أضف مقدمة قصيرة وأسئلة أساسية لكل فئة" },
  "near-duplicate-content": { en: "Near-duplicate pages", ar: "صفحات شبه مكررة", fixEn: "Pick one canonical page per group (Duplicate fixes)", fixAr: "اختر صفحة معيارية واحدة لكل مجموعة (إصلاح التكرار)" },
  "canonical-target-not-ok": { en: "Canonical points to an error or redirect", ar: "الرابط المعياري يشير إلى خطأ أو تحويل", fixEn: "Point the canonical at the final live URL", fixAr: "وجّه الرابط المعياري إلى الرابط النهائي الذي يعمل" },
  "hreflang-target-not-ok": { en: "Hreflang points to an error or redirect", ar: "hreflang يشير إلى خطأ أو تحويل", fixEn: "Point each alternate at a live URL", fixAr: "وجّه كل نسخة بديلة إلى رابط يعمل" },
  "robots-txt-error": { en: "robots.txt returns an error", ar: "robots.txt يرجع خطأ", fixEn: "Make /robots.txt return 200", fixAr: "اجعل /robots.txt يرجع 200" },
  "internal-link-to-redirect": { en: "Internal links to redirecting URLs", ar: "روابط داخلية تشير إلى تحويلات", fixEn: "Update internal links to the final URL", fixAr: "حدّث الروابط الداخلية إلى الرابط النهائي" },
  "temporary-redirect-persistent": { en: "Temporary redirects that stayed", ar: "تحويلات مؤقتة بقيت دائماً", fixEn: "Make the redirect permanent (301) if it is final", fixAr: "اجعل التحويل دائماً (301) إذا كان نهائياً" },
  "broken-external-link": { en: "Links to broken external pages", ar: "روابط إلى صفحات خارجية معطلة", fixEn: "Replace or remove the broken external links", fixAr: "استبدل الروابط الخارجية المعطلة أو أزلها" },
};
export const AUDIT_STEP_RULES: Record<"crawl" | "titles" | "content" | "links", string[]> = {
  crawl: ["http-error-status", "broken-internal-link", "redirect-loop", "redirect-chain"],
  titles: ["title-missing", "title-duplicate", "meta-description-missing", "meta-description-duplicate"],
  content: ["thin-page-vs-template", "thin-collection-page", "near-duplicate-content"],
  links: ["canonical-target-not-ok", "hreflang-target-not-ok", "robots-txt-error", "internal-link-to-redirect", "temporary-redirect-persistent", "broken-external-link"],
};

const SEV_ORDER: AuditSeverity[] = ["critical", "high", "medium", "low"];
/** Six-step audit from finding rows. `speed` is the poor-CWV page count (null = not measured). */
export function auditFromFindings(f: { rule_id: string; severity: AuditSeverity; affected_count: number }[], o: { crawl: boolean; speed: { poor: number; fix: string } | null }, L: "en" | "ar"): ClientAudit {
  const issue = (ids: string[]): AuditIssue[] => ids.map((id) => {
    const rows = f.filter((x) => x.rule_id === id);
    const T = AUDIT_TEXT[id];
    return { severity: rows.reduce<AuditSeverity>((a, r) => (SEV_ORDER.indexOf(r.severity) < SEV_ORDER.indexOf(a) ? r.severity : a), "low"), count: rows.reduce((s, r) => s + r.affected_count, 0), title: T ? T[L] : id, fix: T ? T[L === "ar" ? "fixAr" : "fixEn"] : "", source: "findings" };
  });
  return buildClientAudit([
    { key: "crawl", available: o.crawl, issues: issue(AUDIT_STEP_RULES.crawl) },
    { key: "speed", available: !!o.speed, issues: o.speed?.poor ? [{ severity: "high", count: o.speed.poor, title: L === "ar" ? "صفحات بمؤشرات Core Web Vitals سيئة" : "Pages with poor Core Web Vitals", fix: o.speed.fix, source: "psi" }] : [] },
    { key: "titles", available: o.crawl, issues: issue(AUDIT_STEP_RULES.titles) },
    { key: "content", available: o.crawl, issues: issue(AUDIT_STEP_RULES.content) },
    { key: "links", available: o.crawl, issues: issue(AUDIT_STEP_RULES.links) },
  ]);
}
