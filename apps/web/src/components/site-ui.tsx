import type { ReactNode } from "react";
import Link from "next/link";
import { t2 } from "@/lib/public-content";
import { DRAFT_NOTE, SAMPLE_BADGE } from "@/lib/site-content";
import { home, lp } from "@/lib/paths";

export const DraftBanner = ({ locale }: { locale: string }) => <p role="note" className="mb-4 rounded-lg border border-[var(--amber)] bg-[var(--warn-bg)] px-3 py-2 text-sm text-[var(--warn)]" data-testid="draft-banner">{t2(DRAFT_NOTE, locale)}</p>;
export const SampleBadge = ({ locale }: { locale: string }) => <span className="chip chip-neutral" data-testid="sample-badge">{t2(SAMPLE_BADGE, locale)}</span>;

/** A product-style card built from sample data (no real customer data), always badged "Sample data". */
export function SampleFrame({ locale, title, rows, note }: { locale: string; title: string; rows: [string, string][]; note?: string }) {
  return (
    <figure className="card grid gap-3 p-4" data-testid="sample-frame" aria-label={title}>
      <figcaption className="flex items-center justify-between gap-2"><span className="font-semibold" dir="auto">{title}</span><SampleBadge locale={locale} /></figcaption>
      <ul className="grid gap-2 text-sm" dir="ltr">
        {rows.map(([k, v]) => <li key={k} className="flex justify-between gap-3 border-b border-[var(--border)] pb-1 last:border-0"><span>{k}</span><strong>{v}</strong></li>)}
      </ul>
      {note && <p className="text-sm text-[var(--muted)]" dir="auto">{note}</p>}
    </figure>
  );
}

export function PageTitle({ locale, h, sub, children }: { locale: string; h: string; sub?: string; children?: ReactNode }) {
  return (
    <header className="mb-6 max-w-3xl">
      <nav aria-label="Breadcrumb" className="text-sm text-[var(--muted)]"><Link href={`${home(locale)}`} className="hover:underline">DDSEO</Link></nav>
      <h1 className="mt-2 text-3xl font-semibold">{h}</h1>
      {sub && <p className="mt-2 text-[var(--muted)]">{sub}</p>}
      {children}
    </header>
  );
}

export function StartCta({ locale }: { locale: string }) {
  return (
    <div className="card mt-8 flex flex-wrap items-center gap-3 p-4">
      <p className="text-sm font-medium">{t2({ en: "Try it on your own site. Free, no card.", ar: "جرّبه على موقعك. مجانًا وبلا بطاقة." }, locale)}</p>
      <Link href={`${lp(locale)}/sign-up`} className="btn">{t2({ en: "Start free", ar: "ابدأ مجانًا" }, locale)}</Link>
      <Link href={`${lp(locale)}/request-licence`} className="btn btn-ghost">{t2({ en: "Request a free licence key", ar: "اطلب مفتاح ترخيص مجاني" }, locale)}</Link>
    </div>
  );
}
