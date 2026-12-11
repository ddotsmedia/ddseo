import { inlinkCounts } from "./content.js";

/**
 * Search Console reports beyond performance (C7b). Pure functions over stored observations.
 * Labels: `connected` = Google Search Console API, `observed` = your own crawl or server logs, `owner_dated` = typed in by the owner.
 * Missing data is `no_data` with no value, never zero. Crawl stats come from uploaded server logs (Search Console has no Crawl Stats API).
 */
export const GSC_REPORTS_VERSION = "gsc-reports-v1";
export const GSC_REPORT_KEYS = ["discover", "sitemaps", "links", "rich_results", "crawl_stats", "manual_actions"] as const;
export type GscReportKey = (typeof GSC_REPORT_KEYS)[number];
export type ReportStatus = "ok" | "no_data" | "failed";
export type GscCell = string | number | null;
export interface ObsIn { subjectType: string; subjectId: string; status: string; observedAt: string; value: Record<string, unknown> | null }
export interface ReportSection {
  key: GscReportKey; infoClass: "connected" | "observed" | "owner_dated"; source: string; status: ReportStatus;
  checkedAt: string | null; columns: string[]; rows: Record<string, GscCell>[]; note: string;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === "string" && v !== "" ? v : null);
const latest = (xs: { observedAt: string }[]) => xs.reduce<string | null>((a, x) => (a === null || x.observedAt > a ? x.observedAt : a), null);
const statusOf = (rows: unknown[], failed: boolean): ReportStatus => (rows.length ? "ok" : failed ? "failed" : "no_data");

/** Discover performance by day (type=discover). A day with no row is not shown as zero. */
export function discoverSection(obs: ObsIn[]): ReportSection {
  const ok = obs.filter((o) => o.subjectType === "gsc_discover_day" && o.status === "ok" && o.value);
  const rows = ok.map((o) => ({ date: o.observedAt.slice(0, 10), clicks: num(o.value!.clicks), impressions: num(o.value!.impressions), ctr: num(o.value!.ctr), position: num(o.value!.position) }))
    .sort((a, b) => (a.date < b.date ? 1 : -1));
  return { key: "discover", infoClass: "connected", source: "gsc", status: statusOf(rows, obs.some((o) => o.subjectType === "gsc_discover_day" && o.status === "failed")),
    checkedAt: latest(ok), columns: ["date", "clicks", "impressions", "ctr", "position"], rows,
    note: "Google Discover performance from Search Console (API). Days Google did not report are left out, not shown as zero." };
}

/** Submitted sitemaps: submitted vs indexed counts as Google reports them. */
export function sitemapsSection(obs: ObsIn[]): ReportSection {
  const ok = obs.filter((o) => o.subjectType === "gsc_sitemap" && o.status === "ok" && o.value);
  const rows = ok.map((o) => ({ sitemap: o.subjectId, submitted: num(o.value!.submitted), indexed: num(o.value!.indexed), errors: num(o.value!.errors), warnings: num(o.value!.warnings), last_downloaded: str(o.value!.last_downloaded) }));
  return { key: "sitemaps", infoClass: "connected", source: "gsc", status: statusOf(rows, obs.some((o) => o.subjectType === "gsc_sitemap" && o.status === "failed")),
    checkedAt: latest(ok), columns: ["sitemap", "submitted", "indexed", "errors", "warnings", "last_downloaded"], rows,
    note: "Counts as Search Console reports them. Indexed can be lower than submitted for normal reasons; see Page indexing for why." };
}

/** Rich results per type from the priority-page URL inspections: pages checked, valid items, items with errors, items with warnings only. */
export function richResultsSection(obs: ObsIn[]): ReportSection {
  const insp = obs.filter((o) => o.subjectType === "gsc_url_inspection" && o.status === "ok" && o.value);
  const agg = new Map<string, { urls: Set<string>; valid: number; invalid: number; warn: number }>();
  for (const o of insp) {
    const detected = (o.value!.rich_results as { richResultType?: string; items?: { issues?: { severity?: string }[] }[] }[] | undefined) ?? [];
    for (const d of detected) {
      const type = d.richResultType ?? "unknown";
      const a = agg.get(type) ?? { urls: new Set<string>(), valid: 0, invalid: 0, warn: 0 };
      a.urls.add(o.subjectId);
      for (const it of d.items ?? []) {
        const sev = (it.issues ?? []).map((i) => (i.severity ?? "").toUpperCase());
        if (sev.includes("ERROR")) a.invalid++; else if (sev.includes("WARNING")) a.warn++; else a.valid++;
      }
      agg.set(type, a);
    }
  }
  const rows = [...agg.entries()].map(([type, a]) => ({ type, pages: a.urls.size, valid_items: a.valid, invalid_items: a.invalid, items_with_warnings: a.warn }));
  return { key: "rich_results", infoClass: "connected", source: "gsc", status: statusOf(insp, obs.some((o) => o.subjectType === "gsc_url_inspection" && o.status === "failed")),
    checkedAt: latest(insp), columns: ["type", "pages", "valid_items", "invalid_items", "items_with_warnings"], rows,
    note: `Checked on the priority pages only (${new Set(insp.map((o) => o.subjectId)).size} inspected). A type missing here was not detected on those pages.` };
}

/** Internal links: top pages by number of internal links pointing at them, from your own last crawl. External linking sites are not in the Search Console API. */
export function linksSection(pages: { url: string; outlinks: string[] }[], checkedAt: string | null): ReportSection {
  const counts = inlinkCounts(pages);
  const rows = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 50).map(([url, n]) => ({ url, internal_links: n }));
  return { key: "links", infoClass: "observed", source: "own crawl", status: rows.length ? "ok" : "no_data", checkedAt,
    columns: ["url", "internal_links"], rows,
    note: "Internal links counted in your last crawl. Search Console's Links report (external sites) has no API, so linking sites come from the Backlinks page." };
}

/** Googlebot hits per day from uploaded server logs (verified and unverified claims kept apart). Label: from your logs. */
export function crawlStatsSection(botDays: { observedAt: string; subjectId: string; value: Record<string, unknown> | null; status: string }[]): ReportSection {
  const ok = botDays.filter((o) => o.status === "ok" && o.value && o.subjectId.startsWith("Googlebot|"));
  const rows = ok.map((o) => {
    const byStatus = (o.value!.byStatus ?? {}) as Record<string, number>;
    const cls = (c: string) => Object.entries(byStatus).filter(([k]) => k.startsWith(c)).reduce((s, [, v]) => s + (num(v) ?? 0), 0);
    const [, verified] = o.subjectId.split("|");
    return { day: o.observedAt.slice(0, 10), verified: verified === "true" ? "yes" : verified === "false" ? "failed" : "not checked", hits: num(o.value!.hits), status_2xx: cls("2"), status_3xx: cls("3"), status_4xx: cls("4"), status_5xx: cls("5") };
  }).sort((a, b) => (a.day < b.day ? 1 : -1));
  return { key: "crawl_stats", infoClass: "observed", source: "your server logs", status: rows.length ? "ok" : "no_data", checkedAt: latest(ok),
    columns: ["day", "verified", "hits", "status_2xx", "status_3xx", "status_4xx", "status_5xx"], rows,
    note: "From your uploaded server logs, not from Search Console (it has no Crawl Stats API). Googlebot is verified by reverse DNS when the log upload allows it." };
}

/** Manual actions and security issues: the owner's dated checks (Search Console has no API for these). */
export function manualActionsSection(checks: { checkedOn: string; kind: string; status: string; note: string }[]): ReportSection {
  const rows = checks.filter((c) => c.kind === "manual_action" || c.kind === "security_issue")
    .map((c) => ({ checked_on: c.checkedOn, kind: c.kind, result: c.status, note: c.note }));
  return { key: "manual_actions", infoClass: "owner_dated", source: "owner", status: rows.length ? "ok" : "no_data", checkedAt: rows.map((r) => r.checked_on).sort().pop() ?? null,
    columns: ["checked_on", "kind", "result", "note"], rows,
    note: "Typed in by the owner with the date checked. DDSEO does not fetch these." };
}

/** CSV with a header row even when there are no rows. Cells that are null are empty, never 0. */
export function sectionCsv(s: ReportSection): string {
  const esc = (v: GscCell | undefined) => { if (v === null || v === undefined) return ""; const t = String(v); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  return [s.columns.join(","), ...s.rows.map((r) => s.columns.map((c) => esc(r[c])).join(","))].join("\n") + "\n";
}
