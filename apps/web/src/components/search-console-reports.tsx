"use client";
import { useState } from "react";
import { bi } from "@/lib/bi";
import { downloadFile } from "./p2-misc";
import { toast } from "./toast";

export type ReportSection = { key: string; infoClass: "connected" | "observed" | "owner_dated"; source: string; status: "ok" | "no_data" | "failed"; checkedAt: string | null; columns: string[]; rows: Record<string, string | number | null>[]; note: string };
export interface ReportsData { version: string; sections: ReportSection[] }

const TITLE: Record<string, [string, string]> = {
  discover: ["Discover", "Discover"], sitemaps: ["Sitemaps", "خرائط الموقع"], links: ["Links", "الروابط"], rich_results: ["Rich results", "النتائج الغنية"],
  crawl_stats: ["Crawl stats (from your logs)", "إحصاءات الزحف (من سجلاتك)"], manual_actions: ["Manual actions and security", "الإجراءات اليدوية والأمان"],
};
const COLUMN: Record<string, [string, string]> = {
  date: ["Date", "التاريخ"], clicks: ["Clicks", "النقرات"], impressions: ["Impressions", "مرات الظهور"], ctr: ["CTR", "نسبة النقر"], position: ["Position", "الترتيب"],
  sitemap: ["Sitemap", "الخريطة"], submitted: ["Submitted", "مُرسَل"], indexed: ["Indexed", "مفهرس"], errors: ["Errors", "أخطاء"], warnings: ["Warnings", "تحذيرات"], last_downloaded: ["Last read by Google", "آخر قراءة من Google"],
  url: ["Page", "الصفحة"], internal_links: ["Internal links", "روابط داخلية"], type: ["Result type", "نوع النتيجة"], pages: ["Pages", "صفحات"], valid_items: ["Valid items", "عناصر صالحة"],
  invalid_items: ["Items with errors", "عناصر بها أخطاء"], items_with_warnings: ["Items with warnings only", "عناصر بتحذيرات فقط"], day: ["Day", "اليوم"], verified: ["Googlebot verified", "تحقق Googlebot"],
  hits: ["Hits", "الزيارات"], status_2xx: ["2xx", "2xx"], status_3xx: ["3xx", "3xx"], status_4xx: ["4xx", "4xx"], status_5xx: ["5xx", "5xx"],
  checked_on: ["Date checked", "تاريخ الفحص"], kind: ["Check", "الفحص"], result: ["Result", "النتيجة"], note: ["Note", "ملاحظة"],
};
const INFO: Record<string, [string, string]> = { connected: ["From Search Console", "من Search Console"], observed: ["Observed by DDSEO", "رصدته DDSEO"], owner_dated: ["Owner-dated", "بتاريخ المالك"] };
const STATUS: Record<string, [string, string]> = { ok: ["Data", "بيانات"], no_data: ["No data yet (not zero)", "لا بيانات بعد (ليس صفرًا)"], failed: ["Could not fetch", "تعذّر الجلب"] };

/** Search Console reports beyond performance (C7b). Each tab shows its label, source, status and a CSV. Missing data is shown as "No data yet", never 0. */
export function SearchConsoleReports({ org, project, locale, data }: { org: string; project: string; locale: string; data: ReportsData }) {
  const x = bi(locale);
  const [tab, setTab] = useState(data.sections[0]?.key ?? "discover");
  const s = data.sections.find((v) => v.key === tab) ?? data.sections[0];
  const title = (k: string) => x(TITLE[k]?.[0] ?? k, TITLE[k]?.[1] ?? k);
  const cell = (v: string | number | null) => (v === null || v === undefined ? "—" : String(v));
  const dateOf = (v: string | null) => (v ? v.slice(0, 10) : null);
  return (
    <div className="grid gap-4" data-testid="sc-reports">
      <div role="tablist" className="flex flex-wrap gap-2">
        {data.sections.map((v) => (
          <button key={v.key} role="tab" aria-selected={v.key === tab} data-testid={`sc-tab-${v.key}`} className={v.key === tab ? "btn" : "btn btn-ghost"} onClick={() => setTab(v.key)}>{title(v.key)}</button>
        ))}
      </div>
      {s && (
        <section className="card grid gap-3" role="tabpanel" data-testid={`sc-panel-${s.key}`}>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="chip chip-neutral">{x(INFO[s.infoClass]?.[0] ?? s.infoClass, INFO[s.infoClass]?.[1] ?? s.infoClass)}</span>
            <span className="chip chip-neutral">{x("Source", "المصدر")}: {s.source}</span>
            <span className="chip chip-neutral" data-testid="sc-status">{x(STATUS[s.status]?.[0] ?? s.status, STATUS[s.status]?.[1] ?? s.status)}</span>
            {dateOf(s.checkedAt) && <span className="text-[var(--muted)]">{x("Last observed", "آخر رصد")}: {dateOf(s.checkedAt)}</span>}
          </div>
          <p className="text-xs text-[var(--muted)]">{s.note}</p>
          {s.status === "no_data" && <p className="text-sm">{s.key === "crawl_stats" ? x("Upload your server access log on the Bot logs page to see Googlebot hits.", "ارفع سجل الوصول للخادم في صفحة سجلات الزواحف لرؤية زيارات Googlebot.") : s.key === "manual_actions" ? x("Enter the date you checked on the AI search routine page.", "أدخل تاريخ الفحص في صفحة روتين بحث الذكاء الاصطناعي.") : s.key === "links" ? x("Run a crawl first; internal links come from it.", "شغّل زحفًا أولًا؛ الروابط الداخلية تأتي منه.") : x("Nothing observed yet. Search Console data appears after the connection collects it; this is not a zero.", "لا شيء مرصود بعد. تظهر بيانات Search Console بعد أن يجمعها الاتصال؛ هذا ليس صفرًا.")}</p>}
          {s.status === "failed" && <p role="alert" className="text-sm text-[var(--danger)]">{x("The last fetch failed. The page is not zero; it will retry on the next run.", "فشل الجلب الأخير. الصفحة ليست صفرًا؛ ستُعاد المحاولة في التشغيل القادم.")}</p>}
          {s.rows.length > 0 && (
            <>
              <div className="flex justify-end">
                <button type="button" className="btn btn-ghost text-xs" onClick={async () => { if (!(await downloadFile(`/api/projects/${project}/search-console/reports/csv?report=${s.key}`, org, `search-console-${s.key}.csv`))) toast(x("Could not build the file.", "تعذّر إنشاء الملف."), "error"); }}>{x("Download CSV", "تنزيل CSV")}</button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead><tr className="text-left text-xs text-[var(--muted)]">{s.columns.map((c) => <th key={c} className="py-1 pe-3 font-medium">{x(COLUMN[c]?.[0] ?? c, COLUMN[c]?.[1] ?? c)}</th>)}</tr></thead>
                  <tbody>{s.rows.map((r, i) => <tr key={i} className="border-t border-[var(--border)]">{s.columns.map((c) => <td key={c} className="py-1 pe-3 align-top break-all">{cell(r[c] ?? null)}</td>)}</tr>)}</tbody>
                </table>
              </div>
            </>
          )}
        </section>
      )}
    </div>
  );
}
