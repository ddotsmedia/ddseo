import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import type { ProviderResult, SerpItem, SerpProvider } from "@ddseo/providers";
import { FilesystemStorage } from "@ddseo/shared";
import { createOrganisation, withTenant } from "@ddseo/db";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ownRank, trackRanks } from "./rank.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;

const RUN = Math.random().toString(36).slice(2);
const item = (rank: number, domain: string, type = "organic"): SerpItem => ({ rank, domain, url: `https://${domain}/p${rank}`, type });
const res = (status: ProviderResult<SerpItem[]>["status"], data: SerpItem[] | null, cost: number, ref: string): ProviderResult<SerpItem[]> =>
  ({ data, status, infoClass: "observed", source: "dataforseo", endpoint: "serp_standard", method: "provider_serp", methodology: "test", observedAt: new Date(), costUnits: 1, costUsd: cost, chargeRef: ref });

describe("ownRank", () => {
  it("best organic rank on the host or its subdomains; ads and other hosts ignored", () => {
    expect(ownRank([item(1, "x.test"), item(3, "www.a.test"), item(2, "blog.a.test"), item(4, "a.test", "paid")], "https://a.test/")).toEqual({ rank: 2, url: "https://blog.a.test/p2" });
    expect(ownRank([item(1, "x.test"), item(2, "nota.test")], "https://a.test/")).toBeNull();
  });
});

d("trackRanks (stub provider)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let orgId: string, projectId: string;
  const dir = mkdtempSync(join(tmpdir(), "rank-"));
  beforeAll(async () => {
    orgId = await createOrganisation("Rank Org", {}, pool);
    await withTenant(orgId, async (db) => {
      projectId = (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'r','https://a.test/') RETURNING id", [orgId])).rows[0].id;
      const set = (await db.query("INSERT INTO keyword_sets (org_id, project_id, name) VALUES ($1,$2,'core') RETURNING id", [orgId, projectId])).rows[0].id;
      for (const k of ["alpha", "beta", "gamma", "delta"]) await db.query("INSERT INTO keywords (org_id, keyword_set_id, text, lang) VALUES ($1,$2,$3,'en')", [orgId, set, k]);
    }, pool);
  });
  afterAll(() => pool.end());

  it("records ranked, unranked-in-depth, failed and budget-skipped keywords distinctly; stores evidence and cost", async () => {
    const serp: SerpProvider = {
      estimateUsd: (q) => q.length * 0.01,
      fetch: async (q) => q.keyword === "alpha" ? res("ok", [item(1, "x.test"), item(2, "a.test")], 0.01, "c1" + RUN)
        : q.keyword === "beta" ? res("ok", [item(1, "x.test")], 0.01, "c2" + RUN)
        : res("failed", null, 0.01, "c3" + RUN),
    };
    const r = await trackRanks(orgId, projectId, { serp, storage: new FilesystemStorage(dir), maxUsd: 0.03, pool });
    expect(r).toMatchObject({ checked: 3, skipped: 1 });
    const rows = await withTenant(orgId, async (db) => (await db.query("SELECT subject_id, status, value, evidence_id, geo FROM observations WHERE subject_type = 'keyword_rank' ORDER BY subject_id")).rows, pool);
    const by = Object.fromEntries(rows.map((x) => [x.subject_id, x]));
    expect(by.alpha.value.rank).toBe(2);
    expect(by.alpha.evidence_id).not.toBeNull();
    expect(by.beta.status).toBe("ok");
    expect(by.beta.value.rank).toBeNull();            // not in top depth is a value, not missing data
    const failed = rows.find((x) => x.status === "failed");
    expect(failed.value).toBeNull();
    expect(rows).toHaveLength(3);                     // 4th keyword skipped by the cap, not recorded as zero
    const led = await withTenant(orgId, async (db) => (await db.query("SELECT sum(cost_usd)::float AS s FROM usage_ledger")).rows[0].s, pool);
    expect(led).toBeCloseTo(0.03);
  });

  it("with the budget ledger on, spend stops at the monthly cap and the ledger matches", async () => {
    const org2 = await createOrganisation("Rank Budget Org", {}, pool);
    const month = new Date().toISOString().slice(0, 7) + "-01";
    const pid = await withTenant(org2, async (db) => {
      await db.query("INSERT INTO budgets (org_id, month, cap_units) VALUES ($1,$2,0.025)", [org2, month]);
      const p = (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'b','https://b.test/') RETURNING id", [org2])).rows[0].id;
      const set = (await db.query("INSERT INTO keyword_sets (org_id, project_id, name) VALUES ($1,$2,'s') RETURNING id", [org2, p])).rows[0].id;
      for (const k of ["a", "b", "c"]) await db.query("INSERT INTO keywords (org_id, keyword_set_id, text, lang) VALUES ($1,$2,$3,'en')", [org2, set, k]);
      return p;
    }, pool);
    const serp: SerpProvider = { estimateUsd: (q) => q.length * 0.01, fetch: async (q) => res("ok", [item(1, "b.test")], 0.01, "bg-" + q.keyword + RUN) };
    const r = await trackRanks(org2, pid, { serp, useBudget: true, maxUsd: 5, pool });
    expect(r).toMatchObject({ checked: 2, skipped: 1 });
    const b = await withTenant(org2, async (db) => (await db.query("SELECT reserved_units::float AS r, used_units::float AS u FROM budgets WHERE org_id = $1", [org2])).rows[0], pool);
    expect(b.u).toBeCloseTo(0.02);
    expect(b.r).toBeCloseTo(0);
  });

  it("variants: devices x engines x city, flags keep non-Google engines off, schedules and YouTube channel ownership", async () => {
    const org3 = await createOrganisation("Rank Org 3", {}, pool);
    const pid = await withTenant(org3, async (db) => {
      const p = (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'v','https://a.test/') RETURNING id", [org3])).rows[0].id;
      const mk = async (name: string, cols: string, vals: unknown[]) => { const id = (await db.query(`INSERT INTO keyword_sets (org_id, project_id, name, ${cols.split(",").map((c) => c.trim()).join(", ")}) VALUES ($1,$2,$3,${vals.map((_, i) => "$" + (i + 4)).join(",")}) RETURNING id`, [org3, p, name, ...vals])).rows[0].id; await db.query("INSERT INTO keywords (org_id, keyword_set_id, text, lang) VALUES ($1,$2,'kw','en')", [org3, id]); };
      await mk("google", "devices, city, schedule", [["desktop", "mobile"], "Dubai", "daily"]);
      await mk("bing", "engine, schedule", ["bing", "weekly"]);
      await mk("yt", "engine, youtube_channel, schedule", ["youtube", "My Channel", "off"]);
      return p;
    }, pool);
    const seen: { engine?: string; device: string; name?: string }[] = [];
    const serp: SerpProvider = { estimateUsd: () => 0.001, fetch: async (q) => { seen.push({ engine: q.engine, device: q.device, name: q.locationName }); return res("ok", [{ ...item(2, "youtube.com"), channel: "My Channel" }, item(3, "a.test")], 0, "v-" + q.engine + q.device + RUN); } };
    // Bing/YouTube off by default: only the Google set runs (2 devices, local SERP)
    expect(await trackRanks(org3, pid, { serp, pool, env: {} })).toMatchObject({ checked: 2, skipped: 2 });
    expect(seen.map((s) => s.name)).toEqual(["Dubai,United Arab Emirates", "Dubai,United Arab Emirates"]);
    seen.length = 0;
    // scheduled daily run: only daily sets; weekly run adds weekly sets; off sets never
    expect(await trackRanks(org3, pid, { serp, pool, env: { DDSEO_ENGINE_BING: "on", DDSEO_ENGINE_YOUTUBE: "on" } }, { due: "daily" })).toMatchObject({ checked: 2 });
    expect(await trackRanks(org3, pid, { serp, pool, env: { DDSEO_ENGINE_BING: "on", DDSEO_ENGINE_YOUTUBE: "on" } }, { due: "weekly" })).toMatchObject({ checked: 3 });
    seen.length = 0;
    expect(await trackRanks(org3, pid, { serp, pool, env: { DDSEO_ENGINE_YOUTUBE: "on" } }, { engine: "youtube" })).toMatchObject({ checked: 1 });
    expect(seen[0]!.engine).toBe("youtube");
    const rows = await withTenant(org3, async (db) => (await db.query("SELECT subject_type, subject_id, device_or_surface, value->>'rank' AS rank FROM observations ORDER BY subject_id")).rows, pool);
    expect(rows.every((r) => r.subject_type === "keyword_rank_variant")).toBe(true);   // city / mobile / non-Google never write the classic subject
    expect(rows.find((r) => r.subject_id === "kw||youtube|desktop|AE|")!.rank).toBe("2");   // own = the channel, not the domain
    expect(rows.find((r) => r.subject_id === "kw||bing|desktop|AE|")!.rank).toBe("3");
  });
});
