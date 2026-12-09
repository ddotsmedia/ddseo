import type { PageRecord } from "@ddseo/crawler";
import { RULES } from "./rules.js";
import type { Finding, Rule, AuditContext } from "./types.js";

export const RULESET_VERSION = `r${RULES.length}.${RULES.reduce((a, r) => a + r.version, 0)}`;

/** Template key groups pages that share a layout: first path segment + depth. */
export function templateKey(url: string): string {
  const segs = new URL(url).pathname.split("/").filter(Boolean);
  if (segs.length === 0) return "/";
  return "/" + [segs[0], ...segs.slice(1).map(() => "*")].join("/");
}

/** Rules whose findings block AI-visibility actions on the affected page until fixed (foundations first). */
export const INDEXABILITY_BLOCKER_IDS = new Set(["http-error-status", "canonical-target-not-ok", "hreflang-target-not-ok", "redirect-loop", "noindex-in-sitemap"]);

/** Holds AI-visibility actions for a URL when a blocking indexability finding names it; returns the blockers to show. */
export function holdAiActions(findings: Finding[], url: string): { held: boolean; blockers: { ruleId: string; title: string }[] } {
  const blockers = findings
    .filter((f) => INDEXABILITY_BLOCKER_IDS.has(f.ruleId) && (f.severity === "critical" || f.severity === "high") && f.urls.some((u) => u.url === url))
    .map((f) => ({ ruleId: f.ruleId, title: f.title }));
  return { held: blockers.length > 0, blockers };
}

export function runAudit(pages: Iterable<PageRecord>, sitemapUrls: Iterable<string> = [], rules: Rule[] = RULES, robotsStatus: number | null = null, robotsBlocked: string[] = [], externalStatus: Map<string, number | null> = new Map(), probes: AuditContext["probes"] = {}): Finding[] {
  const ctx: AuditContext = { pages: new Map([...pages].map((p) => [p.url, p])), sitemapUrls: new Set(sitemapUrls), robotsStatus, robotsBlocked, externalStatus, probes };
  const findings: Finding[] = [];
  for (const rule of rules) {
    const groups = new Map<string, Finding>();
    for (const hit of rule.check(ctx)) {
      const key = templateKey(hit.url);
      let f = groups.get(key);
      if (!f) {
        f = { ruleId: rule.id, ruleVersion: rule.version, severity: rule.severity, confidence: rule.confidence, title: rule.title, recommendation: rule.recommendation, templateKey: key, urls: [] };
        groups.set(key, f);
      }
      f.urls.push(hit);
    }
    findings.push(...groups.values());
  }
  return findings;
}
