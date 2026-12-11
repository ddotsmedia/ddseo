import { setRequestLocale } from "next-intl/server";
import Link from "next/link";
import { apiGet } from "@/lib/api";
import { DetailTabs, PageTitle, Stat, fmtUsd, tableLabels, tx } from "@/components/admin-server";
import { DataTable, LimitsForm, PageAction } from "@/components/admin-ui";
import { lp } from "@/lib/paths";

export default async function WorkspaceDetail({ params, searchParams }: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ tab?: string }> }) {
  const { locale, id } = await params; const { tab: tabParam } = await searchParams; setRequestLocale(locale);
  const t = tx(locale), L = tableLabels(locale);
  const r = await apiGet<Record<string, any>>(`/api/admin/workspaces/${id}`);
  if (!r.ok) return <p role="alert" className="card">{t("Workspace not found.", "مساحة العمل غير موجودة.")}</p>;
  const w = r.data;
  const tabs: [string, string][] = [["overview", t("Overview", "نظرة عامة")], ["licence", t("Licence", "الترخيص")], ["projects", t("Projects", "المشاريع")], ["activity", t("Activity", "النشاط")], ["emails", t("Emails", "البريد")]];
  const tab = tabs.some(([k]) => k === tabParam) ? tabParam! : "overview";
  const activity = tab === "activity" ? await apiGet<Record<string, unknown>[]>(`/api/admin/activity?target=${id}`) : null;
  return (
    <>
      <PageTitle sub={<Link className="underline" href={`${lp(locale)}/admin/workspaces`}>← {t("All workspaces", "كل المساحات")}</Link>}>{w.name}</PageTitle>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("Licence", "الترخيص")} value={w.licence.state} hint={w.licence.daysLeft != null ? `${w.licence.daysLeft} ${t("days left", "يوم متبقٍ")}` : undefined} tip={t("none = free plan. A licence key upgrades the workspace to Growth.", "none = الخطة المجانية. مفتاح الترخيص يرقّي المساحة إلى Growth.")} />
        <Stat label={t("Members", "الأعضاء")} value={w.members.length} />
        <Stat label={t("Spend this month", "إنفاق الشهر")} value={fmtUsd(w.spendMonthUsd)} tip={t("What data providers charged this workspace this month.", "ما خصمه مزوّدو البيانات من هذه المساحة هذا الشهر.")} />
        <Stat label={t("Status", "الحالة")} value={w.suspended ? t("Suspended (read-only)", "موقوف (قراءة فقط)") : t("Active", "نشط")} />
      </div>
      <DetailTabs base={`${lp(locale)}/admin/workspaces/${id}`} tabs={tabs} current={tab} label={t("Workspace sections", "أقسام المساحة")} />
      {tab === "overview" && <>
        <div className="flex flex-wrap gap-2">
          {w.suspended ? <PageAction label={t("Unsuspend", "إلغاء الإيقاف")} path={`/api/admin/workspaces/${id}/unsuspend`} /> : <PageAction label={t("Suspend", "إيقاف")} path={`/api/admin/workspaces/${id}/suspend`} confirm={t("The workspace becomes read-only: people can look but not change or start anything. You can undo this.", "تصبح المساحة للقراءة فقط: يمكن للمستخدمين الاطلاع دون تغيير أو بدء أي شيء. يمكنك التراجع.")} danger />}
          <Link className="btn btn-ghost" href={`${lp(locale)}/admin/workspaces/${id}/view`}>{t("View as (read-only)", "عرض كمستخدم (قراءة فقط)")}</Link>
        </div>
        <h2 className="mb-2 mt-6 font-medium">{t("Limits", "الحدود")}</h2>
        <LimitsForm orgId={id} limits={w.limits} overrides={w.limitOverrides} labels={{ save: t("Save limits", "حفظ الحدود"), saved: t("Saved.", "تم الحفظ."), reset: t("Reset to plan limits", "إعادة لحدود الخطة"), hint: t("An asterisk marks a value overridden for this workspace.", "النجمة تعني قيمة معدّلة لهذه المساحة."), names: { projects: t("Projects", "المشاريع"), crawledPagesPerMonth: t("Pages / month", "صفحات / شهر"), trackedKeywords: t("Keywords", "الكلمات"), aiPrompts: t("AI prompts", "أسئلة الذكاء") } }} />
        <h2 className="mb-2 mt-6 font-medium">{t("Members", "الأعضاء")}</h2>
        <DataTable labels={L} searchable={false} rows={w.members} rowKey="user_id" cols={[{ key: "email", label: "Email", href: `${lp(locale)}/admin/users/{user_id}` }, { key: "role", label: t("Role", "الدور"), type: "badge" }]} />
        <h2 className="mb-2 mt-6 font-medium">{t("Provider spend this month", "إنفاق المزوّدين هذا الشهر")}</h2>
        <DataTable labels={L} searchable={false} rows={w.providerSpend} rowKey="provider" cols={[{ key: "provider", label: t("Provider", "المزوّد") }, { key: "usd", label: "USD", type: "usd" }]} />
      </>}
      {tab === "licence" && <>
        <div className="mb-3 flex flex-wrap gap-2">{w.trial && <><PageAction label={t("Extend trial +7 days", "تمديد التجربة 7 أيام")} path={`/api/admin/workspaces/${id}/trial/extend`} body={{ days: 7 }} />{w.trial.state === "active" && <PageAction label={t("End trial now", "إنهاء التجربة الآن")} path={`/api/admin/workspaces/${id}/trial/end`} confirm={t("The workspace drops to the free plan; data is kept.", "تعود المساحة للخطة المجانية وتبقى البيانات.")} danger />}</>}{w.licence.state !== "none" && <PageAction label={t("Extend licence +30 days", "تمديد الترخيص 30 يوماً")} path={`/api/admin/workspaces/${id}/extend`} body={{ days: 30 }} />}</div>
        <DataTable labels={L} searchable={false} rows={w.licences} cols={[{ key: "key_hint", label: t("Key", "المفتاح"), type: "mono" }, { key: "status", label: t("Status", "الحالة"), type: "badge" }, { key: "suspended", label: t("Suspended", "موقوف"), type: "bool" }, { key: "redeemed_at", label: t("Redeemed", "التفعيل"), type: "date" }, { key: "expires_at", label: t("Expires", "الانتهاء"), type: "date" }]} />
      </>}
      {tab === "projects" && <>
        <DataTable labels={L} searchable={false} rows={w.projects} cols={[{ key: "name", label: t("Name", "الاسم") }, { key: "domain", label: t("Domain", "النطاق") }, { key: "last_crawl_status", label: t("Last crawl", "آخر زحف"), type: "badge" }, { key: "archived_at", label: t("Archived", "مؤرشف"), type: "date" }]} actions={[{ label: t("Re-run crawl", "إعادة الزحف"), path: `/api/admin/projects/${id}/{id}/recrawl`, when: { field: "archived_at", eq: null } }]} />
        <h2 className="mb-2 mt-6 font-medium">{t("Recent crawls", "عمليات الزحف الأخيرة")}</h2>
        <DataTable labels={L} searchable={false} rows={w.recentCrawls} cols={[{ key: "created_at", label: t("Started", "البدء"), type: "datetime" }, { key: "status", label: t("Status", "الحالة"), type: "badge" }, { key: "pages_crawled", label: t("Pages", "الصفحات"), type: "num" }, { key: "failure_reason", label: t("Reason", "السبب") }]} />
      </>}
      {tab === "activity" && (activity?.ok ? <DataTable labels={L} searchable={false} rows={activity.data} cols={[{ key: "at", label: t("When", "متى"), type: "datetime" }, { key: "action", label: t("Action", "الإجراء"), type: "badge" }, { key: "actor_email", label: t("By", "بواسطة") }, { key: "after", label: t("Details", "التفاصيل"), type: "json" }]} /> : <p role="alert" className="card">{t("Could not load activity.", "تعذر تحميل النشاط.")}</p>)}
      {tab === "emails" && <>
        <p className="mb-3 text-sm text-[var(--muted)]">{t("Emails sent to the members of this workspace. To write to someone, open their user page.", "رسائل أُرسلت لأعضاء هذه المساحة. للكتابة لشخص افتح صفحة المستخدم.")}</p>
        <DataTable labels={L} searchable={false} rows={w.emails} cols={[{ key: "created_at", label: t("When", "متى"), type: "datetime" }, { key: "to_email", label: t("To", "إلى") }, { key: "kind", label: t("Template", "القالب"), type: "badge" }, { key: "subject", label: t("Subject", "العنوان") }, { key: "status", label: t("Status", "الحالة"), type: "badge" }]} />
      </>}
    </>
  );
}
