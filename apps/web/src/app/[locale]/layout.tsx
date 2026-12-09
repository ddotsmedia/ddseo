import type { ReactNode } from "react";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import Link from "next/link";
import { routing, rtlLocales } from "@/i18n/routing";
import { SampleBadge } from "@/components/sample-badge";
import "../globals.css";

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations("nav");
  const dir = rtlLocales.includes(locale) ? "rtl" : "ltr";

  return (
    <html lang={locale} dir={dir}>
      <body>
        <NextIntlClientProvider>
          <header className="border-b border-[var(--border)]">
            <nav className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3 text-sm">
              <Link href={`/${locale}`} className="font-semibold">DDSEO</Link>
              <Link href={`/${locale}`}>{t("overview")}</Link>
              <Link href={`/${locale}/site-health`}>{t("siteHealth")}</Link>
              <Link href={`/${locale}/actions`}>{t("actions")}</Link>
              <span className="ms-auto" title={t("geoTooltip")}>
                <Link href={`/${locale}/sign-in`}>{t("signIn")}</Link>
              </span>
            </nav>
          </header>
          <main className="mx-auto max-w-6xl px-4 py-6">
            <SampleBadge />
            {children}
          </main>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
