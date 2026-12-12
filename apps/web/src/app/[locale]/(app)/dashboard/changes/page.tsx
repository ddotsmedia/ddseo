import { setRequestLocale } from "next-intl/server";
import { apiGet, resolveCtx } from "@/lib/api";
import { ActionButton, ApiForm } from "@/components/api-form";

type Ch = { id: string; kind: string; field: string; target_url: string; channel: string; status: string; diff: string; scheduled_for: string | null; approved_at: string | null; verified_at: string | null; evidence: { found?: string | null } | null };
type Tok = { id: string; channel: string; hint: string; created_at: string; last_used_at: string | null; revoked_at: string | null };

export default async function Changes({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const ar = locale === "ar", T = (en: string, a: string) => (ar ? a : en);
  const { org, project } = await resolveCtx();
  if (!org || !project) return <p className="text-[var(--muted)]">{T("No project yet.", "لا يوجد مشروع بعد.")}</p>;
  const [cs, tk] = await Promise.all([apiGet<{ changes: Ch[] }>(`/api/projects/${project}/changes`, org), apiGet<Tok[]>(`/api/projects/${project}/delivery-tokens`, org)]);
  if (!cs.ok) return <p role="alert" className="text-[var(--danger)]">{T("This is not available right now. Please try again later.", "الخدمة غير متاحة الآن. حاول لاحقًا.")}</p>;
  const label: Record<string, string> = { pending_approval: T("Waiting for approval", "بانتظار الموافقة"), approved: T("Approved, waiting for your agent", "موافَق عليه بانتظار الوكيل"), scheduled: T("Scheduled", "مجدول"), paused: T("Paused", "متوقف"), delivered: T("Sent to your agent", "أُرسل إلى الوكيل"), applied: T("Applied, not yet checked", "طُبّق ولم يُفحص"), verified: T("Verified on the live page", "تم التحقق على الصفحة الحية"), failed_verification: T("Applied but the live page does not match", "طُبّق لكن الصفحة الحية لا تطابق"), conflict: T("Stopped: the page changed since this was prepared", "أُوقف: تغيّرت الصفحة منذ التحضير"), rejected: T("Rejected", "مرفوض"), rollback_requested: T("Rollback requested", "طُلب التراجع"), rolled_back: T("Rolled back", "تم التراجع"), rollback_conflict: T("Not rolled back: someone edited the page since", "لم يتم التراجع: عُدّلت الصفحة منذ ذلك") };
  const P = `/api/changes`;
  return (
    <section className="grid gap-4">
      <div>
        <h1 className="text-2xl font-semibold">{T("Changes", "التغييرات")}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{T("DDSEO never edits your site. You approve a change here; a small agent on your side (WordPress plugin, Cloudflare Worker or API client) fetches it and refuses to overwrite a value that has changed. Every change needs approval from an owner or admin.", "لا يعدّل DDSEO موقعك أبدًا. توافق على التغيير هنا، ويجلبه وكيل صغير من جهتك (إضافة ووردبريس أو Cloudflare Worker أو عميل API) ويرفض الكتابة فوق قيمة تغيّرت. كل تغيير يحتاج موافقة مالك أو مدير.")}</p>
      </div>
      <div className="card grid gap-2"><h2 className="font-medium">{T("Prepare a change", "حضّر تغييرًا")}</h2>
        <ApiForm org={org} project={project} path="/api/projects/{project}/changes" fields={[{ name: "kind", label: T("Kind: title_meta, brand_facts, template_schema or internal_link", "النوع: title_meta أو brand_facts أو template_schema أو internal_link"), required: true, placeholder: "title_meta" }, { name: "field", label: T("Field: title, meta_description, jsonld or internal_link", "الحقل: title أو meta_description أو jsonld أو internal_link"), placeholder: "title" }, { name: "targetUrl", label: T("Page address (must be in your last crawl for title/description)", "عنوان الصفحة"), type: "url", required: true }, { name: "value", label: T("New value (for a link: use the API with {href, anchor})", "القيمة الجديدة") }, { name: "channel", label: T("Channel: wordpress_plugin, cloudflare_worker or api", "القناة: wordpress_plugin أو cloudflare_worker أو api"), required: true, placeholder: "wordpress_plugin" }]} button={T("Show me the diff", "أرني الفرق")} ok={T("Prepared. Review it below.", "تم التحضير. راجعه أدناه.")} /></div>
      {cs.data.changes.length === 0 ? <p className="text-sm text-[var(--muted)]">{T("No changes yet.", "لا تغييرات بعد.")}</p> : cs.data.changes.map((c) => (
        <div key={c.id} className="card grid gap-2">
          <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="break-all text-sm font-medium">{c.field} · {c.target_url}</h3><span className="text-xs text-[var(--muted)]">{label[c.status] ?? c.status} · {c.channel}</span></div>
          <pre className="whitespace-pre-wrap break-all rounded bg-[var(--surface)] p-2 text-xs">{c.diff}</pre>
          {c.scheduled_for && <p className="text-xs text-[var(--muted)]">{T("Scheduled for", "مجدول في")} {new Date(c.scheduled_for).toLocaleString(locale)}</p>}
          <div className="flex flex-wrap gap-2">
            {c.status === "pending_approval" && <><ActionButton org={org} path={`${P}/${c.id}/approve`} label={T("Approve", "موافقة")} /><ActionButton org={org} path={`${P}/${c.id}/reject`} label={T("Reject", "رفض")} ghost /></>}
            {["approved", "scheduled"].includes(c.status) && <ActionButton org={org} path={`${P}/${c.id}/pause`} label={T("Pause", "إيقاف")} ghost />}
            {c.status === "paused" && <ActionButton org={org} path={`${P}/${c.id}/resume`} label={T("Resume", "استئناف")} />}
            {["applied", "failed_verification", "verified"].includes(c.status) && <ActionButton org={org} path={`${P}/${c.id}/verify`} label={T("Check the live page", "افحص الصفحة الحية")} />}
            {["applied", "failed_verification", "verified"].includes(c.status) && <ActionButton org={org} path={`${P}/${c.id}/rollback`} label={T("Roll back", "تراجع")} ghost />}
          </div>
        </div>))}
      <div className="card grid gap-2"><h2 className="font-medium">{T("Delivery tokens", "رموز التسليم")}</h2>
        <p className="text-xs text-[var(--muted)]">{T("Paste a token into your plugin or worker settings. It is shown once.", "الصق الرمز في إعدادات الإضافة أو الـWorker. يظهر مرة واحدة.")}</p>
        <ApiForm org={org} project={project} path="/api/projects/{project}/delivery-tokens" fields={[{ name: "channel", label: T("Channel", "القناة"), required: true, placeholder: "wordpress_plugin" }]} button={T("Create token", "أنشئ رمزًا")} ok={T("Token created. Copy it now.", "تم إنشاء الرمز. انسخه الآن.")} />
        {tk.ok && tk.data.map((t) => <div key={t.id} className="flex items-center gap-3 text-sm"><span>…{t.hint} · {t.channel} {t.revoked_at ? T("(revoked)", "(ملغى)") : t.last_used_at ? "" : T("(not used yet)", "(لم يُستخدم)")}</span>{!t.revoked_at && <ActionButton org={org} path={`/api/delivery-tokens/${t.id}/revoke`} label={T("Revoke", "إلغاء")} ghost />}</div>)}</div>
    </section>
  );
}
