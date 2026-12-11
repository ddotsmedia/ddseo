export type KpiMetric = "gsc_clicks_28d" | "gsc_impressions_28d" | "open_critical_high_findings" | "keywords_top10" | "ai_mention_rate";
export type Direction = "increase" | "decrease";
export const KPI_METRICS: Record<KpiMetric, { en: string; ar: string; direction: Direction; unit: "count" | "rate" }> = {
  gsc_clicks_28d: { en: "Search clicks (28 days)", ar: "نقرات البحث (28 يومًا)", direction: "increase", unit: "count" },
  gsc_impressions_28d: { en: "Search impressions (28 days)", ar: "ظهور البحث (28 يومًا)", direction: "increase", unit: "count" },
  open_critical_high_findings: { en: "Open critical and high findings", ar: "الملاحظات الحرجة والعالية المفتوحة", direction: "decrease", unit: "count" },
  keywords_top10: { en: "Tracked keywords in the top 10", ar: "كلمات مفتاحية ضمن أفضل 10", direction: "increase", unit: "count" },
  ai_mention_rate: { en: "AI answers that mention the brand (28 days)", ar: "إجابات الذكاء التي تذكر العلامة (28 يومًا)", direction: "increase", unit: "rate" },
};

export type KpiState = "no_baseline" | "no_data" | "met" | "in_progress" | "behind";
/** Progress toward a target. Missing baseline or current value is its own state, never 0%. "behind" only once the due date has passed. */
export function kpiProgress(i: { baseline: number | null; current: number | null; target: number; direction: Direction; dueDate?: string | null; now?: Date }): { state: KpiState; pct: number | null } {
  const better = (a: number, b: number) => (i.direction === "increase" ? a >= b : a <= b);
  if (i.current === null) return { state: "no_data", pct: null };
  if (better(i.current, i.target)) return { state: "met", pct: 1 };
  if (i.baseline === null) return { state: "no_baseline", pct: null };
  const span = i.target - i.baseline;
  const pct = span === 0 ? 0 : Math.max(0, Math.min(1, (i.current - i.baseline) / span));
  const overdue = !!i.dueDate && (i.now ?? new Date()) > new Date(`${i.dueDate}T23:59:59Z`);
  return { state: overdue ? "behind" : "in_progress", pct };
}

export interface DayPoint { date: string; value: number }
export type OutcomeStatus = "observing" | "evaluated" | "no_data";
export const OUTCOME_WINDOW_DAYS = 28;
export const OUTCOME_MIN_DAYS = 14;
export const OUTCOME_LABEL = "Association over time, not proven cause.";

/** Compare the daily average before and after a change. Needs OUTCOME_MIN_DAYS of data in both windows; while the after-window is still open the status is "observing". */
export function outcomeWindow(changedAt: Date, series: DayPoint[], now = new Date(), windowDays = OUTCOME_WINDOW_DAYS) {
  const day = 86_400_000, t0 = Math.floor(changedAt.getTime() / day) * day;
  const inRange = (from: number, to: number) => series.filter((p) => { const t = Date.parse(p.date); return t >= from && t < to; });
  const before = inRange(t0 - windowDays * day, t0), after = inRange(t0, t0 + windowDays * day);
  const avg = (xs: DayPoint[]) => (xs.length ? xs.reduce((a, p) => a + p.value, 0) / xs.length : null);
  const elapsed = Math.floor((now.getTime() - t0) / day), windowOpen = elapsed < windowDays;
  const enough = before.length >= OUTCOME_MIN_DAYS && after.length >= OUTCOME_MIN_DAYS;
  const status: OutcomeStatus = windowOpen ? "observing" : enough ? "evaluated" : "no_data";
  const b = avg(before), a = avg(after);
  return {
    status, label: OUTCOME_LABEL, windowDays, daysObservedAfter: Math.min(elapsed, windowDays),
    before: { days: before.length, avgPerDay: b }, after: { days: after.length, avgPerDay: a },
    changePct: status !== "no_data" && enough && b !== null && a !== null && b > 0 ? (a - b) / b : null,
  };
}

export const TTI_METHODOLOGY = "time-to-impact-v1: baseline = mean of up to 14 days before the fix was verified (needs 7+ days); first later day whose value differs from the baseline by at least the threshold (clicks: 20% and 3 clicks; rank: 2 positions). Needs 7+ days after verification. Association over time, not proven cause.";
export interface TimeToImpact { status: "observed" | "no_change_yet" | "not_enough_data"; days: number | null; direction: "up" | "down" | null; baseline: number | null; firstValue: number | null; firstDate: string | null }
/** Observed days from "fix verified" to the first day the metric moved past its threshold. Missing data is never 0: without enough days before/after the answer is not_enough_data. */
export function timeToImpact(verifiedAt: Date, series: DayPoint[], opts: { relative: number; absolute: number }): TimeToImpact {
  const day = 86_400_000, t0 = Math.floor(verifiedAt.getTime() / day) * day;
  const ts = (p: DayPoint) => Date.parse(p.date);
  const before = series.filter((p) => ts(p) >= t0 - 14 * day && ts(p) < t0), after = series.filter((p) => ts(p) >= t0).sort((a, b) => ts(a) - ts(b));
  const none: TimeToImpact = { status: "not_enough_data", days: null, direction: null, baseline: null, firstValue: null, firstDate: null };
  if (before.length < 7 || after.length < 7) return none;
  const base = before.reduce((s, p) => s + p.value, 0) / before.length, need = Math.max(Math.abs(base) * opts.relative, opts.absolute);
  const hit = after.find((p) => Math.abs(p.value - base) >= need);
  if (!hit) return { ...none, status: "no_change_yet", baseline: base };
  return { status: "observed", days: Math.floor((ts(hit) - t0) / day), direction: hit.value > base ? "up" : "down", baseline: base, firstValue: hit.value, firstDate: hit.date };
}
