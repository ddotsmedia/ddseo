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

export function runAudit(pages: Iterable<PageRecord>, sitemapUrls: Iterable<string> = [], rules: Rule[] = RULES): Finding[] {
  const ctx: AuditContext = { pages: new Map([...pages].map((p) => [p.url, p])), sitemapUrls: new Set(sitemapUrls) };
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
