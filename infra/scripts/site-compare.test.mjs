import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const dir = mkdtempSync(join(tmpdir(), "sitecmp-"));
const NL = String.fromCharCode(10);
const posix = (p) => p.split(String.fromCharCode(92)).join("/");
const file = (n, lines) => { const p = posix(join(dir, n)); writeFileSync(p, lines.join(NL) + (lines.length ? NL : "")); return p; };
const run = (fn, a, b) => spawnSync("bash", ["-c", `source infra/scripts/site-compare.sh; ${fn} "${a}" "${b}"`], { encoding: "utf8" }).stdout.trim();
const pre = ["a.test 200", "b.test 200", "c.test 404", "d.test 200"];

test("unchanged lists have no changes", () => assert.equal(run("site_changes", file("p1", pre), file("q1", pre)), ""));
test("a site that was there and is now missing is CHANGED", () => assert.equal(run("site_changes", file("p2", pre), file("q2", ["a.test 200", "b.test 200", "c.test 404"])), "d.test 200 missing"));
test("a site that now fails is CHANGED; one that was already 404 and still is, is not", () => assert.equal(run("site_changes", file("p3", pre), file("q3", ["a.test 502", "b.test 200", "c.test 404", "d.test 200"])), "a.test 200 502"));
test("a site whose status differs in any direction is reported (404 -> 200 too)", () => assert.equal(run("site_changes", file("p4", pre), file("q4", ["a.test 200", "b.test 200", "c.test 200", "d.test 200"])), "c.test 404 200"));
test("new sites that appear after the deploy are not changes", () => assert.equal(run("site_changes", file("p5", pre), file("q5", [...pre, "e.test 200"])), ""));
test("delta counts added and removed hosts against the baseline", () => {
  assert.equal(run("site_delta", file("o6", pre), file("n6", ["a.test 200", "b.test 200", "e.test 200", "f.test 200"])), "2 2");
  assert.equal(run("site_delta_hosts", file("o7", pre), file("n7", ["a.test 200", "b.test 200", "e.test 200"])), ["+e.test", "-c.test", "-d.test"].join(NL));
});
test("no baseline = no delta line", () => {
  assert.equal(run("site_delta", posix(join(dir, "missing")), file("n8", pre)), "0 0");
  assert.equal(run("site_delta", file("o9", []), file("n9", pre)), "0 0");
});
