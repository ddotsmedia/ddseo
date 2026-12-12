import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { LEGAL, t2 } from "@/lib/public-content";
import { pageMeta } from "@/lib/seo";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; doc: string }> }): Promise<Metadata> {
  const { locale, doc } = await params; const d = LEGAL[doc];
  return d ? pageMeta(locale, `/legal/${doc}`, d.title, d.draft) : {};
}

export default async function Legal({ params }: { params: Promise<{ locale: string; doc: string }> }) {
  const { locale, doc } = await params;
  const d = LEGAL[doc];
  if (!d) notFound();
  return (
    <article className="max-w-2xl">
      <p role="note" className="mb-4 rounded border border-[var(--amber)] bg-[var(--warn-bg)] px-3 py-2 text-sm text-[var(--warn)]">{t2(d.draft, locale)}</p>
      <h1 className="text-3xl font-semibold">{t2(d.title, locale)}</h1>
      {d.sections.map((s) => (<section key={s.h.en} className="mt-6"><h2 className="text-lg font-semibold">{t2(s.h, locale)}</h2><p className="mt-1">{t2(s.p, locale)}</p></section>))}
    </article>
  );
}
