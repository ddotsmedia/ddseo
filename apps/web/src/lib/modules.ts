export type Module = { slug: string; key: string; sprint: string; href?: string };
// The 10 product modules (REQUIREMENTS 2026-12-01). href = built; otherwise a placeholder page.
export const MODULES: Module[] = [
  { slug: "seo", key: "seo", sprint: "S4", href: "/keywords" },
  { slug: "aeo", key: "aeo", sprint: "S4", href: "/keywords#aeo" },
  { slug: "geo", key: "geo", sprint: "S5", href: "/geo" },
  { slug: "ai-readiness", key: "aiReadiness", sprint: "S3", href: "/" },
  { slug: "sxo", key: "sxo", sprint: "S3" },
  { slug: "local-seo", key: "localSeo", sprint: "S9", href: "/local" },
  { slug: "content", key: "content", sprint: "S7", href: "/content" },
  { slug: "technical-audit", key: "technicalAudit", sprint: "S2", href: "/site-health" },
  { slug: "competitor", key: "competitor", sprint: "S7" },
  { slug: "analytics", key: "analytics", sprint: "S6", href: "/analytics" },
];
