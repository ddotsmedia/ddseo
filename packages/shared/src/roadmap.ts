/**
 * Foundations-first roadmap and the exportable technical checklist. Findings are ordered so that what blocks crawling and indexing comes before what only improves
 * how well pages are understood or quoted. There is no score: each phase lists the rules, how many pages they affect, and why that phase comes where it does.
 */
export const ROADMAP_VERSION = "roadmap-v1";
export type Phase = "foundations" | "technical" | "answers" | "content";
export interface RoadmapFinding { ruleId: string; title: string; severity: "critical" | "high" | "medium" | "low"; pages: number; state: string }

export const AI_READINESS_RULES = new Set(["ai-bot-meta-noindex", "robots-txt-error", "schema-json-invalid", "schema-organization-missing", "schema-article-missing", "main-text-missing", "extract-question-headings-missing", "summary-block-missing", "product-schema-incomplete", "answer-too-long", "comparison-table-as-image", "visible-date-missing", "visible-date-mismatch", "faq-howto-rich-result-outdated"]);
const FOUNDATION_EXTRA = new Set(["robots-txt-error", "http-not-redirected-to-https", "ssl-expiry-soon"]);

export function phaseOf(f: RoadmapFinding, blockerIds: Set<string>): Phase {
  if (blockerIds.has(f.ruleId) || FOUNDATION_EXTRA.has(f.ruleId)) return "foundations";
  if (AI_READINESS_RULES.has(f.ruleId)) return "answers";
  if (f.severity === "critical" || f.severity === "high") return "technical";
  return "content";
}
const WHY: Record<Phase, string> = {
  foundations: "If search engines and AI crawlers cannot fetch or index a page, nothing else you do to it can show up. Fix these first.",
  technical: "Serious technical problems that hurt many pages. Fix them once crawling and indexing work.",
  answers: "Make pages easy to read and quote: clear text in the HTML, valid structured data, short direct answers.",
  content: "Smaller improvements to titles, descriptions, links and structure. Do these last or alongside other work.",
};
const ORDER: Phase[] = ["foundations", "technical", "answers", "content"];
const SEV = { critical: 0, high: 1, medium: 2, low: 3 } as const;

export function buildRoadmap(findings: RoadmapFinding[], blockerIds: Set<string>) {
  const open = findings.filter((f) => f.state === "open" || f.state === "in_action");
  return ORDER.map((phase, i) => {
    const items = open.filter((f) => phaseOf(f, blockerIds) === phase).sort((a, b) => SEV[a.severity] - SEV[b.severity] || b.pages - a.pages || a.ruleId.localeCompare(b.ruleId));
    return { step: i + 1, phase, why: WHY[phase], rules: items.length, pages: items.reduce((a, f) => a + f.pages, 0), items };
  });
}

/** Checklist rows for critical, high and medium findings, sorted for a developer to work through. */
export function checklistRows(findings: RoadmapFinding[]) {
  return findings.filter((f) => f.severity !== "low" && (f.state === "open" || f.state === "in_action"))
    .sort((a, b) => SEV[a.severity] - SEV[b.severity] || b.pages - a.pages || a.ruleId.localeCompare(b.ruleId))
    .map((f) => ({ severity: f.severity, rule: f.ruleId, issue: f.title, pagesAffected: f.pages, status: f.state === "in_action" ? "in progress" : "open" }));
}
/** RFC 4180 CSV; cells that could be read as spreadsheet formulas are neutralised. */
export function toCsv(rows: Record<string, string | number>[]): string {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]!);
  const cell = (v: string | number) => { let s = String(v); if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c] ?? "")).join(","))].join("\r\n") + "\r\n";
}

/** Daily mention/citation counts into a rolling window. A day with no answers has rate null (unknown), never 0. */
export function rollingSeries(days: { day: string; answers: number; mentions: number; citations: number }[], windowDays = 28) {
  const by = new Map(days.map((d) => [d.day, d]));
  const out: { day: string; answers: number; mentionRate: number | null; citationRate: number | null }[] = [];
  if (!days.length) return out;
  const end = new Date(Math.max(...days.map((d) => new Date(d.day).getTime())));
  for (let i = windowDays - 1; i >= 0; i--) {
    const d = new Date(end.getTime() - i * 86_400_000), k = d.toISOString().slice(0, 10), x = by.get(k);
    out.push({ day: k, answers: x?.answers ?? 0, mentionRate: x && x.answers ? x.mentions / x.answers : null, citationRate: x && x.answers ? x.citations / x.answers : null });
  }
  return out;
}
