import { notFound } from "next/navigation";
import Link from "next/link";
import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo";
import { t2 } from "@/lib/public-content";
import { TOOLS } from "@/lib/site-content";
import { PageTitle } from "@/components/site-ui";
import { ToolByslug } from "@/components/free-tools";
import { lp } from "@/lib/paths";

export async function generateMetadata({ params }: { params: Promise<{ locale: string; tool: string }> }): Promise<Metadata> {
  const { locale, tool } = await params; const t = TOOLS.find((x) => x.slug === tool);
  return t ? pageMeta(locale, `/tools/${tool}`, t.title, t.desc) : {};
}

export default async function ToolPage({ params }: { params: Promise<{ locale: string; tool: string }> }) {
  const { locale, tool } = await params;
  const t = TOOLS.find((x) => x.slug === tool);
  if (!t) notFound();
  return (
    <div className="max-w-3xl">
      <PageTitle locale={locale} h={t2(t.title, locale)} sub={t2(t.desc, locale)} />
      <ToolByslug slug={t.slug} />
      <p className="mt-8 text-sm"><Link href={`${lp(locale)}/tools`} className="underline">{t2({ en: "All free tools", ar: "كل الأدوات المجانية" }, locale)}</Link></p>
    </div>
  );
}
