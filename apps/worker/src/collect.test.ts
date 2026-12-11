import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { createOrganisation, withTenant } from "@ddseo/db";
import { openTokens, sealTokens, type GoogleTokens } from "@ddseo/providers";
import { createProject } from "./repo.js";
import { collectGoogle, gscExtraObservations } from "./collect.js";

const ready = process.env.DATABASE_URL;
const d = ready ? describe : describe.skip;
const KEY = Buffer.alloc(32, 4);
const CFG = { clientId: "cid", clientSecret: "sec", redirectUri: "http://localhost/cb" };
const NOW = new Date("2026-12-10T12:00:00Z");

d("Google collectors: GSC + GA4 as connected observations", () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  let orgId: string, otherOrg: string, projectId: string;
  const q = <T = any>(org: string, sql: string, p: unknown[] = []) => withTenant(org, async (db) => (await db.query(sql, p)).rows as T[], pool);

  // Fake Google. Handlers are swapped per test.
  let qpRows: unknown = {};
  let baseRows: unknown = {};
  let gscRows: unknown = { rows: [{ keys: ["2026-12-05"], clicks: 10, impressions: 200, ctr: 0.05, position: 8.5 }, { keys: ["2026-12-06"], clicks: 12, impressions: 210, ctr: 0.057, position: 8.1 }] };
  let pageRows: unknown = { rows: [{ keys: ["https://site.test/a"], clicks: 7, impressions: 90, ctr: 0.078, position: 4.2 }] };
  let ga4Status = 200;
  let inspectStatus = 200;
  let inspectCalls: string[] = [];
  let ga4Empty = false;
  let sourceRows: unknown[] | null = [
    { dimensionValues: [{ value: "chatgpt.com" }], metricValues: [{ value: "7" }, { value: "1" }, { value: "0" }] },
    { dimensionValues: [{ value: "google" }], metricValues: [{ value: "90" }, { value: "12" }, { value: "800" }] },
  ];
  let tokenResp: () => Response = () => new Response(JSON.stringify({ access_token: "ya29.NEW", expires_in: 3600 }), { status: 200 });
  const calls: string[] = [];
  const fetchFn = (async (u: string, init?: RequestInit) => {
    calls.push(u);
    if (u.endsWith("/token")) return tokenResp();
    if (u.includes("searchAnalytics")) {
      const body = JSON.parse(String(init?.body));
      const dims = body.dimensions as string[];
      const spanDays = (new Date(body.endDate).getTime() - new Date(body.startDate).getTime()) / 86_400_000;
      if (body.type === "discover") return new Response(JSON.stringify({}), { status: 200 });   // C7b: no Discover data in this fixture
      if (spanDays > 40) return new Response(JSON.stringify(baseRows), { status: 200 });   // 3m / 6m baseline windows
      if (dims.includes("query")) return new Response(JSON.stringify(qpRows), { status: 200 });
      return new Response(JSON.stringify(dims[0] === "date" ? gscRows : pageRows), { status: 200 });
    }
    if (u.includes("urlInspection")) {
      inspectCalls.push(JSON.parse(String(init?.body)).inspectionUrl);
      if (inspectStatus !== 200) return new Response("{}", { status: inspectStatus });
      return new Response(JSON.stringify({ inspectionResult: { indexStatusResult: { verdict: "NEUTRAL", coverageState: "Crawled - currently not indexed", robotsTxtState: "ALLOWED" } } }), { status: 200 });
    }
    if (u.includes("/sitemaps")) return new Response(JSON.stringify({}), { status: 200 });   // C7b: no sitemaps in this fixture
    if (u.includes(":runReport")) {
      if (ga4Status !== 200) return new Response("{}", { status: ga4Status });
      if (ga4Empty) return new Response(JSON.stringify({ metricHeaders: [{ name: "sessions" }] }), { status: 200 });
      const dim = JSON.parse(String(init?.body)).dimensions[0].name as string;
      if (dim === "sessionSource") {
        if (sourceRows === null) return new Response(JSON.stringify({ metricHeaders: [{ name: "sessions" }, { name: "keyEvents" }, { name: "purchaseRevenue" }] }), { status: 200 });
        return new Response(JSON.stringify({ metricHeaders: [{ name: "sessions" }, { name: "keyEvents" }, { name: "purchaseRevenue" }], rows: sourceRows }), { status: 200 });
      }
      return new Response(JSON.stringify({ dimensionHeaders: [{ name: "date" }], metricHeaders: [{ name: "sessions" }, { name: "totalUsers" }, { name: "engagedSessions" }, { name: "keyEvents" }, { name: "purchaseRevenue" }], rows: [{ dimensionValues: [{ value: "20261205" }], metricValues: [{ value: "40" }, { value: "31" }, { value: "22" }, { value: "3" }, { value: "150.5" }] }] }), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  const deps = () => ({ cfg: CFG, key: KEY, fetchFn, pool, now: () => NOW });

  async function mkConnector(org: string, proj: string, tokens: Partial<GoogleTokens> = {}, status = "connected") {
    const id = randomUUID();
    const t: GoogleTokens = { accessToken: "ya29.OLD", refreshToken: "1//R", expiresAt: new Date(NOW.getTime() + 3600_000).toISOString(), scopes: [], ...tokens };
    await withTenant(org, async (db) => {
      await db.query("INSERT INTO connectors (id, org_id, project_id, provider, scopes, token_ciphertext, status) VALUES ($1,$2,$3,'google',$4,$5,$6)", [id, org, proj, ["a"], sealTokens(t, KEY, id), status]);
      await db.query("INSERT INTO properties (org_id, project_id, kind, external_id, connector_id) VALUES ($1,$2,'gsc',$3,$4), ($1,$2,'ga4',$5,$4)", [org, proj, `sc-domain:${id.slice(0, 8)}.test`, id, String(Math.floor(Math.random() * 1e9))]);
    }, pool);
    return id;
  }
  const obs = (org: string, proj: string, source: string) =>
    q<{ subject_type: string; subject_id: string; status: string; value: any; info_class: string; method: string }>(org, "SELECT subject_type, subject_id, status, value, info_class, method FROM observations WHERE project_id = $1 AND source = $2 ORDER BY subject_type, subject_id, observed_at", [proj, source]);

  beforeAll(async () => {
    orgId = await createOrganisation("Collect Agency", {}, pool);
    otherOrg = await createOrganisation("Other Agency", {}, pool);
    projectId = await withTenant(orgId, (db) => createProject(db, orgId, "site", "https://site.test/"), pool);
  });
  afterAll(async () => { await pool.end(); });

  it("stores GSC day and page rows and GA4 day rows as connected observations with real values", async () => {
    const id = await mkConnector(orgId, projectId);
    const r = await collectGoogle(orgId, id, deps());
    expect(r).toMatchObject({ status: "ok", observations: 8 });   // 2 GSC days + 1 GSC page + 1 GA4 day + 2 GA4 sources + Discover no_data + sitemaps no_data

    const gsc = (await obs(orgId, projectId, "gsc")).filter((o) => (o.subject_id.startsWith("sc-domain:") || o.subject_type === "url") && !["gsc_discover_day", "gsc_sitemap"].includes(o.subject_type));
    expect(gsc.every((o) => o.info_class === "connected" && o.method === "connector_api" && o.status === "ok")).toBe(true);
    const days = gsc.filter((o) => o.subject_type === "gsc_site_day").map((o) => o.value.clicks).sort();
    expect(days).toEqual([10, 12]);
    const page = gsc.find((o) => o.subject_type === "url")!;
    expect(page.subject_id).toBe("https://site.test/a");
    expect(page.value).toMatchObject({ clicks: 7, impressions: 90, window: { end: "2026-12-07" } });   // now - 3 days (GSC lag)

    const ga4 = await obs(orgId, projectId, "ga4");
    const day = ga4.find((o) => o.subject_type === "ga4_site_day")!;
    expect(day.value).toEqual({ sessions: 40, totalUsers: 31, engagedSessions: 22, keyEvents: 3, purchaseRevenue: 150.5 });
    expect(day.info_class).toBe("connected");
    const sources = ga4.filter((o) => o.subject_type === "ga4_source_window");
    const ai = sources.find((o) => o.value.source === "chatgpt.com")!;
    expect(ai.value).toMatchObject({ channel: "ai_referral", sessions: 7, keyEvents: 1, purchaseRevenue: 0, rule: { name: "ai_referral", version: 1 } });
    expect(sources.find((o) => o.value.source === "google")!.value.channel).toBe("other");
  });

  it("is idempotent: a re-run adds nothing", async () => {
    const id = await mkConnector(orgId, projectId);
    const first = await collectGoogle(orgId, id, deps());
    const again = await collectGoogle(orgId, id, deps());
    expect(first.observations).toBeGreaterThan(0);
    expect(again.observations).toBe(0);
    expect(again.skipped).toBe(first.observations + first.skipped);   // every row the first run produced is now a duplicate
  });

  it("an empty report is no_data with no value, never zeros", async () => {
    const proj2 = await withTenant(orgId, (db) => createProject(db, orgId, "empty", "https://empty.test/"), pool);
    const id = await mkConnector(orgId, proj2);
    gscRows = {}; pageRows = {}; sourceRows = null; ga4Empty = true;
    const r = await collectGoogle(orgId, id, deps());
    ga4Empty = false;
    gscRows = { rows: [{ keys: ["2026-12-05"], clicks: 10, impressions: 200, ctr: 0.05, position: 8.5 }] };
    pageRows = { rows: [{ keys: ["https://site.test/a"], clicks: 7, impressions: 90, ctr: 0.078, position: 4.2 }] };
    sourceRows = [
      { dimensionValues: [{ value: "chatgpt.com" }], metricValues: [{ value: "7" }, { value: "1" }, { value: "0" }] },
      { dimensionValues: [{ value: "google" }], metricValues: [{ value: "90" }, { value: "12" }, { value: "800" }] },
    ];
    expect(r.status).toBe("ok");
    const gsc = await obs(orgId, proj2, "gsc");
    expect(gsc.find((o) => o.subject_type === "gsc_site_day")).toMatchObject({ status: "no_data", value: null });
    const ga4 = await obs(orgId, proj2, "ga4");
    expect(ga4.filter((o) => o.subject_type === "ga4_site_day")[0]).toMatchObject({ status: "no_data", value: null });
    expect(ga4.filter((o) => o.subject_type === "ga4_source_window")[0]).toMatchObject({ status: "no_data", value: null });
  });

  it("refreshes an expiring token and stores the new one sealed", async () => {
    const id = await mkConnector(orgId, projectId, { expiresAt: new Date(NOW.getTime() + 30_000).toISOString() });
    const before = calls.length;
    await collectGoogle(orgId, id, deps());
    expect(calls.slice(before).some((u) => u.endsWith("/token"))).toBe(true);
    const [row] = await q(orgId, "SELECT token_ciphertext, token_expires_at FROM connectors WHERE id = $1", [id]);
    const t = openTokens(row.token_ciphertext, KEY, id);
    expect(t.accessToken).toBe("ya29.NEW");
    expect(t.refreshToken).toBe("1//R");                        // kept
    expect(new Date(row.token_expires_at).getTime()).toBeGreaterThan(NOW.getTime());
  });

  it("a revoked grant marks the connector needs_reauth and records unavailable, not zero", async () => {
    const proj3 = await withTenant(orgId, (db) => createProject(db, orgId, "revoked", "https://revoked.test/"), pool);
    const id = await mkConnector(orgId, proj3, { expiresAt: new Date(NOW.getTime() - 1000).toISOString() });
    tokenResp = () => new Response(JSON.stringify({ error: "invalid_grant" }), { status: 400 });
    const r = await collectGoogle(orgId, id, deps());
    tokenResp = () => new Response(JSON.stringify({ access_token: "ya29.NEW", expires_in: 3600 }), { status: 200 });
    expect(r.status).toBe("needs_reauth");
    const [c] = await q(orgId, "SELECT status, last_error FROM connectors WHERE id = $1", [id]);
    expect(c.status).toBe("needs_reauth");
    const all = [...(await obs(orgId, proj3, "gsc")), ...(await obs(orgId, proj3, "ga4"))];
    expect(all.length).toBe(2);
    expect(all.every((o) => o.status === "unavailable" && o.value === null)).toBe(true);
    // And a later run does not hit Google again until the owner reconnects.
    const before = calls.length;
    await collectGoogle(orgId, id, deps());
    expect(calls.length).toBe(before);
  });

  it("403 on a property is recorded as refused for that property only", async () => {
    const proj4 = await withTenant(orgId, (db) => createProject(db, orgId, "forbidden", "https://forbidden.test/"), pool);
    const id = await mkConnector(orgId, proj4);
    ga4Status = 403;
    const r = await collectGoogle(orgId, id, deps());
    ga4Status = 200;
    expect(r.status).toBe("partial");
    const ga4 = await obs(orgId, proj4, "ga4");
    expect(ga4).toHaveLength(1);
    expect(ga4[0]).toMatchObject({ status: "refused", value: null });
    expect((await obs(orgId, proj4, "gsc")).some((o) => o.status === "ok")).toBe(true);
    const [c] = await q(orgId, "SELECT status FROM connectors WHERE id = $1", [id]);
    expect(c.status).toBe("connected");
  });

  it("URL inspection: priority pages on the host only, once per 24 hours, and a quota 429 records nothing for the rest", async () => {
    const pid = await withTenant(orgId, async (db) => {
      const id = await createProject(db, orgId, "inspect", "https://insp.test/");
      await db.query("INSERT INTO goals (org_id, project_id, description, priority_pages) VALUES ($1,$2,'leads',$3)", [orgId, id, ["https://insp.test/a", "https://insp.test/b", "https://other.test/c"]]);
      return id;
    }, pool);
    const connId = await mkConnector(orgId, pid);
    inspectCalls = [];
    await collectGoogle(orgId, connId, deps());
    expect(inspectCalls.sort()).toEqual(["https://insp.test/a", "https://insp.test/b"]);
    const rows = await q(orgId, "SELECT subject_id, status, value FROM observations WHERE project_id = $1 AND subject_type = 'gsc_url_inspection' ORDER BY subject_id", [pid]);
    expect(rows.map((r) => r.subject_id)).toEqual(["https://insp.test/a", "https://insp.test/b"]);
    expect(rows[0]!.value).toMatchObject({ verdict: "NEUTRAL", coverage_state: "Crawled - currently not indexed", robots_txt_state: "ALLOWED" });

    inspectCalls = [];
    await collectGoogle(orgId, connId, deps());
    expect(inspectCalls).toEqual([]);                          // deduped inside 24 hours

    const pid2 = await withTenant(orgId, async (db) => {
      const id = await createProject(db, orgId, "quota", "https://quota.test/");
      await db.query("INSERT INTO goals (org_id, project_id, description, priority_pages) VALUES ($1,$2,'leads',$3)", [orgId, id, ["https://quota.test/a", "https://quota.test/b"]]);
      return id;
    }, pool);
    const conn2 = await mkConnector(orgId, pid2);
    inspectStatus = 429;
    await collectGoogle(orgId, conn2, deps());
    inspectStatus = 200;
    expect(await q(orgId, "SELECT 1 FROM observations WHERE project_id = $1 AND subject_type = 'gsc_url_inspection'", [pid2])).toEqual([]);
  });

  it("tenant isolation: another org can neither collect through nor see this connector's data", async () => {
    const id = await mkConnector(orgId, projectId);
    await expect(collectGoogle(otherOrg, id, deps())).rejects.toThrow(/not found/);
    const rows = await q(otherOrg, "SELECT count(*)::int AS n FROM observations WHERE source IN ('gsc','ga4')");
    expect(rows[0].n).toBe(0);
  });
  it("stores query x page rows and 3m/6m page baselines; empty responses store nothing", async () => {
    const o = orgId;
    const p = await withTenant(o, (db) => createProject(db, o, "qp", "https://qp.test/"), pool);
    const c = await mkConnector(o, p);
    qpRows = { rows: [{ keys: ["seo dubai", "https://x.test/a"], clicks: 4, impressions: 120, ctr: 0.033, position: 7 }, { keys: ["seo dubai", "https://x.test/b"], clicks: 1, impressions: 60, ctr: 0.016, position: 12 }] };
    baseRows = { rows: [{ keys: ["https://x.test/a"], clicks: 300, impressions: 9000, ctr: 0.03, position: 6 }] };
    await collectGoogle(o, c, deps());
    const rows = await obs(o, p, "gsc");
    const qp = rows.filter((r) => r.subject_type === "gsc_query_page");
    expect(qp).toHaveLength(2);
    expect(qp[0].info_class).toBe("connected");
    const base = rows.filter((r) => r.subject_type === "gsc_page_baseline").map((r) => r.subject_id).sort();
    expect(base).toEqual(["3m:https://x.test/a", "6m:https://x.test/a"]);
    qpRows = {}; baseRows = {};
  });

});

describe("GSC Discover and sitemaps (C7b, no database)", () => {
  const base = { method: "connector_api", sourceVersion: "webmasters-v3", source: "gsc", infoClass: "connected", projectId: "p" };
  const fetchFor = (routes: Record<string, () => Response>) => (async (u: string) => {
    for (const k of Object.keys(routes)) if (String(u).includes(k)) return routes[k]!();
    return new Response("{}", { status: 404 });
  }) as unknown as typeof fetch;
  it("discover rows are connected observations; sitemap counts sum per type; none is no_data, a refusal is failed (never zero)", async () => {
    const f = fetchFor({
      "searchAnalytics/query": () => new Response(JSON.stringify({ rows: [{ keys: ["2026-12-01"], clicks: 4, impressions: 90, ctr: 0.044, position: 7.1 }] })),
      "sitemaps": () => new Response(JSON.stringify({ sitemap: [{ path: "https://x.test/sitemap.xml", errors: "0", warnings: "1", contents: [{ type: "web", submitted: "10", indexed: "8" }, { type: "web", submitted: "5" }] }] })),
    });
    const out = await gscExtraObservations("t", "https://x.test/", "p", "2026-11-01", "2026-11-28", f);
    const d = out.find((o) => o.subjectType === "gsc_discover_day" && o.status === "ok");
    expect(d?.value).toEqual({ clicks: 4, impressions: 90, ctr: 0.044, position: 7.1 });
    expect(d).toMatchObject(base);
    const s = out.find((o) => o.subjectType === "gsc_sitemap" && o.status === "ok");
    expect(s?.value).toMatchObject({ submitted: 15, indexed: 8, errors: 0, warnings: 1 });
    const refused = await gscExtraObservations("t", "https://x.test/", "p", "2026-11-01", "2026-11-28", (async () => new Response("{}")) as unknown as typeof fetch);
    expect(refused.filter((o) => o.status === "no_data").length).toBe(2);
    expect(refused.every((o) => o.value === null)).toBe(true);
    const failed = await gscExtraObservations("t", "https://x.test/", "p", "2026-11-01", "2026-11-28", (async () => new Response("{}", { status: 500 })) as unknown as typeof fetch);
    expect(failed.filter((o) => o.status === "failed").length).toBe(2);
    expect(failed.every((o) => o.value === null)).toBe(true);
  });
});
