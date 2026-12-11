// Post-launch P2 (plan 2T): site change monitor + uptime. Pure helpers, no I/O.

/** What the daily check records about one key page. null = not measured (never treated as a value). */
export interface PageSnapshot {
  fetched: boolean;                 // false = no HTTP answer (timeout, DNS, TLS, blocked)
  status: number | null;
  title: string | null;
  metaDescription: string | null;
  metaRobots: string | null;
  canonical: string | null;
  noindex: boolean | null;
  schemaTypes: string[] | null;
}
export type MonitorSeverity = "critical" | "high" | "medium" | "low";
export type MonitorKind = "status_changed" | "title_changed" | "meta_changed" | "robots_changed" | "canonical_changed" | "noindex_added" | "noindex_removed" | "schema_removed" | "page_unreachable" | "ssl_expiring" | "domain_expiring" | "uptime_down" | "uptime_recovered";
export interface MonitorEvent { kind: MonitorKind; url: string; severity: MonitorSeverity; detail: Record<string, unknown> }

/** Only the project's own host (and its www twin) may be pinged: the monitor must never become a way to probe other hosts. */
export function isOwnHost(url: string, domain: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    if (u.username || u.password) return false;
    const h = u.hostname.toLowerCase().replace(/\.$/, ""), d = domain.toLowerCase().replace(/^www\./, "");
    return h === d || h === `www.${d}`;
  } catch { return false; }
}

const indexable = (s: PageSnapshot) => s.noindex === true ? false : s.noindex === false ? true : null;

/** Compares two snapshots of the same URL. The first snapshot is a baseline (no events); a fetch with no answer is "unreachable", never a change of every field. */
export function diffSnapshot(url: string, prev: PageSnapshot | undefined, cur: PageSnapshot): MonitorEvent[] {
  if (!prev) return [];
  const ev = (kind: MonitorKind, severity: MonitorSeverity, detail: Record<string, unknown>): MonitorEvent => ({ kind, url, severity, detail });
  if (!cur.fetched) return prev.fetched ? [ev("page_unreachable", "high", { before: prev.status })] : [];
  if (!prev.fetched) return [];                       // back after an outage: the uptime check reports recovery
  const out: MonitorEvent[] = [];
  if (prev.status !== null && cur.status !== null && prev.status !== cur.status) out.push(ev("status_changed", cur.status >= 500 || (prev.status < 300 && cur.status >= 400) ? "critical" : "high", { before: prev.status, after: cur.status }));
  if (indexable(prev) === true && indexable(cur) === false) out.push(ev("noindex_added", "critical", { before: prev.metaRobots, after: cur.metaRobots }));
  else if (indexable(prev) === false && indexable(cur) === true) out.push(ev("noindex_removed", "medium", { before: prev.metaRobots, after: cur.metaRobots }));
  else if (prev.metaRobots !== null && cur.metaRobots !== null && prev.metaRobots !== cur.metaRobots && indexable(prev) === indexable(cur)) out.push(ev("robots_changed", "medium", { before: prev.metaRobots, after: cur.metaRobots }));
  if (prev.canonical !== cur.canonical && (prev.status === cur.status)) out.push(ev("canonical_changed", "high", { before: prev.canonical, after: cur.canonical }));
  if (prev.title !== null && cur.title !== null && prev.title !== cur.title) out.push(ev("title_changed", "medium", { before: prev.title, after: cur.title }));
  if (prev.metaDescription !== null && cur.metaDescription !== null && prev.metaDescription !== cur.metaDescription) out.push(ev("meta_changed", "low", { before: prev.metaDescription, after: cur.metaDescription }));
  if (prev.schemaTypes && cur.schemaTypes) {
    const gone = prev.schemaTypes.filter((t) => !cur.schemaTypes!.includes(t));
    if (gone.length) out.push(ev("schema_removed", cur.schemaTypes.length === 0 ? "high" : "medium", { removed: gone }));
  }
  return out;
}

/** Certificate / domain expiry steps. One announcement per step crossed (30, 14, 7, 3, 1 days, then expired). */
export const EXPIRY_STEPS = [30, 14, 7, 3, 1] as const;
export function expiryStep(daysLeft: number | null): number | null {
  if (daysLeft === null || !Number.isFinite(daysLeft)) return null;
  if (daysLeft < 0) return 0;
  return EXPIRY_STEPS.find((s, i) => daysLeft <= s && (EXPIRY_STEPS[i + 1] === undefined || daysLeft > EXPIRY_STEPS[i + 1]!)) ?? null;
}
export function expiryEvent(kind: "ssl_expiring" | "domain_expiring", host: string, daysLeft: number | null, lastStep: number | null | undefined): MonitorEvent | null {
  const step = expiryStep(daysLeft);
  if (step === null) return null;
  if (lastStep !== null && lastStep !== undefined && step >= lastStep) return null;   // already announced this step (or a more urgent one)
  return { kind, url: host, severity: step <= 3 ? "critical" : step <= 7 ? "high" : "medium", detail: { daysLeft, step } };
}
export const daysUntil = (d: Date, now: Date) => Math.floor((d.getTime() - now.getTime()) / 86_400_000);

export interface UptimeRow { ok: boolean; ms: number | null; checked_at: Date | string }
/** Share of successful checks in the window; null when there were none (unknown, never 100 or 0). */
export function uptimeSummary(rows: UptimeRow[], now: Date, days: number) {
  const since = now.getTime() - days * 86_400_000;
  const w = rows.filter((r) => new Date(r.checked_at).getTime() >= since);
  if (!w.length) return { checks: 0, upPct: null as number | null, avgMs: null as number | null, lastDownAt: null as string | null };
  const up = w.filter((r) => r.ok), ms = up.map((r) => r.ms).filter((m): m is number => typeof m === "number");
  const down = w.filter((r) => !r.ok).map((r) => new Date(r.checked_at).getTime());
  return { checks: w.length, upPct: Math.round((up.length / w.length) * 1000) / 10, avgMs: ms.length ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) : null, lastDownAt: down.length ? new Date(Math.max(...down)).toISOString() : null };
}
/** Down after two failed checks in a row (a single blip is not an outage); recovered on the first success after that. Rows newest first. */
export function uptimeTransition(newestFirst: { ok: boolean }[]): "down" | "recovered" | null {
  const [a, b, c] = newestFirst;
  if (a && b && !a.ok && !b.ok && (c === undefined || c.ok)) return "down";
  if (a?.ok && b && !b.ok && c && !c.ok) return "recovered";
  return null;
}
export const MONITOR_PAGE_CAP = { free: 3, growth: 8 } as const;
export const UPTIME_MIN_INTERVAL_MS = 270_000;     // checks 5 minutes apart (with a little slack for the sweep tick)
export const DAILY_MIN_INTERVAL_MS = 20 * 3_600_000;

export function monitorEventText(e: MonitorEvent, lang: "en" | "ar"): string {
  const d = e.detail as Record<string, unknown>;
  const T: Record<MonitorKind, [string, string]> = {
    status_changed: [`${e.url} now answers ${d.after} (was ${d.before})`, `${e.url} يرد الآن بالرمز ${d.after} (كان ${d.before})`],
    title_changed: [`The title of ${e.url} changed`, `تغيّر عنوان ${e.url}`],
    meta_changed: [`The meta description of ${e.url} changed`, `تغيّر الوصف التعريفي لـ ${e.url}`],
    robots_changed: [`The robots meta of ${e.url} changed to "${d.after}"`, `تغيّرت وسوم الروبوتات في ${e.url} إلى "${d.after}"`],
    canonical_changed: [`The canonical of ${e.url} changed`, `تغيّر الرابط الأساسي (canonical) لـ ${e.url}`],
    noindex_added: [`${e.url} now has noindex: Google will drop it`, `أُضيف noindex إلى ${e.url}: ستُزيله جوجل من النتائج`],
    noindex_removed: [`noindex was removed from ${e.url}`, `أُزيل noindex من ${e.url}`],
    schema_removed: [`Structured data removed from ${e.url}: ${(d.removed as string[] | undefined)?.join(", ")}`, `أُزيلت البيانات المنظمة من ${e.url}: ${(d.removed as string[] | undefined)?.join(", ")}`],
    page_unreachable: [`${e.url} did not answer`, `${e.url} لم يستجب`],
    ssl_expiring: [`The certificate for ${e.url} expires in ${d.daysLeft} days`, `تنتهي شهادة ${e.url} خلال ${d.daysLeft} يومًا`],
    domain_expiring: [`The domain ${e.url} expires in ${d.daysLeft} days`, `ينتهي النطاق ${e.url} خلال ${d.daysLeft} يومًا`],
    uptime_down: [`${e.url} is down (two checks in a row failed)`, `${e.url} متوقف (فشل فحصان متتاليان)`],
    uptime_recovered: [`${e.url} is back up`, `عاد ${e.url} للعمل`],
  };
  return T[e.kind][lang === "ar" ? 1 : 0];
}
