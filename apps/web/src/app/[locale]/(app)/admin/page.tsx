import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { BarChart, PageTitle, SpendChart, Stat, fmtUsd, tableLabels, tx } from "@/components/admin-server";
import { DataTable } from "@/components/admin-ui";

type Dash = { cards: Record<string, number | null>; charts: { signups: { day: string; n: number }[]; redemptions: { day: string; n: number }[]; crawls: { day: string; n: number }[]; spend: { day: string; byProvider: Record<string, number> }[] }; tables: { latestSignups: Record<string, unknown>[]; failedJobs: Record<string, unknown>[]; topWorkspacesBySpend: Record<string, unknown>[] } };

export default async function AdminDashboard({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale), L = tableLabels(locale);
  const r = await apiGet<Dash>("/api/admin/dashboard");
  if (!r.ok) return <p role="alert" className="card">{t("Could not load the dashboard.", "تعذر تحميل لوحة المعلومات.")}</p>;
  const { cards: c, charts, tables } = r.data;
  return (
    <>
      <PageTitle sub={t("Platform-wide figures. Workspace figures cover the 300 newest workspaces.", "أرقام المنصة. تغطي أرقام مساحات العمل أحدث 300 مساحة.")}>{t("Admin dashboard", "لوحة الإدارة")}</PageTitle>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("Signups today", "تسجيلات اليوم")} value={c.signupsToday} hint={`${c.signups7d} / 7d · ${c.signups30d} / 30d`} />
        <Stat label={t("Active licences", "تراخيص نشطة")} value={c.activeLicences} hint={`${c.expiring14d} ${t("expire in 14 days", "تنتهي خلال 14 يوماً")}`} />
        <Stat label={t("Licence requests pending", "طلبات تراخيص معلّقة")} value={c.requestsPending} />
        <Stat label={t("Active workspaces", "مساحات عمل نشطة")} value={c.activeWorkspaces} hint={t("activity in the last 30 days", "نشاط آخر 30 يوماً")} />
        <Stat label={t("Crawls today", "عمليات الزحف اليوم")} value={c.crawlsToday} hint={`${c.pagesCrawled30d} ${t("pages in 30 days", "صفحة خلال 30 يوماً")}`} />
        <Stat label={t("Rank / AI checks today", "فحوص الترتيب / الذكاء اليوم")} value={`${c.rankChecksToday} / ${c.aiChecksToday}`} />
        <Stat label={t("Provider spend today", "إنفاق المزوّدين اليوم")} value={fmtUsd(c.providerSpendTodayUsd)} hint={`${t("month", "الشهر")} ${fmtUsd(c.providerSpendMonthUsd)} · ${t("workspace budgets", "ميزانيات المساحات")} ${fmtUsd(c.providerBudgetMonthUsd)}${c.providerCapMonthUsd ? ` · ${t("caps", "الحدود")} ${fmtUsd(c.providerCapMonthUsd)}` : ""}`} />
        <Stat label={t("Crawl error rate (7 days)", "نسبة فشل الزحف (7 أيام)")} value={c.errorRate7d === null ? "—" : `${c.errorRate7d}%`} hint={c.errorRate7d === null ? t("no crawls yet", "لا زحف بعد") : undefined} />
      </div>
      <div className="mt-5 grid gap-3 md:grid-cols-2">
        <BarChart title={t("Signups per day", "التسجيلات يومياً")} data={charts.signups} />
        <BarChart title={t("Licence redemptions per day", "تفعيل التراخيص يومياً")} data={charts.redemptions} color="#0f766e" />
        <BarChart title={t("Crawls per day", "الزحف يومياً")} data={charts.crawls} color="#7c3aed" />
        <SpendChart title={t("Provider spend per day (USD)", "إنفاق المزوّدين يومياً (دولار)")} data={charts.spend} empty={t("No provider spend recorded yet.", "لا إنفاق مسجل بعد.")} />
      </div>
      <h2 className="mb-2 mt-6 font-medium">{t("Latest signups", "أحدث التسجيلات")}</h2>
      <DataTable labels={L} searchable={false} cols={[{ key: "email", label: "Email", href: `/${locale}/admin/users/{id}` }, { key: "created_at", label: t("Signed up", "تاريخ التسجيل"), type: "datetime" }, { key: "verified", label: t("Verified", "موثّق"), type: "bool" }]} rows={tables.latestSignups} />
      <h2 className="mb-2 mt-6 font-medium">{t("Failed crawls", "عمليات زحف فاشلة")}</h2>
      <DataTable labels={L} searchable={false} cols={[{ key: "workspace", label: t("Workspace", "مساحة العمل"), href: `/${locale}/admin/workspaces/{orgId}` }, { key: "reason", label: t("Reason", "السبب") }, { key: "at", label: t("When", "متى"), type: "datetime" }]} rows={tables.failedJobs} />
      <h2 className="mb-2 mt-6 font-medium">{t("Top workspaces by spend this month", "أعلى مساحات العمل إنفاقاً هذا الشهر")}</h2>
      <DataTable labels={L} searchable={false} cols={[{ key: "name", label: t("Workspace", "مساحة العمل"), href: `/${locale}/admin/workspaces/{orgId}` }, { key: "spendUsd", label: "USD", type: "usd" }]} rows={tables.topWorkspacesBySpend} />
    </>
  );
}
