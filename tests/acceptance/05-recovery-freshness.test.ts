// Gate 5 — Recovery and freshness: provider outages preserve the last valid observation; retries are controlled; a restore drill meets the recovery target.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import type { ProviderResult, SerpItem, SerpProvider } from "@ddseo/providers";
import { trackRanks } from "../../apps/worker/src/rank.js";
import { boot, gate, type Harness } from "./harness.js";

const res = (status: ProviderResult<SerpItem[]>["status"], data: SerpItem[] | null, ref: string): ProviderResult<SerpItem[]> =>
  ({ data, status, infoClass: "observed", source: "dataforseo", endpoint: "serp_standard", method: "provider_serp", methodology: "test", observedAt: new Date(), costUnits: 1, costUsd: 0.01, chargeRef: ref });
const RTO_MINUTES = 15;   // chosen recovery-time target for a restore of the whole database

gate("gate 5: recovery and freshness", () => {
  let h: Harness;
  beforeAll(async () => { h = await boot(); });
  afterAll(async () => { await h.close(); });

  it("a provider outage keeps the last valid rank; the API shows the outage and the last valid value, never a zero", async () => {
    const u = await h.signUp("rf"), org = await h.mkOrg(u, "RF"), project = await h.mkProject(u, org, "https://a.test/");
    await h.http.post(`/api/projects/${project}/keyword-sets`).set(h.as(u, org)).send({ name: "k", keywords: [{ text: "alpha", lang: "en" }] });
    const run = randomUUID();
    const good: SerpProvider = { estimateUsd: () => 0.01, fetch: async () => res("ok", [{ rank: 2, domain: "a.test", url: "https://a.test/x", type: "organic" }], "g" + run) };
    await trackRanks(org, project, { serp: good, pool: h.pool });
    const down: SerpProvider = { estimateUsd: () => 0.01, fetch: async () => res("failed", null, "f" + run) };
    await trackRanks(org, project, { serp: down, pool: h.pool });
    const obs = (await withTenant(org, (db) => db.query("SELECT status, value FROM observations WHERE subject_type = 'keyword_rank' ORDER BY observed_at", []), h.pool)).rows;
    expect(obs.map((o: { status: string }) => o.status)).toEqual(["ok", "failed"]);        // history is append-only: the valid row survives
    expect(obs[0].value.rank).toBe(2); expect(obs[1].value).toBeNull();
    const row = (await h.http.get(`/api/projects/${project}/keyword-sets`).set(h.as(u, org))).body[0];
    expect(row).toMatchObject({ status: "failed", rank: null, last_ok_rank: 2 });
    expect(row.last_ok_at).toBeTruthy();
  });

  it("a thrown provider error releases its budget reservation (no leak) and a retry does not double-charge", async () => {
    const u = await h.signUp("rb"), org = await h.mkOrg(u, "RB"), project = await h.mkProject(u, org, "https://b.test/");
    const month = new Date().toISOString().slice(0, 7) + "-01";
    await withTenant(org, (db) => db.query("INSERT INTO budgets (org_id, month, cap_units) VALUES ($1,$2,1)", [org, month]), h.pool);
    await h.http.post(`/api/projects/${project}/keyword-sets`).set(h.as(u, org)).send({ name: "k", keywords: [{ text: "beta", lang: "en" }] });
    const ref = "r" + randomUUID();
    let calls = 0;
    const flaky: SerpProvider = { estimateUsd: () => 0.05, fetch: async () => { if (calls++ === 0) throw new Error("provider 503"); return res("ok", [], ref); } };
    await expect(trackRanks(org, project, { serp: flaky, useBudget: true, pool: h.pool })).rejects.toThrow();
    const afterFail = (await withTenant(org, (db) => db.query("SELECT reserved_units::float r, used_units::float u FROM budgets WHERE org_id = $1", [org]), h.pool)).rows[0];
    expect(afterFail).toEqual({ r: 0, u: 0 });
    await trackRanks(org, project, { serp: flaky, useBudget: true, pool: h.pool });          // the queue's retry
    await trackRanks(org, project, { serp: { estimateUsd: () => 0.05, fetch: async () => res("ok", [], ref) }, useBudget: true, pool: h.pool });   // same provider charge seen again
    const b = (await withTenant(org, (db) => db.query("SELECT reserved_units::float r, used_units::float u, (SELECT count(*)::int FROM usage_ledger WHERE provider_charge_ref = $2) n FROM budgets WHERE org_id = $1", [org, ref]), h.pool)).rows[0];
    expect(b).toEqual({ r: 0, u: 0.01, n: 1 });
  });

  it("queue retries are bounded with exponential backoff and failed jobs are kept for inspection", () => {
    const src = readFileSync(new URL("../../apps/api/src/queue.ts", import.meta.url), "utf8");
    const lines = src.split(/\r?\n/).filter((l) => l.includes("defaultJobOptions"));
    expect(lines.length).toBeGreaterThanOrEqual(4);
    for (const l of lines) {
      const attempts = Number(/attempts: (\d+)/.exec(l)![1]), delay = Number((/delay: ([\d_]+)/.exec(l)?.[1] ?? "0").replace(/_/g, ""));
      expect(attempts).toBeLessThanOrEqual(3);
      if (attempts > 1) { expect(l).toContain('type: "exponential"'); expect(delay).toBeGreaterThanOrEqual(30_000); }
      expect(Number(/removeOnFail: (\d+)/.exec(l)![1])).toBeGreaterThan(0);
    }
  });

  const docker = spawnSync("docker", ["exec", "ddseo-dev-postgres-1", "true"], { shell: process.platform === "win32" }).status === 0;
  it.skipIf(!docker)("restore drill: dump → restore into a scratch database → identical per-table row counts, within the recovery target", () => {
    const C = "ddseo-dev-postgres-1", scratch = "ddseo_acc_drill", t0 = Date.now();
    const dock = (args: string[], input?: Buffer) => spawnSync("docker", ["exec", ...(input ? ["-i"] : []), C, ...args], { input, maxBuffer: 1 << 30, shell: false });
    const psql = (db: string, sql: string) => dock(["psql", "-U", "postgres", "-d", db, "-Atc", sql]).stdout.toString().trim();
    const COUNTS = "select string_agg(table_name||'='||(xpath('/row/c/text()',query_to_xml(format('select count(*) as c from public.%I',table_name),false,true,'')))[1]::text, ',' order by table_name) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'";
    const dump = dock(["pg_dump", "-U", "postgres", "-Fc", "ddseo_test"]);
    expect(dump.status).toBe(0); expect(dump.stdout.length).toBeGreaterThan(10_000);
    psql("postgres", `DROP DATABASE IF EXISTS ${scratch}`); psql("postgres", `CREATE DATABASE ${scratch}`);
    try {
      dock(["pg_restore", "-U", "postgres", "-d", scratch, "--no-owner"], dump.stdout);
      const source = psql("ddseo_test", COUNTS), restored = psql(scratch, COUNTS);
      expect(source.length).toBeGreaterThan(100);
      expect(restored).toBe(source);
    } finally { psql("postgres", `DROP DATABASE IF EXISTS ${scratch}`); }
    expect((Date.now() - t0) / 60_000).toBeLessThan(RTO_MINUTES);
  });
});
