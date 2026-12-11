import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { evaluate, TARGET_MB } from "./image-gate.mjs";

const mb = (n) => n * 1_000_000;
test("targets are web 180, api 170, worker 540", () => assert.deepEqual(TARGET_MB, { web: 180, api: 170, worker: 540 }));
test("at or under target is ok", () => {
  const r = evaluate({ web: mb(180), api: mb(165), worker: mb(530) });
  assert.equal(r.pass, true); assert.deepEqual(r.rows.map((x) => x.verdict), ["ok", "ok", "ok"]);
});
test("above target up to x1.2 warns but passes", () => {
  const r = evaluate({ web: mb(181), api: mb(200), worker: mb(640) });
  assert.equal(r.pass, true); assert.deepEqual(r.rows.map((x) => x.verdict), ["warn", "warn", "warn"]);
});
test("above target x1.2 fails (boundary exclusive)", () => {
  assert.equal(evaluate({ web: mb(216), api: mb(100), worker: mb(100) }).pass, true);
  assert.equal(evaluate({ web: mb(216.1), api: mb(100), worker: mb(100) }).rows[0].verdict, "fail");
  assert.equal(evaluate({ web: mb(1), api: mb(204.1), worker: mb(1) }).pass, false);
  assert.equal(evaluate({ web: mb(1), api: mb(1), worker: mb(648.1) }).pass, false);
});
test("a missing or zero measurement fails closed", () => {
  assert.equal(evaluate({ web: mb(1), api: mb(1) }).pass, false);
  assert.equal(evaluate({ web: 0, api: mb(1), worker: mb(1) }).pass, false);
});
test("CLI dry run: exit 0 when fine, 1 when too big, with a workflow error annotation", () => {
  const ok = spawnSync("node", ["infra/scripts/image-gate.mjs", "--bytes", "api=165000000", "web=175000000", "worker=530000000"], { encoding: "utf8" });
  assert.equal(ok.status, 0); assert.match(ok.stdout, /worker 530 MB, target 540.*OK/);
  const bad = spawnSync("node", ["infra/scripts/image-gate.mjs", "--bytes", "api=232000000", "web=238000000", "worker=649000000"], { encoding: "utf8" });
  assert.equal(bad.status, 1); assert.match(bad.stdout, /::error title=Image too large::worker/);
  assert.equal(spawnSync("node", ["infra/scripts/image-gate.mjs", "--bytes", "db=1"], { encoding: "utf8" }).status, 2);
});
