import type { MetadataRoute } from "next";
import { LOCALES, PUBLIC_PATHS, pageUrl } from "@/lib/seo";

export default function sitemap(): MetadataRoute.Sitemap {
  return PUBLIC_PATHS.flatMap((p) => LOCALES.map((l) => ({
    url: pageUrl(l, p), changeFrequency: "weekly" as const, priority: p === "/" ? 1 : 0.6,
    alternates: { languages: { en: pageUrl("en", p), ar: pageUrl("ar", p), "x-default": pageUrl("en", p) } },
  })));
}
