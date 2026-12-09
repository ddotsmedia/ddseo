import { describe, it, expect } from "vitest";
import { kpiProgress, outcomeWindow } from "./kpi.js";

describe("kpiProgress", () => {
  it("missing values are their own states, never 0%", () => {
    expect(kpiProgress({ baseline: 10, current: null, target: 20, direction: "increase" })).toEqual({ state: "no_data", pct: null });
    expect(kpiProgress({ baseline: null, current: 5, target: 20, direction: "increase" })).toEqual({ state: "no_baseline", pct: null });
  });
  it("increase and decrease targets, met, partial, and overdue", () => {
    expect(kpiProgress({ baseline: 100, current: 150, target: 200, direction: "increase" })).toEqual({ state: "in_progress", pct: 0.5 });
    expect(kpiProgress({ baseline: 100, current: 210, target: 200, direction: "increase" }).state).toBe("met");
    expect(kpiProgress({ baseline: 40, current: 30, target: 10, direction: "decrease" })).toEqual({ state: "in_progress", pct: 1 / 3 });
    expect(kpiProgress({ baseline: 40, current: 0, target: 0, direction: "decrease" }).state).toBe("met");   // a real zero meets a decrease target
    expect(kpiProgress({ baseline: 100, current: 120, target: 200, direction: "increase", dueDate: "2026-01-01", now: new Date("2026-02-01") }).state).toBe("behind");
    expect(kpiProgress({ baseline: 100, current: 90, target: 200, direction: "increase" }).pct).toBe(0);      // moving the wrong way is 0%, not negative
  });
});

describe("outcomeWindow", () => {
  const day = 86_400_000, changed = new Date("2026-06-15T00:00:00Z");
  const series = (from: number, to: number, v: number) => Array.from({ length: to - from }, (_, i) => ({ date: new Date(changed.getTime() + (from + i) * day).toISOString().slice(0, 10), value: v }));
  it("evaluated after the window with enough data on both sides; reports the change as association", () => {
    const o = outcomeWindow(changed, [...series(-28, 0, 100), ...series(0, 28, 130)], new Date(changed.getTime() + 40 * day));
    expect(o.status).toBe("evaluated"); expect(o.changePct).toBeCloseTo(0.3); expect(o.label).toMatch(/not proven cause/);
  });
  it("observing while the after-window is open: no change figure yet", () => {
    const o = outcomeWindow(changed, [...series(-28, 0, 100), ...series(0, 10, 200)], new Date(changed.getTime() + 10 * day));
    expect(o.status).toBe("observing"); expect(o.changePct).toBeNull(); expect(o.daysObservedAfter).toBe(10);
  });
  it("no_data (not 0%) when a side has too few days", () => {
    const o = outcomeWindow(changed, [...series(0, 28, 130)], new Date(changed.getTime() + 40 * day));
    expect(o.status).toBe("no_data"); expect(o.changePct).toBeNull();
  });
});
