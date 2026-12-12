import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { BarChart, PageTitle, SpendChart, Stat, fmtUsd, tableLabels, tx, weekCaption } from "@/components/admin-server";
import { DataTable, type RowAction } from "@/components/admin-ui";
import { lp } from "@/lib/paths";

type Dash = { cards: Record<string, number | null>; charts: { signups: { day: string; n: number }[]; redemptions: { day: string; n: number }[]; crawls: { day: string; n: number }[]; spend: { day: string; byProvider: Record<string, number> }[] }; tables: { latestSignups: Record<string, unknown>[]; failedJobs: Record<string, unknown>[]; topWorkspacesBySpend: Record<string, unknown>[] } };
type Today = { requests: Record<string, unknown>[]; unverifiedRequests: number; failed: Record<string, unknown>[]; expiring: Record<string, unknown>[]; signups: Record<string, unknown>[]; counts: { requests: number; failed: number; expiring: number; signups: number } };

export default async function AdminToday({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale), L = tableLabels(locale);
  const [td, r] = await Promise.all([apiGet<Today>("/api/admin/today"), apiGet<Dash>("/api/admin/dashboard")]);
  const loc = locale === "ar" ? "ar" : "en";
  const reqActions: RowAction[] = [
    { label: t("Approve", "موافقة"), path: "/api/admin/requests/{id}/approve", undo: true },
    { label: t("Reject", "رفض"), path: "/api/admin/requests/{id}/reject", prompt: t("Reason (sent to the requester):", "السبب (يُرسل لصاحب الطلب):"), promptKey: "reason", danger: true },
  ];
  const sec = (title: string, n: number, hint: string) => <h2 className="mb-2 mt-5 flex items-center gap-2 font-medium">{title} <span className="rounded-full bg-[var(--accent-tint)] px-2 text-xs">{n}</span><span className="text-xs font-normal text-[var(--muted)]">{hint}</span></h2>;
  return (
    <>
      <PageTitle sub={t("What needs you today. Every button works in one click; approvals and emails can be undone for 10 seconds.", "ما يحتاجك اليوم. كل زر بنقرة واحدة؛ يمكن التراجع عن الموافقات والرسائل خلال 10 ثوانٍ.")}>{t("Today", "اليوم")}</PageTitle>
      {td.ok ? (
        <div data-testid="today-inbox">
          {td.data.counts.requests + td.data.counts.failed + td.data.counts.expiring === 0 && <p className="card text-sm" role="status">{t("All clear: no pending requests, failed jobs or ending licences.", "كل شيء على ما يرام: لا طلبات معلّقة ولا مهام فاشلة ولا تراخيص تنتهي.")}</p>}
          {td.data.counts.requests > 0 && <>
            {sec(t("Licence requests to approve", "طلبات تراخيص للموافقة"), td.data.counts.requests, td.data.unverifiedRequests ? `${td.data.unverifiedRequests} ${t("more are waiting for the person to confirm their email", "أخرى بانتظار تأكيد البريد")}` : "")}
            <DataTable labels={L} searchable={false} filterKey="today-requests" rows={td.data.requests} actions={reqActions} bulk={[{ label: t("Approve selected", "الموافقة على المحدد"), path: "/api/admin/requests/bulk-approve" }]} cols={[{ key: "email", label: "Email" }, { key: "company", label: t("Company", "الشركة") }, { key: "site", label: t("Site", "الموقع") }, { key: "created_at", label: t("Requested", "الطلب"), type: "datetime" }]} />
          </>}
          {td.data.counts.failed > 0 && <>
            {sec(t("Crawls that failed", "عمليات زحف فاشلة"), td.data.counts.failed, t("the newest run of each project failed", "آخر زحف لكل مشروع فشل"))}
            <DataTable labels={L} searchable={false} rowKey="run_id" rows={td.data.failed} actions={[{ label: t("Retry", "إعادة المحاولة"), path: "/api/admin/projects/{orgId}/{project_id}/recrawl" }]} cols={[{ key: "workspace", label: t("Workspace", "مساحة العمل"), href: `${lp(locale)}/admin/workspaces/{orgId}` }, { key: "domain", label: t("Site", "الموقع") }, { key: "failure_reason", label: t("Reason", "السبب") }, { key: "created_at", label: t("When", "متى"), type: "datetime" }]} />
          </>}
          {td.data.counts.expiring > 0 && <>
            {sec(t("Licences ending within 14 days", "تراخيص تنتهي خلال 14 يوماً"), td.data.counts.expiring, "")}
            <DataTable labels={L} searchable={false} rowKey="org_id" rows={td.data.expiring} bulk={[{ label: t("Extend selected 30 days", "تمديد المحدد 30 يوماً"), path: "/api/admin/workspaces/bulk-extend", body: { days: 30 } }]} actions={[
              { label: t("Extend 30 days", "تمديد 30 يوماً"), path: "/api/admin/workspaces/{org_id}/extend", body: { days: 30 }, undo: true },
              { label: t("Email", "بريد"), path: "/api/admin/users/{user_id}/email", body: { template: "expiring", locale: loc }, undo: true, when: { field: "user_id", truthy: true } },
            ]} cols={[{ key: "workspace", label: t("Workspace", "مساحة العمل"), href: `${lp(locale)}/admin/workspaces/{org_id}` }, { key: "email", label: "Email" }, { key: "days_left", label: t("Days left", "الأيام المتبقية"), type: "num" }]} />
          </>}
          {td.data.counts.signups > 0 && <>
            {sec(t("New sign-ups (7 days)", "تسجيلات جديدة (7 أيام)"), td.data.counts.signups, "")}
            <DataTable labels={L} searchable={false} rows={td.data.signups} actions={[{ label: t("Send welcome email", "إرسال بريد ترحيب"), path: "/api/admin/users/{id}/email", body: { template: "welcome", locale: loc }, undo: true }]} cols={[{ key: "email", label: "Email", href: `${lp(locale)}/admin/users/{id}` }, { key: "created_at", label: t("Signed up", "التسجيل"), type: "datetime" }, { key: "verified", label: t("Verified", "موثّق"), type: "bool" }]} />
          </>}
        </div>
      ) : <p role="alert" className="card">{t("Could not load the inbox.", "تعذر تحميل صندوق اليوم.")}</p>}

      <h2 className="mb-2 mt-8 text-lg font-semibold">{t("Platform figures", "أرقام المنصة")}</h2>
      {!r.ok ? <p role="alert" className="card">{t("Could not load the dashboard.", "تعذر تحميل لوحة المعلومات.")}</p> : (() => {
        const { cards: c, charts, tables } = r.data;
        return (
          <>
            <p className="mb-3 text-sm text-[var(--muted)]">{t("Workspace figures cover the 300 newest workspaces.", "تغطي أرقام مساحات العمل أحدث 300 مساحة.")}</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Stat label={t("Signups today", "تسجيلات اليوم")} value={c.signupsToday} hint={`${c.signups7d} / 7d · ${c.signups30d} / 30d`} tip={t("New accounts created today, excluding internal test accounts.", "حسابات جديدة أُنشئت اليوم دون حسابات الاختبار الداخلية.")} />
              <Stat label={t("Active licences", "تراخيص نشطة")} value={c.activeLicences} hint={`${c.expiring14d} ${t("expire in 14 days", "تنتهي خلال 14 يوماً")}`} tip={t("Growth licences that are redeemed, not suspended and not yet expired.", "تراخيص Growth المفعّلة وغير الموقوفة ولم تنتهِ بعد.")} />
              <Stat label={t("Licence requests pending", "طلبات تراخيص معلّقة")} value={c.requestsPending} tip={t("People who confirmed their email and wait for your approval (only when manual approval is on).", "أشخاص أكدوا بريدهم وينتظرون موافقتك (عند تفعيل الموافقة اليدوية).")} />
              <Stat label={t("Active workspaces", "مساحات عمل نشطة")} value={c.activeWorkspaces} hint={t("activity in the last 30 days", "نشاط آخر 30 يوماً")} tip={t("Workspaces that ran a crawl, rank check or AI check recently.", "مساحات أجرت زحفاً أو فحص ترتيب أو فحص ذكاء مؤخراً.")} />
              <Stat label={t("Crawls today", "عمليات الزحف اليوم")} value={c.crawlsToday} hint={`${c.pagesCrawled30d} ${t("pages in 30 days", "صفحة خلال 30 يوماً")}`} tip={t("Site audits started today across all workspaces.", "فحوص موقع بدأت اليوم في كل المساحات.")} />
              <Stat label={t("Rank / AI checks today", "فحوص الترتيب / الذكاء اليوم")} value={`${c.rankChecksToday} / ${c.aiChecksToday}`} tip={t("Keyword rank observations and AI answer checks recorded today.", "ملاحظات ترتيب الكلمات وفحوص إجابات الذكاء المسجلة اليوم.")} />
              <Stat label={t("Provider spend today", "إنفاق المزوّدين اليوم")} value={fmtUsd(c.providerSpendTodayUsd)} hint={`${t("month", "الشهر")} ${fmtUsd(c.providerSpendMonthUsd)} · ${t("workspace budgets", "ميزانيات المساحات")} ${fmtUsd(c.providerBudgetMonthUsd)}${c.providerCapMonthUsd ? ` · ${t("caps", "الحدود")} ${fmtUsd(c.providerCapMonthUsd)}` : ""}`} tip={t("What data providers charged today. Free plans have a small monthly spend cap.", "ما خصمه مزوّدو البيانات اليوم. للخطة المجانية سقف إنفاق شهري صغير.")} />
              <Stat label={t("Crawl error rate (7 days)", "نسبة فشل الزحف (7 أيام)")} value={c.errorRate7d === null ? "—" : `${c.errorRate7d}%`} hint={c.errorRate7d === null ? t("no crawls yet", "لا زحف بعد") : undefined} tip={t("Share of crawls in the last 7 days that failed. Above 10% is worth a look.", "نسبة عمليات الزحف الفاشلة في آخر 7 أيام. فوق 10% تستحق المراجعة.")} />
            </div>
            <div className="mt-5 grid gap-3 md:grid-cols-2">
              <BarChart title={t("Signups per day", "التسجيلات يومياً")} data={charts.signups} caption={weekCaption(charts.signups, t("sign-ups", "تسجيلاً"), "تسجيلاً", locale)} tip={t("One bar per day for the last 30 days.", "عمود لكل يوم خلال آخر 30 يوماً.")} />
              <BarChart title={t("Licence redemptions per day", "تفعيل التراخيص يومياً")} data={charts.redemptions} color="var(--chart-2)" caption={weekCaption(charts.redemptions, t("licences redeemed", "ترخيصاً مفعّلاً"), "ترخيصاً مفعّلاً", locale)} tip={t("How many people entered a licence key (upgraded to Growth) each day.", "كم شخصاً أدخل مفتاح ترخيص (ترقية إلى Growth) كل يوم.")} />
              <BarChart title={t("Crawls per day", "الزحف يومياً")} data={charts.crawls} color="var(--chart-1)" caption={weekCaption(charts.crawls, t("crawls", "عملية زحف"), "عملية زحف", locale)} tip={t("Site audits started per day.", "فحوص المواقع التي بدأت كل يوم.")} />
              <SpendChart title={t("Provider spend per day (USD)", "إنفاق المزوّدين يومياً (دولار)")} data={charts.spend} empty={t("No provider spend recorded yet.", "لا إنفاق مسجل بعد.")} />
            </div>
            <h2 className="mb-2 mt-6 font-medium">{t("Latest signups", "أحدث التسجيلات")}</h2>
            <DataTable labels={L} searchable={false} cols={[{ key: "email", label: "Email", href: `${lp(locale)}/admin/users/{id}` }, { key: "created_at", label: t("Signed up", "تاريخ التسجيل"), type: "datetime" }, { key: "verified", label: t("Verified", "موثّق"), type: "bool" }]} rows={tables.latestSignups} />
            <h2 className="mb-2 mt-6 font-medium">{t("Top workspaces by spend this month", "أعلى مساحات العمل إنفاقاً هذا الشهر")}</h2>
            <DataTable labels={L} searchable={false} cols={[{ key: "name", label: t("Workspace", "مساحة العمل"), href: `${lp(locale)}/admin/workspaces/{orgId}` }, { key: "spendUsd", label: "USD", type: "usd" }]} rows={tables.topWorkspacesBySpend} />
          </>
        );
      })()}
    </>
  );
}
