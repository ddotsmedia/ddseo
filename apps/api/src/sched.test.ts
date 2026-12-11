import { describe, expect, it } from "vitest";
import { collectGate, dubaiDay, inWindow, isWeeklyDay, schedFlag, sweepScheduledCollection, sweepPsi } from "./sched.js";

const keys = { DFS_LOGIN: "x", DFS_PASSWORD: "y" };
const at = (dubaiHourNum: number) => new Date(Date.UTC(2026, 11, 11, (dubaiHourNum - 4 + 24) % 24, 30));

describe("per-job scheduler flags", () => {
  it("follows the global switch when unset", () => {
    expect(schedFlag("STALE", {})).toBe(true);
    expect(schedFlag("STALE", { DDSEO_SCHEDULERS: "off" })).toBe(false);
  });
  it("per-job flag overrides the global one, only for its own job", () => {
    const env = { DDSEO_SCHEDULERS: "off", DDSEO_SCHED_REMINDERS: "on" };
    expect(schedFlag("REMINDERS", env)).toBe(true);
    expect(schedFlag("RETENTION", env)).toBe(false);
    expect(schedFlag("REMINDERS", { DDSEO_SCHED_REMINDERS: "off" })).toBe(false);
  });
});

describe("collection window and load guard", () => {
  it("window is 01:00-06:00 Asia/Dubai (start inclusive, end exclusive)", () => {
    expect(inWindow(at(0))).toBe(false); expect(inWindow(at(1))).toBe(true); expect(inWindow(at(5))).toBe(true); expect(inWindow(at(6))).toBe(false); expect(inWindow(at(14))).toBe(false);
  });
  it("needs keys, window and low load", () => {
    expect(collectGate({ env: {}, now: at(2), load5: 0.1 }).reason).toBe("no_keys");
    expect(collectGate({ env: keys, now: at(12), load5: 0.1 }).reason).toBe("outside_window");
    expect(collectGate({ env: keys, now: at(2), load5: 3.01 }).reason).toBe("load");
    expect(collectGate({ env: keys, now: at(2), load5: 3.0 }).ok).toBe(true);
    expect(collectGate({ env: { ...keys, SCHED_MAX_LOAD5: "1.5" }, now: at(2), load5: 2 }).reason).toBe("load");
    expect(collectGate({ env: { ...keys, DDSEO_SCHED_COLLECT: "off" }, now: at(2), load5: 0 }).reason).toBe("disabled");
  });
  it("dubaiDay rolls over at 20:00 UTC", () => { expect(dubaiDay(new Date("2026-12-11T20:30:00Z"))).toBe("2026-12-12"); });
  it("sweep does nothing (no DB access) when the gate is closed", async () => {
    const pool = { query: () => { throw new Error("must not be called"); } } as never;
    const q = { rank: { enqueue: async () => { throw new Error("no"); } }, ai: { enqueue: async () => { throw new Error("no"); } } };
    expect((await sweepScheduledCollection(pool, q, { env: {}, now: at(2), load5: 0 })).gate.reason).toBe("no_keys");
    expect((await sweepScheduledCollection(pool, q, { env: keys, now: at(15), load5: 0 })).gate.reason).toBe("outside_window");
    expect((await sweepScheduledCollection(pool, q, { env: keys, now: at(2), load5: 9 })).gate.reason).toBe("load");
  });
});

describe("weekly rank schedule day", () => {
  it("is Monday in Asia/Dubai (a Sunday-evening UTC time is already Monday there)", () => {
    expect(isWeeklyDay(new Date(Date.UTC(2026, 11, 14, 2, 0)))).toBe(true);    // Mon 14 Dec 06:00 Dubai
    expect(isWeeklyDay(new Date(Date.UTC(2026, 11, 13, 21, 0)))).toBe(true);   // Sun 21:00 UTC = Mon 01:00 Dubai
    expect(isWeeklyDay(new Date(Date.UTC(2026, 11, 15, 2, 0)))).toBe(false);
  });
  it("PSI sweep is inert without PAGESPEED_API_KEY, off Mondays, outside the window and under load (no DB access)", async () => {
    const pool = { query: () => { throw new Error("must not be called"); } } as never;
    const tasks = { enqueue: async () => { throw new Error("no"); } };
    const mon = (h: number) => new Date(Date.UTC(2026, 11, 14, h - 4, 30));   // Monday 14 Dec
    expect((await sweepPsi(pool, tasks, { env: {}, now: mon(5), load5: 0 })).reason).toBe("no_key");
    expect((await sweepPsi(pool, tasks, { env: { PAGESPEED_API_KEY: "k" }, now: at(2), load5: 0 })).reason).toBe("not_monday");
    expect((await sweepPsi(pool, tasks, { env: { PAGESPEED_API_KEY: "k" }, now: mon(15), load5: 0 })).reason).toBe("outside_window");
    expect((await sweepPsi(pool, tasks, { env: { PAGESPEED_API_KEY: "k" }, now: mon(5), load5: 9 })).reason).toBe("load");
  });
});
