import Link from "next/link";
import type { ReactNode } from "react";
import type { TableLabels } from "./admin-table";
import { InfoTip } from "./info-tip";
import { lp } from "@/lib/paths";

export const tx = (locale: string) => (en: string, ar: string) => (locale === "ar" ? ar : en);

export const tableLabels = (locale: string): TableLabels => {
  const t = tx(locale);
  return { search: t("Search…", "بحث…"), prev: t("Previous", "السابق"), next: t("Next", "التالي"), page: t("Page", "صفحة"), empty: t("Nothing here yet.", "لا يوجد شيء بعد."), yes: t("Yes", "نعم"), no: t("No", "لا"),
    cancel: t("Cancel", "إلغاء"), ok: t("Save", "حفظ"), undo: t("Undo", "تراجع"), undoIn: t("Done in", "ينفّذ بعد"), selected: t("selected", "محدد"), selectAll: t("Select all on this page", "تحديد كل هذه الصفحة"), selectRow: t("Select row", "تحديد الصف"),
    saveFilter: t("Save this search", "حفظ هذا البحث"), filterName: t("Name for this search", "اسم لهذا البحث"), savedFilters: t("Saved searches", "عمليات بحث محفوظة"), done: t("Done", "تم") };
};

const TABS: [string, string, string][] = [
  ["", "Today", "اليوم"], ["/users", "Users", "المستخدمون"], ["/workspaces", "Workspaces", "مساحات العمل"], ["/licences", "Licences", "التراخيص"], ["/requests", "Requests", "الطلبات"],
  ["/projects", "Projects", "المشاريع"], ["/queues", "Queues", "الطوابير"], ["/providers", "Providers", "المزوّدون"], ["/system", "System", "النظام"], ["/emails", "Emails", "البريد"], ["/outreach", "Outreach links", "روابط التواصل"], ["/updates", "Google updates", "تحديثات جوجل"],
  ["/settings", "Settings", "الإعدادات"], ["/admins", "Admins", "المسؤولون"], ["/audit", "Audit log", "سجل التدقيق"], ["/guide", "Guide", "الدليل"],
];

export function AdminNav({ locale }: { locale: string }) {
  const t = tx(locale);
  return (
    <nav aria-label={t("Admin sections", "أقسام الإدارة")} className="tabs mb-5 flex-wrap">
      {TABS.map(([h, en, ar]) => <Link key={h} href={`${lp(locale)}/admin${h}`} className="tab">{t(en, ar)}</Link>)}
    </nav>
  );
}

export function PageTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return <div className="mb-4"><h1 className="text-2xl font-semibold">{children}</h1>{sub && <p className="mt-1 text-sm text-[var(--muted)]">{sub}</p>}</div>;
}

export function Stat({ label, value, hint, tip }: { label: string; value: ReactNode; hint?: string; tip?: string }) {
  return <div className="card"><div className="text-sm text-[var(--muted)]">{label}{tip && <InfoTip text={tip} />}</div><div className="mt-1 text-2xl font-semibold">{value}</div>{hint && <div className="mt-1 text-xs text-[var(--muted)]">{hint}</div>}</div>;
}

/** Accessible SVG bar chart: one bar per day, title + text summary for screen readers. */
export function BarChart({ title, data, color = "var(--chart-2)", caption, tip }: { title: string; data: { day: string; n: number }[]; color?: string; caption?: string; tip?: string }) {
  const max = Math.max(1, ...data.map((d) => d.n)), w = 600, h = 120, bw = w / data.length;
  const total = data.reduce((s, d) => s + d.n, 0);
  return (
    <figure className="card">
      <figcaption className="mb-2 flex items-baseline justify-between text-sm"><span className="font-medium">{title}{tip && <InfoTip text={tip} />}</span><span className="text-[var(--muted)]">{total}</span></figcaption>
      {caption && <p className="mb-1 text-sm" data-testid="chart-caption">{caption}</p>}
      <svg viewBox={`0 0 ${w} ${h + 16}`} role="img" aria-label={`${title}: ${total}`} className="h-32 w-full">
        {data.map((d, i) => { const bh = (d.n / max) * h; return <rect key={d.day} x={i * bw + 1} y={h - bh} width={Math.max(1, bw - 2)} height={bh} fill={color} rx="1"><title>{`${d.day}: ${d.n}`}</title></rect>; })}
        <line x1="0" y1={h} x2={w} y2={h} stroke="currentColor" strokeOpacity="0.2" />
        <text x="0" y={h + 12} fontSize="9" fill="currentColor" fillOpacity="0.6">{data[0]?.day.slice(5)}</text>
        <text x={w} y={h + 12} fontSize="9" textAnchor="end" fill="currentColor" fillOpacity="0.6">{data.at(-1)?.day.slice(5)}</text>
      </svg>
    </figure>
  );
}

const PALETTE = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--accent)", "var(--danger)"];
/** Stacked daily spend per provider (USD). */
export function SpendChart({ title, data, empty }: { title: string; data: { day: string; byProvider: Record<string, number> }[]; empty: string }) {
  const providers = [...new Set(data.flatMap((d) => Object.keys(d.byProvider)))];
  const totals = data.map((d) => Object.values(d.byProvider).reduce((s, v) => s + v, 0)), max = Math.max(0.0001, ...totals);
  const w = 600, h = 120, bw = w / data.length, sum = totals.reduce((s, v) => s + v, 0);
  return (
    <figure className="card">
      <figcaption className="mb-2 flex items-baseline justify-between text-sm"><span className="font-medium">{title}</span><span className="text-[var(--muted)]">${sum.toFixed(2)}</span></figcaption>
      {providers.length === 0 ? <p className="py-8 text-center text-sm text-[var(--muted)]">{empty}</p> : (
        <>
          <svg viewBox={`0 0 ${w} ${h + 16}`} role="img" aria-label={`${title}: $${sum.toFixed(2)}`} className="h-32 w-full">
            {data.map((d, i) => { let y = h; return <g key={d.day}>{providers.map((p, pi) => { const v = d.byProvider[p] ?? 0, bh = (v / max) * h; y -= bh; return v > 0 ? <rect key={p} x={i * bw + 1} y={y} width={Math.max(1, bw - 2)} height={bh} fill={PALETTE[pi % PALETTE.length]}><title>{`${d.day} ${p}: $${v.toFixed(3)}`}</title></rect> : null; })}</g>; })}
            <line x1="0" y1={h} x2={w} y2={h} stroke="currentColor" strokeOpacity="0.2" />
          </svg>
          <ul className="mt-1 flex flex-wrap gap-3 text-xs">{providers.map((p, i) => <li key={p} className="flex items-center gap-1"><span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: PALETTE[i % PALETTE.length] }} />{p}</li>)}</ul>
        </>
      )}
    </figure>
  );
}

/** One plain sentence for a daily series: "12 sign-ups in the last 7 days, up from 7 the 7 days before." */
export function weekCaption(data: { n: number }[], nounEn: string, nounAr: string, locale: string): string {
  const sum = (a: { n: number }[]) => a.reduce((s, d) => s + d.n, 0);
  const now = sum(data.slice(-7)), before = sum(data.slice(-14, -7));
  if (locale === "ar") return now === before ? `${now} ${nounAr} في آخر 7 أيام، مثل الأسبوع السابق.` : `${now} ${nounAr} في آخر 7 أيام، ${now > before ? "ارتفاعاً" : "انخفاضاً"} من ${before} في الأسبوع السابق.`;
  return now === before ? `${now} ${nounEn} in the last 7 days, the same as the 7 days before.` : `${now} ${nounEn} in the last 7 days, ${now > before ? "up" : "down"} from ${before} the 7 days before.`;
}

export const fmtBytes = (b: number | null | undefined) => (b == null ? "—" : b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(1)} MB`);
export const fmtUsd = (n: number | null | undefined) => (n == null ? "—" : `$${n.toFixed(2)}`);

/** Tabs inside one detail page (?tab=...). Server-rendered links, so each tab is a normal page with no client state. */
export function DetailTabs({ base, tabs, current, label }: { base: string; tabs: [string, string][]; current: string; label: string }) {
  return (
    <nav aria-label={label} className="tabs mb-4 mt-4" data-testid="detail-tabs">
      {tabs.map(([id, text]) => <Link key={id} href={`${base}?tab=${id}`} className={`tab${current === id ? " is-active" : ""}`} aria-current={current === id ? "page" : undefined}>{text}</Link>)}
    </nav>
  );
}
