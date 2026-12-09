import type { PageRecord } from "@ddseo/crawler";

export type Severity = "critical" | "high" | "medium" | "low";

export interface AuditContext {
  pages: Map<string, PageRecord>;   // keyed by requested url
  sitemapUrls: Set<string>;
  /** /robots.txt HTTP status from the crawl; null = not fetched (missing data). */
  robotsStatus?: number | null;
  /** URLs the crawl skipped because robots.txt disallowed them. */
  robotsBlocked?: string[];
  /** External outlink HTTP status; null or absent = unknown (never reported as broken). */
  externalStatus?: Map<string, number | null>;
  /** Site-level probes; null or absent = unknown. */
  probes?: { httpRedirectsToHttps?: boolean | null; tlsDaysLeft?: number | null };
}

export interface RuleHit { url: string; detail?: Record<string, unknown> }

export interface Rule {
  id: string;
  version: number;
  severity: Severity;
  /** How sure detection is (not business impact — that is separate, blueprint §3). */
  confidence: number;
  title: string;
  recommendation: string;
  check(ctx: AuditContext): RuleHit[];
}

export interface Finding {
  ruleId: string;
  ruleVersion: number;
  severity: Severity;
  confidence: number;
  title: string;
  recommendation: string;
  templateKey: string;
  urls: RuleHit[];
}
