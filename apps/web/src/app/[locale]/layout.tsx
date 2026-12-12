import type { ReactNode } from "react";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { notFound } from "next/navigation";
import { Inter, IBM_Plex_Sans_Arabic, Plus_Jakarta_Sans } from "next/font/google";
import { routing, rtlLocales } from "@/i18n/routing";
import type { Metadata, Viewport } from "next";
import { SITE } from "@/lib/seo";
import { ChunkReload } from "@/components/chunk-reload";
import "../globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const arabic = IBM_Plex_Sans_Arabic({ subsets: ["arabic"], weight: ["400", "500", "600"], variable: "--font-arabic", display: "swap" });
const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], weight: ["700", "800"], variable: "--font-jakarta", display: "swap" });

export const viewport: Viewport = { themeColor: "#0e5e55" };

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const ar = (await params).locale === "ar";
  return {
    metadataBase: new URL(SITE),
    title: { default: ar ? "DDSEO: اعرف كيف يظهر موقعك في Google وفي إجابات الذكاء الاصطناعي" : "DDSEO: see how your website shows up on Google and in AI answers", template: "%s | DDSEO" },
    icons: { apple: "/icons/apple-touch-icon.png" },
    appleWebApp: { capable: true, title: "DDSEO", statusBarStyle: "black-translucent" },
    description: ar ? "فحص مجاني لموقعك: السيو ومحركات الإجابة والذكاء الاصطناعي بالعربية والإنجليزية." : "Free check of your site for SEO, answer engines and AI search, in English and Arabic.",
  };
}

export default async function LocaleLayout({ children, params }: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const dir = rtlLocales.includes(locale) ? "rtl" : "ltr";

  return (
    <html lang={locale} dir={dir} className={`${inter.variable} ${arabic.variable} ${jakarta.variable}`}>
      <body>
        <ChunkReload />
        <NextIntlClientProvider>
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
