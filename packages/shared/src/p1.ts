// Post-launch P1 (plan 2S): pure helpers shared by API and web. No I/O.
import type { Lang } from "./easy.js";

type Bi = { en: string; ar: string };
const pick = (b: Bi, l: Lang) => b[l];

// ---------------------------------------------------------------- Page-2 finder
export interface RankRow { keyword: string; rank: number | null; url: string | null }
export interface GscQueryPage { query: string; page: string; position: number; impressions: number; clicks: number }
export interface Page2Row { keyword: string; position: number; url: string | null; gap: number; source: "rank_tracker" | "search_console" | "both"; impressions: number | null; clicks: number | null; info_class: "observed" | "connected" }

/** Keywords sitting on page 2 (positions 11-20) from the rank tracker and Search Console. gap = places to climb to reach page 1. Missing rank is never treated as page 2. */
export function page2Opportunities(ranks: RankRow[], gsc: GscQueryPage[]): Page2Row[] {
  const byQuery = new Map<string, { imp: number; clicks: number; wpos: number; best: { page: string; imp: number } }>();
  for (const r of gsc) {
    if (!(r.impressions > 0) || !Number.isFinite(r.position)) continue;
    const q = r.query.trim().toLowerCase();
    const cur = byQuery.get(q) ?? { imp: 0, clicks: 0, wpos: 0, best: { page: r.page, imp: -1 } };
    cur.imp += r.impressions; cur.clicks += r.clicks; cur.wpos += r.position * r.impressions;
    if (r.impressions > cur.best.imp) cur.best = { page: r.page, imp: r.impressions };
    byQuery.set(q, cur);
  }
  const out = new Map<string, Page2Row>();
  for (const [q, g] of byQuery) {
    const pos = Math.round(g.wpos / g.imp);
    if (pos >= 11 && pos <= 20) out.set(q, { keyword: q, position: pos, url: g.best.page, gap: pos - 10, source: "search_console", impressions: g.imp, clicks: g.clicks, info_class: "connected" });
  }
  for (const r of ranks) {
    if (r.rank === null || !Number.isInteger(r.rank)) continue;
    const q = r.keyword.trim().toLowerCase(), g = byQuery.get(q);
    if (r.rank >= 11 && r.rank <= 20) {
      out.set(q, { keyword: q, position: r.rank, url: r.url ?? out.get(q)?.url ?? g?.best.page ?? null, gap: r.rank - 10, source: g && out.get(q) ? "both" : "rank_tracker", impressions: g?.imp ?? null, clicks: g?.clicks ?? null, info_class: "observed" });
    } else if (out.has(q)) out.delete(q);   // the tracker (a direct check) says it is not on page 2: trust it over averaged Search Console data
  }
  return [...out.values()].sort((a, b) => a.gap - b.gap || (b.impressions ?? -1) - (a.impressions ?? -1) || a.keyword.localeCompare(b.keyword));
}

// ---------------------------------------------------------------- Merge planner
export interface MergeMember { url: string; reason: "cannibalises" | "thin" | "duplicate"; clicks: number | null; impressions: number | null }
export interface MergePlan { key: string; topic: string; keeper: string; keeperClicks: number | null; members: MergeMember[]; outline: string[]; redirects: { from: string; to: string; status: 301 }[] }
const norm = (u: string) => { try { const x = new URL(u); return `${x.host.replace(/^www\./, "")}${x.pathname.replace(/\/+$/, "") || "/"}`; } catch { return u.replace(/\/+$/, ""); } };
const slugTokens = (u: string) => { try { return new Set(new URL(u).pathname.toLowerCase().split(/[^a-z0-9؀-ۿ]+/).filter((t) => t.length > 2)); } catch { return new Set<string>(); } };
const jaccard = (a: Set<string>, b: Set<string>) => { if (!a.size || !b.size) return 0; let i = 0; for (const x of a) if (b.has(x)) i++; return i / (a.size + b.size - i); };

/** Plans for pages that compete on one topic. DDSEO only proposes: the keeper is the page with the most clicks, the 301 map is a list for a human to apply. */
export function buildMergePlans(o: { cannibalisation: { query: string; pages: { page: string; impressions: number; clicks: number }[] }[]; weak: { url: string; reason: "thin" | "duplicate" }[]; known: { url: string; clicks: number | null; impressions: number | null }[]; lang: Lang }): MergePlan[] {
  const stats = new Map<string, { url: string; clicks: number | null; impressions: number | null }>();
  for (const k of o.known) stats.set(norm(k.url), k);
  for (const c of o.cannibalisation) for (const p of c.pages) { const k = norm(p.page); const s = stats.get(k); stats.set(k, { url: s?.url ?? p.page, clicks: Math.max(s?.clicks ?? 0, p.clicks), impressions: Math.max(s?.impressions ?? 0, p.impressions) }); }
  // connected components of pages that share a competing query
  const parent = new Map<string, string>();
  const find = (x: string): string => { let r = x; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(x, r); return r; };
  const add = (x: string) => { if (!parent.has(x)) parent.set(x, x); };
  for (const c of o.cannibalisation) { const ps = c.pages.map((p) => norm(p.page)); ps.forEach(add); for (const p of ps.slice(1)) parent.set(find(p), find(ps[0]!)); }
  const groups = new Map<string, { pages: Set<string>; queries: { q: string; imp: number }[] }>();
  for (const k of parent.keys()) { const r = find(k); const g = groups.get(r) ?? { pages: new Set<string>(), queries: [] }; g.pages.add(k); groups.set(r, g); }
  for (const c of o.cannibalisation) { const g = groups.get(find(norm(c.pages[0]!.page)))!; g.queries.push({ q: c.query, imp: c.pages.reduce((a, p) => a + p.impressions, 0) }); }
  const score = (k: string) => { const s = stats.get(k); return [s?.clicks ?? 0, s?.impressions ?? 0] as const; };
  const best = (ks: string[]) => [...ks].sort((a, b) => score(b)[0] - score(a)[0] || score(b)[1] - score(a)[1] || a.length - b.length || a.localeCompare(b))[0]!;
  type G = { pages: Set<string>; queries: { q: string; imp: number }[]; weak: Map<string, "thin" | "duplicate"> };
  const gs: G[] = [...groups.values()].map((g) => ({ ...g, weak: new Map() }));
  const inGroup = new Set(gs.flatMap((g) => [...g.pages]));
  const keeperOf = (g: G) => best([...g.pages]);
  for (const w of o.weak) {
    const wk = norm(w.url);
    if (inGroup.has(wk)) { const g = gs.find((x) => x.pages.has(wk))!; g.weak.set(wk, w.reason); continue; }
    // best-performing other page on the same topic (URL words overlap)
    const wt = slugTokens(w.url);
    const cand = [...stats.keys()].filter((k) => k !== wk && jaccard(wt, slugTokens(`https://${k}`)) >= 0.5 && (score(k)[0] > 0 || score(k)[1] > 0));
    if (!cand.length) continue;
    const kp = best(cand);
    let g = gs.find((x) => x.pages.has(kp));
    if (!g) { g = { pages: new Set([kp]), queries: [], weak: new Map() }; gs.push(g); }
    g.pages.add(wk); g.weak.set(wk, w.reason); inGroup.add(wk); inGroup.add(kp);
  }
  const ar = o.lang === "ar";
  return gs.filter((g) => g.pages.size >= 2).map((g) => {
    const kp = keeperOf(g), keepStat = stats.get(kp);
    const members: MergeMember[] = [...g.pages].filter((p) => p !== kp).map((p) => ({ url: stats.get(p)?.url ?? `https://${p}`, reason: g.weak.get(p) ?? "cannibalises", clicks: stats.get(p)?.clicks ?? null, impressions: stats.get(p)?.impressions ?? null }));
    const topQ = [...g.queries].sort((a, b) => b.imp - a.imp);
    const topic = topQ[0]?.q ?? [...slugTokens(`https://${kp}`)].join(" ");
    const keeper = keepStat?.url ?? `https://${kp}`;
    const outline = [
      ar ? `أبقِ عنوان الصفحة الرئيسية (${keeper}) وعنوانها وأضف إليها الأقسام الناقصة.` : `Keep ${keeper} as the one page for this topic, with its current URL and title.`,
      ...topQ.slice(0, 4).map((x) => (ar ? `غطِّ سؤال «${x.q}» في قسم واحد واضح.` : `Cover "${x.q}" in one clear section.`)),
      ...members.map((m) => (ar ? `انقل الفقرات المفيدة من ${m.url} ثم احذف المكرر.` : `Move the useful passages from ${m.url}, then drop the repeats.`)),
      ar ? "حدّث الروابط الداخلية لتشير إلى الصفحة المُبقاة فقط." : "Update internal links so they point to the kept page only.",
    ];
    return { key: `${kp}`, topic, keeper, keeperClicks: keepStat?.clicks ?? null, members, outline, redirects: members.map((m) => ({ from: m.url, to: keeper, status: 301 as const })) };
  }).sort((a, b) => (b.keeperClicks ?? 0) - (a.keeperClicks ?? 0) || a.keeper.localeCompare(b.keeper));
}

// ---------------------------------------------------------------- Brand voice check
export interface BrandVoice { avoid: string[]; use: string[]; tone: "formal" | "friendly" | "neutral"; maxSentenceWords: number | null; allowExclamation: boolean; example: string }
export interface VoiceFlag { kind: "avoid_term" | "missing_term" | "long_sentences" | "exclamation" | "tone_formal" | "tone_friendly" | "example_length"; message: Bi; detail?: string }
export const EMPTY_VOICE: BrandVoice = { avoid: [], use: [], tone: "neutral", maxSentenceWords: null, allowExclamation: true, example: "" };
const SENTENCE = /[^.!?؟\n]+[.!?؟]*/g;
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean);
const sentences = (s: string) => (s.match(SENTENCE) ?? []).map((x) => x.trim()).filter((x) => words(x).length > 0);
const avgLen = (s: string) => { const ss = sentences(s); return ss.length ? ss.reduce((a, x) => a + words(x).length, 0) / ss.length : 0; };
const has = (text: string, term: string) => { const t = term.trim().toLowerCase(); return t.length > 0 && text.toLowerCase().includes(t); };

export function parseVoice(v: unknown): BrandVoice {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const list = (x: unknown) => (Array.isArray(x) ? x.map((s) => String(s).trim().slice(0, 60)).filter(Boolean).slice(0, 30) : []);
  const max = Number(o.maxSentenceWords);
  return { avoid: list(o.avoid), use: list(o.use), tone: o.tone === "formal" || o.tone === "friendly" ? o.tone : "neutral", maxSentenceWords: Number.isInteger(max) && max >= 5 && max <= 80 ? max : null, allowExclamation: o.allowExclamation !== false, example: typeof o.example === "string" ? o.example.slice(0, 3000) : "" };
}

/** Flags only: DDSEO never rewrites the text. Titles are checked for avoided terms and exclamation marks; drafts get the full set. */
export function checkVoice(text: string, voice: BrandVoice, kind: "draft" | "title" = "draft"): VoiceFlag[] {
  const out: VoiceFlag[] = [];
  for (const t of voice.avoid) if (has(text, t)) out.push({ kind: "avoid_term", detail: t, message: { en: `Uses "${t}", which your voice rules say to avoid.`, ar: `يستخدم «${t}» وقواعد صوتكم تطلب تجنبها.` } });
  if (!voice.allowExclamation && /[!！]/.test(text)) out.push({ kind: "exclamation", message: { en: "Contains an exclamation mark; your voice rules do not allow them.", ar: "يحتوي علامة تعجب وقواعد صوتكم لا تسمح بها." } });
  if (kind === "title") return out;
  const wc = words(text).length;
  if (wc >= 80) for (const t of voice.use) if (!has(text, t)) out.push({ kind: "missing_term", detail: t, message: { en: `Does not use "${t}", a term your voice rules prefer.`, ar: `لا يستخدم «${t}» وهو مصطلح تفضله قواعد صوتكم.` } });
  if (voice.maxSentenceWords) {
    const long = sentences(text).filter((s) => words(s).length > voice.maxSentenceWords!).length;
    if (long) out.push({ kind: "long_sentences", detail: String(long), message: { en: `${long} sentence(s) are longer than ${voice.maxSentenceWords} words.`, ar: `${long} جملة أطول من ${voice.maxSentenceWords} كلمة.` } });
  }
  if (voice.tone === "formal" && /\b(don't|can't|won't|isn't|aren't|gonna|wanna|awesome|super cool|hey)\b/i.test(text)) out.push({ kind: "tone_formal", message: { en: "Sounds casual (contractions or slang) but your tone is formal.", ar: "يبدو عفويًا (اختصارات أو عامية) بينما نبرتكم رسمية." } });
  if (voice.tone === "friendly" && wc >= 40 && !/\b(you|your|we|our)\b|(أنت|لك|عليك|لديك|يمكنك|نحن)/i.test(text)) out.push({ kind: "tone_friendly", message: { en: "Never speaks to the reader (no you/we), but your tone is friendly.", ar: "لا يخاطب القارئ أبدًا بينما نبرتكم ودية." } });
  const ex = voice.example.trim();
  if (ex && words(ex).length >= 20 && wc >= 40) { const a = avgLen(ex), b = avgLen(text); if (b > a * 1.6 && b > a + 6) out.push({ kind: "example_length", message: { en: `Sentences average ${Math.round(b)} words; your example text averages ${Math.round(a)}.`, ar: `متوسط الجملة ${Math.round(b)} كلمة بينما نصكم النموذجي ${Math.round(a)}.` } }); }
  return out;
}
export const flagText = (f: VoiceFlag, l: Lang) => pick(f.message, l);

// ---------------------------------------------------------------- Free AI check: one card per assistant
export const ASSISTANTS = [
  { id: "chatgpt", name: "ChatGPT" }, { id: "gemini", name: "Gemini" }, { id: "claude", name: "Claude" }, { id: "perplexity", name: "Perplexity" }, { id: "google_ai_overviews", name: "Google AI Overviews" },
] as const;
export type AssistantId = (typeof ASSISTANTS)[number]["id"];
export type AssistantStatus = "recommends" | "mentions" | "not_mentioned" | "not_tested";
export interface AssistantSample { assistant?: string; mentioned: boolean; cited: boolean; recommended?: boolean }
export interface AssistantCard { id: AssistantId; name: string; status: AssistantStatus; tested: number; mentioned: number }
const ALIAS: Record<string, AssistantId> = { chatgpt: "chatgpt", openai: "chatgpt", gemini: "gemini", claude: "claude", perplexity: "perplexity", google_ai_overviews: "google_ai_overviews", google_ai_mode: "google_ai_overviews", ai_overview: "google_ai_overviews", ai_overviews: "google_ai_overviews" };
/** Cards only reflect prompts that were really run for that assistant; everything else is "not_tested", never a pre-filled negative. */
export function assistantCards(samples: AssistantSample[] | null | undefined): AssistantCard[] {
  return ASSISTANTS.map((a) => {
    const mine = (samples ?? []).filter((s) => s.assistant && ALIAS[s.assistant.toLowerCase()] === a.id);
    const mentioned = mine.filter((s) => s.mentioned || s.cited || s.recommended).length;
    const status: AssistantStatus = !mine.length ? "not_tested" : mine.some((s) => s.recommended) ? "recommends" : mentioned ? "mentions" : "not_mentioned";
    return { id: a.id, name: a.name, status, tested: mine.length, mentioned };
  });
}
export const ASSISTANT_STATUS_TEXT: Record<AssistantStatus, Bi> = {
  recommends: { en: "Recommends you", ar: "يوصي بك" }, mentions: { en: "Mentions you", ar: "يذكرك" }, not_mentioned: { en: "Not mentioned", ar: "لا يذكرك" }, not_tested: { en: "Not tested", ar: "لم يُختبر" },
};

/** /free-ai-check?site=example.com: only a plain host is accepted for pre-fill. */
export function prefillSite(raw: string | null | undefined): string | null {
  const s = String(raw ?? "").trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/^www\./, "");
  return /^(?=.{3,100}$)([a-z0-9؀-ۿ]([a-z0-9؀-ۿ-]*[a-z0-9؀-ۿ])?\.)+[a-z؀-ۿ]{2,24}$/.test(s) ? s : null;
}
/** Outreach link with UTM tags, for the admin generator. */
export function outreachLink(base: string, site: string, locale: Lang, campaign: string): string | null {
  const host = prefillSite(site);
  if (!host) return null;
  const c = campaign.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "outreach";
  const u = new URL(`${base.replace(/\/$/, "")}${locale === "ar" ? "/ar" : ""}/free-ai-check`);
  u.searchParams.set("site", host); u.searchParams.set("utm_source", "outreach"); u.searchParams.set("utm_medium", "link"); u.searchParams.set("utm_campaign", c);
  return u.toString();
}

// ---------------------------------------------------------------- Alerts
export interface RankPoint { keyword: string; previous: number | null; current: number | null }
/** Big rank drops: both checks found the site (positions compared), or it fell out of the checked depth. A missing check is never a drop. */
export function rankDrops(points: RankPoint[], minDrop = 5): { keyword: string; from: number; to: number | null }[] {
  return points.filter((p) => p.previous !== null && p.previous <= 20 && (p.current === null ? true : p.current - p.previous >= minDrop))
    .map((p) => ({ keyword: p.keyword, from: p.previous!, to: p.current })).sort((a, b) => a.from - b.from || a.keyword.localeCompare(b.keyword));
}
/** Share of answers that mention the brand: this window vs the previous one. Fewer than `minAnswers` in either window = not enough data (null). */
export function aiMentionChange(prev: { mentioned: number; total: number }, cur: { mentioned: number; total: number }, minAnswers = 5): { prevPct: number; curPct: number; deltaPoints: number } | null {
  if (prev.total < minAnswers || cur.total < minAnswers) return null;
  const a = Math.round((prev.mentioned / prev.total) * 100), b = Math.round((cur.mentioned / cur.total) * 100);
  return { prevPct: a, curPct: b, deltaPoints: b - a };
}
export const BIG_AI_DROP_POINTS = 15;

export function instantAlertText(o: { kind: "critical" | "rank_drop" | "ai_drop" | "url_change"; project: string; detail: string; link: string; lang: Lang }): { subject: string; body: string; whatsapp: string } {
  const ar = o.lang === "ar";
  const head = {
    critical: ar ? `مشكلة حرجة جديدة في ${o.project}` : `New critical issue on ${o.project}`,
    rank_drop: ar ? `تراجع كبير في الترتيب: ${o.project}` : `Big ranking drop on ${o.project}`,
    ai_drop: ar ? `تراجع ذكر علامتك في إجابات الذكاء الاصطناعي: ${o.project}` : `Fewer AI answers mention you: ${o.project}`,
    url_change: ar ? `تغيّرت الصفحة التي تظهر في البحث: ${o.project}` : `A different page of yours now ranks: ${o.project}`,
  }[o.kind];
  const off = ar ? "لإيقاف التنبيهات الفورية افتح الإعدادات." : "To turn instant alerts off, open Settings.";
  return { subject: head, body: `${head}\n\n${o.detail}\n\n${ar ? "افتح لوحتك" : "Open your dashboard"}: ${o.link}\n\n${off}`, whatsapp: `${head}: ${o.detail} ${o.link}`.slice(0, 900) };
}
export interface DigestExtras { newCritical: { title: string; pages?: number }[]; drops: { keyword: string; from: number; to: number | null }[]; ai: { prevPct: number; curPct: number; deltaPoints: number } | null }
export function digestExtraLines(x: DigestExtras, l: Lang): string[] {
  const ar = l === "ar", out: string[] = [];
  if (x.newCritical.length) out.push("", ar ? "مشكلات حرجة جديدة" : "New critical issues", ...x.newCritical.slice(0, 3).map((c, i) => `${i + 1}. ${c.title}${c.pages ? (ar ? ` (${c.pages} صفحة)` : ` (${c.pages} pages)`) : ""}`));
  if (x.drops.length) out.push("", ar ? "تراجعات في الترتيب" : "Ranking drops", ...x.drops.slice(0, 3).map((d, i) => `${i + 1}. ${d.keyword}: ${d.from} -> ${d.to === null ? (ar ? "خارج النتائج المفحوصة" : "not in the checked results") : d.to}`));
  if (x.ai) out.push("", ar ? "ذكر علامتك في الذكاء الاصطناعي" : "AI mentions", ar ? `${x.ai.prevPct}% -> ${x.ai.curPct}% من الإجابات (${x.ai.deltaPoints >= 0 ? "+" : ""}${x.ai.deltaPoints} نقطة)` : `${x.ai.prevPct}% -> ${x.ai.curPct}% of answers (${x.ai.deltaPoints >= 0 ? "+" : ""}${x.ai.deltaPoints} points)`);
  return out;
}

// ---------------------------------------------------------------- Team and agency
export const INVITE_ROLES = ["admin", "analyst", "client_viewer"] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];
export const ROLE_LABEL: Record<"owner" | InviteRole, Bi> = {
  owner: { en: "Owner", ar: "المالك" }, admin: { en: "Admin", ar: "مدير" }, analyst: { en: "Analyst", ar: "محلل" }, client_viewer: { en: "Viewer", ar: "مشاهد" },
};
export const INVITE_DAYS = 7;
export const AGENCY_MAX_CLIENTS = 10;
export const normEmail = (s: string) => { const e = String(s ?? "").trim().toLowerCase(); return e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null; };
export const validColour = (s: unknown): s is string => typeof s === "string" && /^#[0-9a-fA-F]{6}$/.test(s);
/** Logo as a small data URI (png/jpeg/webp only; SVG can carry script). Max about 150 KB. */
export const validLogo = (s: unknown): s is string => typeof s === "string" && s.length <= 200_000 && /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s);
export function inviteEmailText(o: { workspace: string; inviter: string; role: InviteRole; link: string; days: number; lang: Lang }): { subject: string; body: string } {
  const ar = o.lang === "ar", role = ROLE_LABEL[o.role][o.lang];
  return {
    subject: ar ? `${o.inviter} يدعوك إلى ${o.workspace} في DDSEO` : `${o.inviter} invited you to ${o.workspace} on DDSEO`,
    body: ar
      ? `دعاك ${o.inviter} للانضمام إلى مساحة العمل «${o.workspace}» بدور ${role}.\n\nاقبل الدعوة (صالحة ${o.days} أيام):\n${o.link}\n\nإن لم تتوقع هذه الدعوة فتجاهل الرسالة.`
      : `${o.inviter} invited you to join the workspace "${o.workspace}" as ${role}.\n\nAccept the invitation (valid for ${o.days} days):\n${o.link}\n\nIf you did not expect this, ignore this email.`,
  };
}

/** Voice flags for an AI output (never stored, never rewritten). title_meta: one list per option; brief/content_upgrade: one list for the whole text. */
export function voiceFlagsFor(kind: string, out: unknown, voice: BrandVoice): { perOption?: VoiceFlag[][]; text?: VoiceFlag[] } | null {
  if (kind === "title_meta" && Array.isArray(out)) return { perOption: out.map((o: { title?: string; description?: string }) => checkVoice(`${o?.title ?? ""}. ${o?.description ?? ""}`, voice, "title")) };
  if (kind === "brief" || kind === "content_upgrade") {
    const parts: string[] = [];
    const walk = (x: unknown): void => { if (typeof x === "string") parts.push(x); else if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === "object") Object.values(x).forEach(walk); };
    walk(out);
    return { text: checkVoice(parts.join(". "), voice, "draft") };
  }
  return null;
}
