import { setRequestLocale } from "next-intl/server";
import { apiGet } from "@/lib/api";
import { PageTitle, Stat, fmtBytes, tableLabels, tx } from "@/components/admin-server";
import { DataTable } from "@/components/admin-ui";

export default async function System({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params; setRequestLocale(locale);
  const t = tx(locale);
  const r = await apiGet<Record<string, any>>("/api/admin/system");
  if (!r.ok) return <p role="alert" className="card">{t("Could not load system health.", "تعذر تحميل صحة النظام.")}</p>;
  const s = r.data, none = t("Not recorded yet", "لم يُسجّل بعد");
  const json = (v: unknown) => (v ? Object.entries(v as Record<string, unknown>).map(([k, x]) => `${k}: ${typeof x === "object" ? JSON.stringify(x) : x}`).join(" · ") : none);
  return (
    <>
      <PageTitle sub={s.snapshotAt ? `${t("Host snapshot", "لقطة الخادم")}: ${String(s.snapshotAt).slice(0, 16).replace("T", " ")}` : t("Container, deploy and backup details appear after the host script records them (see docs/DEPLOY.md).", "تظهر تفاصيل الحاويات والنشر والنسخ الاحتياطي بعد أن يسجلها سكربت الخادم (انظر docs/DEPLOY.md).")}>{t("System health", "صحة النظام")}</PageTitle>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("Release", "الإصدار")} value={<span className="font-mono text-lg">{String(s.release).slice(0, 12)}</span>} />
        <Stat label={t("Database size", "حجم قاعدة البيانات")} value={fmtBytes(s.database.sizeBytes)} hint={`${s.database.connections} ${t("connections", "اتصال")}`} />
        <Stat label={t("Redis memory", "ذاكرة Redis")} value={s.redis ? fmtBytes(s.redis.usedMemoryBytes) : t("Unavailable", "غير متاح")} />
        <Stat label={t("Disk free", "المساحة الحرة")} value={s.disk ? fmtBytes(s.disk.freeBytes) : t("Unavailable", "غير متاح")} hint={s.disk ? `${t("of", "من")} ${fmtBytes(s.disk.totalBytes)}` : undefined} />
        <Stat label={t("API uptime", "مدة تشغيل الـ API")} value={`${Math.floor(s.process.uptimeSec / 3600)}h ${Math.floor((s.process.uptimeSec % 3600) / 60)}m`} hint={`RSS ${fmtBytes(s.process.rssBytes)}`} />
        <Stat label={t("Last deploy", "آخر نشر")} value={<span className="text-base">{json(s.lastDeploy)}</span>} />
        <Stat label={t("Last backup", "آخر نسخة احتياطية")} value={<span className="text-base">{json(s.lastBackup)}</span>} />
        <Stat label={t("Restore drill", "اختبار الاستعادة")} value={<span className="text-base">{json(s.lastRestoreDrill)}</span>} />
      </div>
      <h2 className="mb-2 mt-6 font-medium">{t("DDSEO containers (CPU / memory)", "حاويات DDSEO (المعالج / الذاكرة)")}</h2>
      <DataTable labels={tableLabels(locale)} searchable={false} rows={s.containers ?? []} cols={[{ key: "name", label: t("Container", "الحاوية") }, { key: "cpu", label: "CPU" }, { key: "mem", label: t("Memory", "الذاكرة") }]} />
    </>
  );
}
