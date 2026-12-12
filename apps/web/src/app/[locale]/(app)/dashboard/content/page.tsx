import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { ApiForm } from "@/components/api-form";
import { PageSub } from "@/components/page-sub";

type CI = { inventory: { pages: number; totalWords: number; freshness: { fresh: number; old: number; undated: number; oldUrls: string[] }; lowInlinkPages: number } | null; linkQueue: { from: string; to: string; cluster: string[] }[] | null; topicCoverage: { keyword: string; page: string; terms: { term: string; covered: boolean }[]; coverage: number | null }[] | null; ctaIntent: { page: string; decisionShare: number; impressions: number }[] | null };
type Pres = { platforms: { host: string; type: string; citedInAnswers: number; serpAppearances: number; brandHasProfile: boolean }[] | null; youtube: { inSameAs: boolean; citedInAnswers: number; serpAppearances: number } | null };
type Out = { kind: string; subject: string | null; output: unknown; created_at: string }[];

export default async function Content({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar";
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{ar ? "لا يوجد مشروع بعد." : "No project yet."}</p>;
  const [ci, pr, outs, wp] = await Promise.all([apiGet<CI>(`/api/projects/${project}/content-intel`, org), apiGet<Pres>(`/api/projects/${project}/presence`, org), apiGet<Out>(`/api/projects/${project}/ai/outputs`, org), apiGet<{ connected: boolean; site: string | null }>(`/api/projects/${project}/wordpress`, org)]);
  if (!ci.ok) return <p role="alert" className="text-[var(--danger)]">{ar ? "الخدمة غير متاحة الآن. حاول لاحقًا." : "This is not available right now. Please try again later."}</p>;
  const c = ci.data, none = <p className="text-sm text-[var(--muted)]">{ar ? "لا بيانات بعد (شغّل زحفًا وتتبّع الترتيب)." : "No data yet (run a crawl and rank tracking)."}</p>;
  const last = (k: string) => (outs.ok ? outs.data.find((o) => o.kind === k) : undefined);
  const T = (en: string, a: string) => (ar ? a : en);
  return (
    <section className="grid gap-4">
      <h1 className="text-2xl font-semibold">{T("Content intelligence", "ذكاء المحتوى")}</h1><PageSub k="content" />
      <div className="card"><h2 className="mb-1 font-medium">{T("Inventory and freshness", "الجرد والحداثة")}</h2>
        {!c.inventory ? none : <p className="text-sm">{c.inventory.pages} {T("pages", "صفحة")} · {c.inventory.totalWords.toLocaleString(locale)} {T("words", "كلمة")} · {T("fresh", "حديثة")} {c.inventory.freshness.fresh} · {T("older than 12 months", "أقدم من 12 شهرًا")} {c.inventory.freshness.old} · {T("undated (unknown)", "بلا تاريخ (غير معروف)")} {c.inventory.freshness.undated} · {T("pages with 0–1 internal links in", "صفحات بروابط داخلية 0–1")}: {c.inventory.lowInlinkPages}</p>}</div>
      <div className="card"><h2 className="mb-1 font-medium">{T("Internal link queue (suggestions)", "طابور الروابط الداخلية (اقتراحات)")}</h2>
        <p className="mb-2 text-xs text-[var(--muted)]">{T("Pages that rank for the same searches should link to each other. Nothing is changed for you.", "الصفحات التي تترتب على نفس عمليات البحث ينبغي أن ترتبط ببعضها. لا يتغير شيء تلقائيًا.")}</p>
        {!c.linkQueue ? none : c.linkQueue.length === 0 ? <p className="text-sm">{T("No missing links found.", "لا روابط ناقصة.")}</p> : <ul className="grid gap-1 text-sm">{c.linkQueue.slice(0, 15).map((l, i) => <li key={i} className="break-all">{l.from} → {l.to} <span className="text-xs text-[var(--muted)]">({l.cluster.join(", ")})</span></li>)}</ul>}</div>
      <div className="card"><h2 className="mb-1 font-medium">{T("Topic coverage versus top results", "تغطية المواضيع مقابل أفضل النتائج")}</h2>
        {!c.topicCoverage ? none : <ul className="grid gap-1 text-sm">{c.topicCoverage.map((t) => <li key={t.keyword}><b>{t.keyword}</b>: {t.terms.map((x) => <span key={x.term} className={x.covered ? "me-2" : "me-2 font-semibold text-[var(--danger)]"}>{x.covered ? "✓" : "✗"} {x.term}</span>)}</li>)}</ul>}</div>
      <div className="card"><h2 className="mb-1 font-medium">{T("Buying-intent searches with no call to action", "عمليات بحث شرائية بلا دعوة للإجراء")}</h2>
        {!c.ctaIntent ? none : c.ctaIntent.length === 0 ? <p className="text-sm">{T("None found.", "لا شيء.")}</p> : <ul className="grid gap-1 text-sm">{c.ctaIntent.map((x) => <li key={x.page} className="break-all">{x.page} <span className="text-xs text-[var(--muted)]">{Math.round(x.decisionShare * 100)}% {T("buying intent", "نية شراء")}</span></li>)}</ul>}</div>
      <div className="card"><h2 className="mb-1 font-medium">{T("Off-site presence", "الحضور خارج موقعك")}</h2>
        <p className="mb-2 text-xs text-[var(--muted)]">{T("Platforms that AI answers and search results actually cite, and whether your brand facts link a profile there.", "المنصات التي تستشهد بها إجابات الذكاء الاصطناعي ونتائج البحث فعلًا، وهل في حقائق علامتك رابط ملف فيها.")}</p>
        {!pr.ok || !pr.data.platforms ? none : <ul className="grid gap-1 text-sm">{pr.data.platforms.map((p) => <li key={p.host}>{p.host} <span className="text-xs text-[var(--muted)]">({p.type}) · {T("cited", "اقتباس")} {p.citedInAnswers} · {T("ranking", "ترتيب")} {p.serpAppearances}</span> {p.brandHasProfile ? "✓" : <b className="text-[var(--danger)]">{T("no profile linked", "لا ملف مرتبط")}</b>}</li>)}</ul>}
        {pr.ok && pr.data.youtube && <p className="mt-2 text-sm">YouTube: {pr.data.youtube.inSameAs ? T("profile linked", "الملف مرتبط") : T("no channel linked", "لا قناة مرتبطة")} · {T("cited in", "مقتبس في")} {pr.data.youtube.citedInAnswers} {T("answers", "إجابة")}</p>}
        <div className="mt-3"><ApiForm org={org} project={project} path="/api/projects/{project}/presence/check-profiles" fields={[]} button={T("Check my profiles against my brand facts", "تحقق من ملفاتي مقابل حقائق علامتي")} ok={T("Checked.", "تم الفحص.")} /></div></div>

      <div className="card grid gap-3"><h2 className="font-medium">{T("AI content helpers (AI-written, check before use)", "مساعدو المحتوى بالذكاء الاصطناعي (مكتوب آليًا، راجعه قبل الاستخدام)")}</h2>
        <ApiForm org={org} project={project} path="/api/projects/{project}/ai/brief" fields={[{ name: "keyword", label: T("Content brief for a tracked keyword", "موجز محتوى لكلمة متتبَّعة"), required: true }]} button={T("Write brief", "اكتب الموجز")} ok={T("Brief saved below.", "حُفظ الموجز أدناه.")} />
        <ApiForm org={org} project={project} path="/api/projects/{project}/ai/title-meta" fields={[{ name: "keyword", label: T("Keyword", "الكلمة"), required: true }, { name: "url", label: T("Page address (from your last crawl)", "عنوان الصفحة (من آخر زحف)"), type: "url", required: true }]} button={T("Suggest 5 titles and descriptions", "اقترح 5 عناوين ووصفات")} ok={T("Options saved below.", "حُفظت الخيارات أدناه.")} />
        <ApiForm org={org} project={project} path="/api/projects/{project}/ai/content-upgrade" fields={[{ name: "keyword", label: T("Upgrade ideas for the page that targets a keyword", "أفكار تطوير للصفحة المستهدفة لكلمة"), required: true }]} button={T("Suggest upgrades", "اقترح تطويرات")} ok={T("Ideas saved below.", "حُفظت الأفكار أدناه.")} />
        {(["brief", "title_meta", "content_upgrade"] as const).map((k) => { const o = last(k); return o ? <div key={k} className="text-sm"><h3 className="font-medium">{k.replace("_", " / ")}: {o.subject}</h3><pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap rounded bg-[var(--surface)] p-2 text-xs">{JSON.stringify(o.output, null, 2)}</pre></div> : null; })}
      </div>
      <div className="card grid gap-3"><h2 className="font-medium">WordPress</h2>
        <p className="text-xs text-[var(--muted)]">{T("Drafts only. DDSEO never publishes. Use a WordPress application password.", "مسودات فقط. لا ينشر DDSEO أبدًا. استخدم كلمة مرور تطبيق ووردبريس.")}</p>
        {wp.ok && wp.data.connected ? <p className="text-sm">{T("Connected", "متصل")}: {wp.data.site}</p> : <ApiForm org={org} project={project} path="/api/projects/{project}/connectors/wordpress" fields={[{ name: "siteUrl", label: T("Site address", "عنوان الموقع"), type: "url", required: true }, { name: "username", label: T("Username", "اسم المستخدم"), required: true }, { name: "appPassword", label: T("Application password", "كلمة مرور التطبيق"), type: "password", required: true }]} button={T("Connect", "اتصل")} ok={T("Connected.", "تم الاتصال.")} />}
        {wp.ok && wp.data.connected && <ApiForm org={org} project={project} path="/api/projects/{project}/wordpress/draft" fields={[{ name: "title", label: T("Title", "العنوان"), required: true }, { name: "html", label: T("Post text (HTML)", "نص المقال (HTML)"), type: "textarea", required: true }]} button={T("Create draft", "أنشئ مسودة")} ok={T("Draft created in WordPress (not published).", "أُنشئت مسودة في ووردبريس (غير منشورة).")} />}
      </div>
    </section>
  );
}
