import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
const d = (l1, l5, el, env = {}) => spawnSync("bash", ["-c", `source infra/scripts/load-gate.sh; load_decision ${l1} ${l5} ${el}`], { encoding: "utf8", env: { ...process.env, ...env } }).stdout.trim();
test("proceeds when load5 <= 5.0 and load1 <= 6.0 (boundaries inclusive)", () => { assert.equal(d(6.0, 5.0, 0), "proceed"); assert.equal(d(1, 1, 0), "proceed"); });
test("waits when load5 or load1 is over its limit and the budget is not spent", () => { assert.equal(d(4, 5.01, 0), "wait"); assert.equal(d(6.01, 2, 900), "wait"); assert.equal(d(9, 9, 1799), "wait"); });
test("aborts when still over after 1800 s", () => { assert.equal(d(9, 9, 1800), "abort"); });
test("thresholds and budget are configurable by env", () => { assert.equal(d(7, 6, 0, { MAX_LOAD1: "8", MAX_LOAD5: "7" }), "proceed"); assert.equal(d(9, 9, 60, { LOAD_WAIT_MAX_S: "60" }), "abort"); });
test("rollback mode skips the guard", () => assert.equal(d(50, 50, 9999, { SKIP_LOAD_GUARD: "1" }), "proceed"));
