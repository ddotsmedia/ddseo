import Link from "next/link";
import type { ReactNode } from "react";
import type { TableLabels } from "./admin-ui";

export const tx = (locale: string) => (en: string, ar: string) => (locale === "ar" ? ar : en);

export const tableLabels = (locale: string): TableLabels => {
  const t = tx(locale);
  return { search: t("Search…", "بحث…"), prev: t("Previous", "السابق"), next: t("Next", "التالي"), page: t("Page", "صفحة"), empty: t("Nothing here yet.", "لا يوجد شيء بعد."), yes: t("Yes", "نعم"), no: t("No", "لا") };
};

const TABS: [string, string, string][] = [
  ["", "Dashboard", "لوحة المعلومات"], ["/users", "Users", "المستخدمون"], ["/workspaces", "Workspaces", "مساحات العمل"], ["/licences", "Licences", "التراخيص"], ["/requests", "Requests", "الطلبات"],
  ["/projects", "Projects", "المشاريع"], ["/queues", "Queues", "الطوابير"], ["/providers", "Providers", "المزوّدون"], ["/system", "System", "النظام"], ["/emails", "Emails", "البريد"],
  ["/settings", "Settings", "الإعدادات"], ["/admins", "Admins", "المسؤولون"], ["/audit", "Audit log", "سجل التدقيق"],
];

export function AdminNav({ locale }: { locale: string }) {
  const t = tx(locale);
  return (
    <nav aria-label={t("Admin sections", "أقسام الإدارة")} className="mb-5 flex flex-wrap gap-1 border-b border-[var(--border)] pb-3">
      {TABS.map(([h, en, ar]) => <Link key={h} href={`/${locale}/admin${h}`} className="rounded-lg px-3 py-1.5 text-sm hover:bg-slate-100">{t(en, ar)}</Link>)}
    </nav>
  );
}

export function PageTitle({ children, sub }: { children: ReactNode; sub?: ReactNode }) {
  return <div className="mb-4"><h1 className="text-2xl font-semibold">{children}</h1>{sub && <p className="mt-1 text-sm text-[var(--muted)]">{sub}</p>}</div>;
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return <div className="card"><div className="text-sm text-[var(--muted)]">{label}</div><div className="mt-1 text-2xl font-semibold">{value}</div>{hint && <div className="mt-1 text-xs text-[var(--muted)]">{hint}</div>}</div>;
}

/** Accessible SVG bar chart: one bar per day, title + text summary for screen readers. */
export function BarChart({ title, data, color = "#1d4ed8" }: { title: string; data: { day: string; n: number }[]; color?: string }) {
  const max = Math.max(1, ...data.map((d) => d.n)), w = 600, h = 120, bw = w / data.length;
  const total = data.reduce((s, d) => s + d.n, 0);
  return (
    <figure className="card">
      <figcaption className="mb-2 flex items-baseline justify-between text-sm"><span className="font-medium">{title}</span><span className="text-[var(--muted)]">{total}</span></figcaption>
      <svg viewBox={`0 0 ${w} ${h + 16}`} role="img" aria-label={`${title}: ${total}`} className="h-32 w-full">
        {data.map((d, i) => { const bh = (d.n / max) * h; return <rect key={d.day} x={i * bw + 1} y={h - bh} width={Math.max(1, bw - 2)} height={bh} fill={color} rx="1"><title>{`${d.day}: ${d.n}`}</title></rect>; })}
        <line x1="0" y1={h} x2={w} y2={h} stroke="currentColor" strokeOpacity="0.2" />
        <text x="0" y={h + 12} fontSize="9" fill="currentColor" fillOpacity="0.6">{data[0]?.day.slice(5)}</text>
        <text x={w} y={h + 12} fontSize="9" textAnchor="end" fill="currentColor" fillOpacity="0.6">{data.at(-1)?.day.slice(5)}</text>
      </svg>
    </figure>
  );
}

const PALETTE = ["#1d4ed8", "#0f766e", "#b45309", "#7c3aed", "#be123c", "#475569"];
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

export const fmtBytes = (b: number | null | undefined) => (b == null ? "—" : b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(1)} MB`);
export const fmtUsd = (n: number | null | undefined) => (n == null ? "—" : `$${n.toFixed(2)}`);
