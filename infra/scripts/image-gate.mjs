#!/usr/bin/env node
// Image size gate (owner 2026-12-11, re-baselined 2026-12-11): web 180, api 170, worker 540 MB targets, CI flattened figures (1 MB = 1,000,000 bytes, as `docker images` shows).
// Above target = warning; above target x 1.2 = failure (exit 1). Runs in deploy.yml after the build and BEFORE the push to ghcr.
// Usage: image-gate.mjs api=<image-ref> web=<image-ref> worker=<image-ref>   (measures `docker image inspect --format {{.Size}}`)
//        image-gate.mjs --bytes api=165000000 web=175000000 worker=530000000   (dry run, no docker)
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const TARGET_MB = { web: 180, api: 170, worker: 540 };
export const FAIL_FACTOR = 1.2;
const MB = 1_000_000;

/** Pure decision: sizes in bytes per service -> per-service verdict ("ok" | "warn" | "fail") and overall pass. */
export function evaluate(bytes, targets = TARGET_MB, factor = FAIL_FACTOR) {
  const rows = Object.entries(targets).map(([svc, target]) => {
    const b = bytes[svc];
    if (!Number.isFinite(b) || b <= 0) return { svc, mb: null, target, limit: +(target * factor).toFixed(1), verdict: "fail", note: "size not measured" };
    const mb = b / MB, limit = target * factor;
    return { svc, mb: +mb.toFixed(1), target, limit: +limit.toFixed(1), verdict: mb > limit ? "fail" : mb > target ? "warn" : "ok", note: "" };
  });
  return { rows, pass: rows.every((r) => r.verdict !== "fail") };
}

export const line = (r) => r.mb === null ? `image-gate: ${r.svc} ${r.note} (FAIL)` : `image-gate: ${r.svc} ${r.mb} MB, target ${r.target}, fails above ${r.limit}: ${r.verdict.toUpperCase()}`;

/** `docker image inspect --format {{.Size}}` is the uncompressed size on the classic image store but the COMPRESSED size on the containerd store (GitHub runners), and `docker history` sizes can be 0 for buildx images. So the flattened filesystem is also counted (docker create + export, never started) and the larger figure is used. */
export function measure(ref) {
  const inspect = Number(execFileSync("docker", ["image", "inspect", "--format", "{{.Size}}", ref], { encoding: "utf8" }).trim());
  const id = execFileSync("docker", ["create", ref], { encoding: "utf8" }).trim();
  let flat = 0;
  try { flat = Number(execFileSync("sh", ["-c", `docker export ${id} | wc -c`], { encoding: "utf8" }).trim()); }
  finally { execFileSync("docker", ["rm", id], { stdio: "ignore" }); }
  console.log(`image-gate: ${ref} inspect=${inspect} flattened=${flat}`);
  return Math.max(inspect, flat);
}

function main(argv) {
  const dry = argv.includes("--bytes");
  const bytes = {};
  for (const a of argv.filter((x) => x.includes("="))) {
    const [svc, val] = [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)];
    if (!(svc in TARGET_MB)) { console.error(`image-gate: unknown service ${svc}`); process.exit(2); }
    bytes[svc] = dry ? Number(val) : measure(val);
  }
  const { rows, pass } = evaluate(bytes);
  for (const r of rows) {
    console.log(line(r));
    if (r.verdict === "warn") console.log(`::warning title=Image over target::${r.svc} is ${r.mb} MB, target ${r.target} MB`);
    if (r.verdict === "fail") console.log(`::error title=Image too large::${r.svc} ${r.mb ?? "?"} MB exceeds ${r.limit} MB (target ${r.target} x ${FAIL_FACTOR})`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, ["", "| image | MB | target | fails above | result |", "| --- | --- | --- | --- | --- |", ...rows.map((r) => `| ${r.svc} | ${r.mb ?? "?"} | ${r.target} | ${r.limit} | ${r.verdict} |`), ""].join("\n"));
  process.exit(pass ? 0 : 1);
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main(process.argv.slice(2));
