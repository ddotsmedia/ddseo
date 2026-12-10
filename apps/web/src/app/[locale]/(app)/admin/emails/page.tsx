import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { PageTitle, tableLabels, tx } from "@/components/admin-server";
import { AdminForm, DataTable } from "@/components/admin-ui";

export default async function Emails({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale);
  const [log, tpl] = await Promise.all([apiGet<Record<string, unknown>[]>("/api/admin/emails"), apiGet<{ kind: string; subject: string; body: string }[]>("/api/admin/emails/templates")]);
  return (
    <>
      <PageTitle sub={t("Message bodies are not shown here because licence emails contain keys.", "لا تُعرض نصوص الرسائل هنا لأن رسائل التراخيص تحتوي مفاتيح.")}>{t("Emails", "البريد")}</PageTitle>
      <AdminForm path="/api/admin/emails/test" fields={[{ name: "to", label: t("Send a test to (blank = you)", "إرسال تجربة إلى (فارغ = أنت)"), type: "email" }]} submit={t("Send test email", "إرسال بريد تجريبي")} okText={t("Queued. Check the log below.", "تمت الإضافة. راجع السجل أدناه.")} />
      <h2 className="mb-2 mt-6 font-medium">{t("Outgoing email log", "سجل البريد الصادر")}</h2>
      {log.ok ? <DataTable labels={tableLabels(locale)} rows={log.data} filterKey="emails" bulk={[{ label: t("Resend selected (failed only)", "إعادة إرسال المحدد (الفاشلة فقط)"), path: "/api/admin/emails/bulk-resend", when: { field: "status", ne: "sent" } }]} cols={[{ key: "created_at", label: t("When", "متى"), type: "datetime" }, { key: "to_email", label: t("To", "إلى") }, { key: "kind", label: t("Template", "القالب"), type: "badge" }, { key: "subject", label: t("Subject", "العنوان") }, { key: "status", label: t("Status", "الحالة"), type: "badge" }]} /> : <p role="alert" className="card">{t("Could not load the email log.", "تعذر تحميل سجل البريد.")}</p>}
      <h2 className="mb-2 mt-6 font-medium">{t("Template preview (sample values)", "معاينة القوالب (قيم تجريبية)")}</h2>
      <div className="grid gap-3 md:grid-cols-2">{tpl.ok && tpl.data.map((x) => <article key={x.kind} className="card"><div className="text-xs text-[var(--muted)]">{x.kind}</div><h3 className="font-medium">{x.subject}</h3><pre className="mt-2 whitespace-pre-wrap text-sm">{x.body}</pre></article>)}</div>
    </>
  );
}
