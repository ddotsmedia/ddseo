import type { ReactNode } from "react";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import { Inter, IBM_Plex_Sans_Arabic } from "next/font/google";
import { routing, rtlLocales } from "@/i18n/routing";
import { Shell } from "@/components/shell";
import "../globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const arabic = IBM_Plex_Sans_Arabic({ subsets: ["arabic"], weight: ["400", "500", "600"], variable: "--font-arabic", display: "swap" });

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const dir = rtlLocales.includes(locale) ? "rtl" : "ltr";
  const jar = await cookies();
  const signedIn = jar.has("better-auth.session_token") || jar.has("__Secure-better-auth.session_token");

  return (
    <html lang={locale} dir={dir} className={`${inter.variable} ${arabic.variable}`}>
      <body>
        <NextIntlClientProvider>
          {signedIn ? <Shell locale={locale}>{children}</Shell> : <main className="mx-auto max-w-6xl px-4 py-10">{children}</main>}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
