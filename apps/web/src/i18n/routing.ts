import { defineRouting } from "next-intl/routing";

export const locales = ["en", "ar"] as const;
export type Locale = (typeof locales)[number];
export const rtlLocales: readonly Locale[] = ["ar"];

/** Clean URLs: English is unprefixed (default), Arabic under /ar. Detection is off so "/" is always the English home (200, no redirect); the language is chosen by the URL. */
export const routing = defineRouting({
  locales,
  defaultLocale: "en",
  localePrefix: "as-needed",
  localeDetection: false,
});
