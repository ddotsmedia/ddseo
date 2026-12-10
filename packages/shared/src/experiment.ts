/**
 * Test/control analysis for page-group split tests and AEO/GEO experiments. Difference in growth between a test group and a control group,
 * with a bootstrap range. It is evidence of an association, never proof of cause: other things change during any test.
 */
export const EXPERIMENT_VERSION = "experiment-v1";
export interface Unit { before: number; after: number }

/** Deterministic PRNG (mulberry32) so the same data always gives the same range. */
export function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const growth = (us: Unit[]) => { const b = us.reduce((a, u) => a + u.before, 0), f = us.reduce((a, u) => a + u.after, 0); return b > 0 ? f / b - 1 : null; };

export function analyseExperiment(test: Unit[], control: Unit[], o: { minUnits?: number; iterations?: number; seed?: number; elapsedDays: number; minDays: number }) {
  const min = o.minUnits ?? 10;
  const note = "This compares a test group with a control group. It is evidence of an association, not proof that the change caused the difference.";
  if (o.elapsedDays < o.minDays) return { verdict: "too_early" as const, reason: `Wait until ${o.minDays} days have passed (${Math.max(0, o.minDays - o.elapsedDays)} to go).`, units: { test: test.length, control: control.length }, note };
  if (test.length < min || control.length < min) return { verdict: "not_enough_data" as const, reason: `Each group needs at least ${min} items with data before and after (test ${test.length}, control ${control.length}).`, units: { test: test.length, control: control.length }, note };
  const gt = growth(test), gc = growth(control);
  if (gt === null || gc === null) return { verdict: "not_enough_data" as const, reason: "A group had nothing recorded before the test started, so growth cannot be measured.", units: { test: test.length, control: control.length }, note };
  const rand = rng(o.seed ?? 7), draws: number[] = [];
  const sample = (us: Unit[]) => Array.from({ length: us.length }, () => us[Math.floor(rand() * us.length)]!);
  for (let i = 0; i < (o.iterations ?? 1000); i++) { const a = growth(sample(test)), b = growth(sample(control)); if (a !== null && b !== null) draws.push(a - b); }
  draws.sort((x, y) => x - y);
  const lo = draws[Math.floor(draws.length * 0.05)] ?? null, hi = draws[Math.floor(draws.length * 0.95)] ?? null;
  const beforeT = test.reduce((a, u) => a + u.before, 0), afterT = test.reduce((a, u) => a + u.after, 0);
  const effect = gt - gc;
  const verdict = lo !== null && lo > 0 ? ("positive" as const) : hi !== null && hi < 0 ? ("negative" as const) : ("inconclusive" as const);
  return { verdict, effect, range90: [lo, hi] as [number | null, number | null], testGrowth: gt, controlGrowth: gc, forecast: { expectedWithoutChange: beforeT * (1 + gc), actual: afterT }, units: { test: test.length, control: control.length }, note };
}

/** Reproducible split of a page group: sort by a stable hash, alternate test/control. */
export function splitGroup(items: string[], hash: (s: string) => string) {
  const sorted = [...new Set(items)].sort((a, b) => hash(a).localeCompare(hash(b)) || a.localeCompare(b));
  return { test: sorted.filter((_, i) => i % 2 === 0), control: sorted.filter((_, i) => i % 2 === 1) };
}
