import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { SITE } from "@/lib/seo";

export default async function robots(): Promise<MetadataRoute.Robots> {
  const host = (await headers()).get("x-forwarded-host") ?? (await headers()).get("host") ?? "";
  // The admin host is never indexed.
  if (process.env.ADMIN_HOST && host === process.env.ADMIN_HOST) return { rules: { userAgent: "*", disallow: "/" } };
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/admin", "/ar/admin", "/dashboard", "/ar/dashboard"] }, sitemap: `${SITE}/sitemap.xml`, host: SITE };
}
