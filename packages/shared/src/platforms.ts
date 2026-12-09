/** Versioned platform registry: host → type. Used to classify where a brand is mentioned/cited. Bump PLATFORMS_VERSION on any change. */
export const PLATFORMS_VERSION = 1;
export type PlatformType = "docs" | "dev_community" | "publishing" | "reviews_launch" | "documents" | "site_builder" | "ugc";

/** Entries starting with "*." match any subdomain (and not the bare apex unless also listed). */
export const PLATFORMS: readonly { host: string; type: PlatformType }[] = [
  { host: "docs.google.com", type: "documents" }, { host: "notion.site", type: "documents" }, { host: "*.notion.site", type: "documents" }, { host: "*.gitbook.io", type: "docs" },
  { host: "readthedocs.io", type: "docs" }, { host: "*.readthedocs.io", type: "docs" }, { host: "*.github.io", type: "docs" }, { host: "github.com", type: "dev_community" },
  { host: "gitlab.com", type: "dev_community" }, { host: "stackoverflow.com", type: "dev_community" }, { host: "dev.to", type: "dev_community" }, { host: "*.hashnode.dev", type: "publishing" },
  { host: "hashnode.com", type: "publishing" }, { host: "medium.com", type: "publishing" }, { host: "*.medium.com", type: "publishing" }, { host: "substack.com", type: "publishing" },
  { host: "*.substack.com", type: "publishing" }, { host: "telegra.ph", type: "publishing" }, { host: "linkedin.com", type: "publishing" }, { host: "producthunt.com", type: "reviews_launch" },
  { host: "g2.com", type: "reviews_launch" }, { host: "capterra.com", type: "reviews_launch" }, { host: "trustpilot.com", type: "reviews_launch" }, { host: "*.netlify.app", type: "site_builder" },
  { host: "*.vercel.app", type: "site_builder" }, { host: "*.wixsite.com", type: "site_builder" }, { host: "*.webflow.io", type: "site_builder" }, { host: "reddit.com", type: "ugc" },
  { host: "quora.com", type: "ugc" }, { host: "youtube.com", type: "ugc" }, { host: "x.com", type: "ugc" },
];

const norm = (h: string) => h.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");

/** Most specific match wins (exact host before wildcard). null = not a known platform. */
export function classifyPlatform(hostOrUrl: string): { type: PlatformType; matched: string; version: number } | null {
  let host = hostOrUrl;
  try { if (/^https?:\/\//i.test(hostOrUrl)) host = new URL(hostOrUrl).hostname; } catch { return null; }
  host = norm(host);
  const exact = PLATFORMS.find((p) => !p.host.startsWith("*.") && norm(p.host) === host);
  if (exact) return { type: exact.type, matched: exact.host, version: PLATFORMS_VERSION };
  const wild = PLATFORMS.find((p) => p.host.startsWith("*.") && host.endsWith(p.host.slice(1)) && host !== p.host.slice(2));
  return wild ? { type: wild.type, matched: wild.host, version: PLATFORMS_VERSION } : null;
}
