import { describe, it, expect } from "vitest";
import { analyseExperiment, splitGroup, type Unit } from "./experiment.js";

const mk = (n: number, before: number, after: number, jitter = 0): Unit[] => Array.from({ length: n }, (_, i) => ({ before: before + (i % 3) * jitter, after: after + (i % 3) * jitter }));
const base = { elapsedDays: 28, minDays: 14 };
describe("experiment analysis", () => {
  it("too early and too little data are reported as such, never as a result", () => {
    expect(analyseExperiment(mk(20, 10, 12), mk(20, 10, 10), { elapsedDays: 5, minDays: 14 }).verdict).toBe("too_early");
    const small = analyseExperiment(mk(4, 10, 12), mk(20, 10, 10), base);
    expect(small.verdict).toBe("not_enough_data"); expect(small.reason).toMatch(/at least 10/);
    expect(analyseExperiment(mk(12, 0, 5), mk(12, 10, 10), base).verdict).toBe("not_enough_data");
  });
  it("a clear lift over a flat control is positive with a range above zero, with a forecast; same data gives the same range", () => {
    const r = analyseExperiment(mk(30, 10, 15, 1), mk(30, 10, 10, 1), base);
    expect(r.verdict).toBe("positive"); if (r.verdict !== "positive") return;
    expect(r.effect).toBeGreaterThan(0.3); expect(r.range90[0]).toBeGreaterThan(0); expect(r.note).toMatch(/not proof/);
    expect(r.forecast.actual).toBeGreaterThan(r.forecast.expectedWithoutChange);
    expect(analyseExperiment(mk(30, 10, 15, 1), mk(30, 10, 10, 1), base)).toEqual(r);
  });
  it("when both groups rise together the effect is about zero and inconclusive; a drop versus control is negative", () => {
    const same = analyseExperiment(mk(30, 10, 14, 2), mk(30, 10, 14, 2), base);
    expect(same.verdict).toBe("inconclusive");
    expect(analyseExperiment(mk(30, 10, 7, 1), mk(30, 10, 11, 1), base).verdict).toBe("negative");
  });
  it("split is reproducible and balanced", () => {
    const h = (s: string) => s.split("").reverse().join("");
    const a = splitGroup(["/a", "/b", "/c", "/d", "/e", "/a"], h), b = splitGroup(["/e", "/d", "/c", "/b", "/a"], h);
    expect(a).toEqual(b); expect(a.test.length + a.control.length).toBe(5); expect(a.test.filter((x) => a.control.includes(x))).toEqual([]);
  });
});
