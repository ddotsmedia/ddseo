/** Blueprint §4 metric definitions. Versioned: never silently restate history with a new version. */
export const METRIC_VERSIONS = {
  observed_mention_rate: 1,
  observed_citation_rate: 1,
  collection_coverage: 1,
  citation_source_share: 1,
} as const;
export type MetricKey = keyof typeof METRIC_VERSIONS;

export interface RateResult {
  metric: MetricKey;
  calcVersion: number;
  numerator: number;
  denominator: number;
  /** null when denominator is 0 — "insufficient coverage", never 0% */
  rate: number | null;
}

export interface AiAnswerSample {
  status: "ok" | "refused" | "unavailable" | "failed" | "extraction_failed";
  eligible: boolean;
  mentionsBrand: boolean;
  citedDomains: string[];
}

function rate(metric: MetricKey, n: number, d: number): RateResult {
  return { metric, calcVersion: METRIC_VERSIONS[metric], numerator: n, denominator: d, rate: d === 0 ? null : n / d };
}

const successful = (s: AiAnswerSample[]) => s.filter((x) => x.eligible && x.status === "ok");

export function mentionRate(samples: AiAnswerSample[]): RateResult {
  const ok = successful(samples);
  return rate("observed_mention_rate", ok.filter((x) => x.mentionsBrand).length, ok.length);
}

export function citationRate(samples: AiAnswerSample[], domain: string): RateResult {
  const ok = successful(samples);
  const d = domain.toLowerCase();
  return rate("observed_citation_rate", ok.filter((x) => x.citedDomains.some((c) => c.toLowerCase() === d)).length, ok.length);
}

export function collectionCoverage(samples: AiAnswerSample[], planned: number): RateResult & { failures: Record<string, number> } {
  const failures: Record<string, number> = {};
  for (const s of samples) if (s.status !== "ok") failures[s.status] = (failures[s.status] ?? 0) + 1;
  return { ...rate("collection_coverage", successful(samples).length, planned), failures };
}

/** Multiple-citation rule v1: each cited occurrence counts once per answer per domain. */
export function citationSourceShare(samples: AiAnswerSample[], domain: string): RateResult {
  const all = successful(samples).flatMap((x) => [...new Set(x.citedDomains.map((c) => c.toLowerCase()))]);
  return rate("citation_source_share", all.filter((c) => c === domain.toLowerCase()).length, all.length);
}

/** Blueprint §4 recommendation engine: a planning score shown as components, not a forecast. */
export interface PriorityComponents {
  businessRelevance: number; // 0..1
  affectedScope: number;     // 0..1
  evidenceConfidence: number;// 0..1
  urgency: number;           // 0..1
  effort: number;            // 0..1 (higher = more effort)
}
export const PRIORITY_VERSION = 1;
export function priorityScore(c: PriorityComponents): number {
  const v = 0.3 * c.businessRelevance + 0.25 * c.affectedScope + 0.2 * c.evidenceConfidence + 0.15 * c.urgency + 0.1 * (1 - c.effort);
  return Math.round(v * 100);
}
