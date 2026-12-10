import type { MetadataRoute } from "next";
import { LOCALES, PUBLIC_PATHS, SITE } from "@/lib/seo";

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PATHS.flatMap((p) => LOCALES.map((l) => ({
    url: `${SITE}/${l}${p}`, changeFrequency: "weekly" as const, priority: p === "/welcome" ? 1 : 0.6,
    alternates: { languages: { en: `${SITE}/en${p}`, ar: `${SITE}/ar${p}` } },
  })));
}
