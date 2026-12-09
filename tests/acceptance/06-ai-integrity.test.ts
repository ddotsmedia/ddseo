// Gate 6 — AI integrity: responses retain method and cohort context; interface and API answers are never merged; denominators and failures are visible;
// English/Arabic entity extraction meets a reviewed benchmark. The benchmark below is a developer-reviewed regression set (see docs/ACCEPTANCE.md):
// the release threshold must still be set on the 200-answer human-adjudicated set, which this repository cannot produce.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { withTenant } from "@ddseo/db";
import { extractAnswer } from "@ddseo/shared";
import { boot, gate, type Harness, type User } from "./harness.js";

interface Case { id: string; text: string | null; cites?: string[]; aliases: string[]; brand: boolean; domains?: string[] }
const BENCH: Case[] = [
  { id: "en-plain", text: "For small shops, Acme Accounting is a solid choice.", aliases: ["Acme Accounting"], brand: true },
  { id: "en-case", text: "ACME ACCOUNTING and others are popular.", aliases: ["Acme Accounting"], brand: true },
  { id: "en-absent", text: "Popular options include Zoho, Xero and QuickBooks.", aliases: ["Acme Accounting"], brand: false },
  { id: "en-substring-neg", text: "Place your order with Acmeville Accounting Group.", aliases: ["Acme"], brand: false },
  { id: "en-possessive", text: "Acme's pricing starts at AED 99.", aliases: ["Acme"], brand: true },
  { id: "en-punct", text: "(Acme), Xero; Zoho.", aliases: ["Acme"], brand: true },
  { id: "en-domain-form", text: "See acme.ae for details.", aliases: ["Acme"], brand: true },   // adjudicated: a domain that spells the brand refers to the brand
  { id: "en-cites", text: "Good options exist.", cites: ["https://www.Acme.ae/pricing", "https://blog.zoho.com/x", "https://acme.ae/about"], aliases: ["Acme"], brand: false, domains: ["acme.ae", "blog.zoho.com"] },
  { id: "en-empty", text: "", aliases: ["Acme"], brand: false },
  { id: "ar-plain", text: "أفضل خيار للشركات الصغيرة هو أكمي للمحاسبة.", aliases: ["أكمي للمحاسبة"], brand: true },
  { id: "ar-diacritics", text: "تُعَدُّ أَكْمِي لِلْمُحَاسَبَةِ خيارًا جيدًا.", aliases: ["أكمي للمحاسبة"], brand: true },
  { id: "ar-alef-forms", text: "اكمي للمحاسبه من افضل الشركات.", aliases: ["أكمي للمحاسبة"], brand: true },
  { id: "ar-absent", text: "من الخيارات المتاحة زوهو وكويك بوكس.", aliases: ["أكمي للمحاسبة"], brand: false },
  { id: "ar-translit", text: "شركة Acme Accounting معروفة في دبي.", aliases: ["أكمي للمحاسبة", "Acme Accounting"], brand: true },
  { id: "ar-latin-alias-in-ar-text", text: "ننصح باستخدام Zoho أو Acme لإدارة الحسابات.", aliases: ["Acme"], brand: true },
  { id: "ar-substring-neg", text: "اكميل للمحاسبة شركة أخرى.", aliases: ["اكمي"], brand: false },
  { id: "ar-conjunction-prefix", text: "ننصح بـ Zoho وأكمي للمحاسبة معًا.", aliases: ["أكمي للمحاسبة"], brand: true },
  { id: "ar-tatweel", text: "أكـــمي للمحاسبة", aliases: ["أكمي للمحاسبة"], brand: true },
  { id: "mixed-two-aliases", text: "Acme (أكمي) offers invoicing.", aliases: ["Acme", "أكمي"], brand: true },
  { id: "digits", text: "Top 10 tools in 2026: Zoho, Xero.", aliases: ["Acme"], brand: false },
];
const MIN_PRECISION = 0.95, MIN_RECALL = 0.9;

describe("gate 6: AI integrity — extraction benchmark (English and Arabic)", () => {
  it("meets the reviewed benchmark: brand-mention precision and recall, exact cited domains, empty answers are failures not 'no mention'", () => {
    let tp = 0, fp = 0, fn = 0; const misses: string[] = [];
    for (const c of BENCH) {
      const e = extractAnswer(c.text, (c.cites ?? []).map((url) => ({ url })), c.aliases);
      if (c.text === "") { expect(e, c.id).toBeNull(); continue; }
      if (c.domains) expect(e!.citedDomains, c.id).toEqual([...c.domains].sort());
      if (e!.mentionsBrand && c.brand) tp++; else if (e!.mentionsBrand && !c.brand) { fp++; misses.push(`false positive: ${c.id}`); } else if (!e!.mentionsBrand && c.brand) { fn++; misses.push(`miss: ${c.id}`); }
    }
    const precision = tp / (tp + fp), recall = tp / (tp + fn);
    console.log(`extraction benchmark: n=${BENCH.length} precision=${precision.toFixed(3)} recall=${recall.toFixed(3)} ${misses.join("; ")}`);
    expect(precision).toBeGreaterThanOrEqual(MIN_PRECISION);
    expect(recall).toBeGreaterThanOrEqual(MIN_RECALL);
  });
});

gate("gate 6: AI integrity — stored answers", () => {
  let h: Harness, u: User, org: string, project: string, cohort: string, prompts: string[];
  beforeAll(async () => {
    h = await boot(); u = await h.signUp("ai"); org = await h.mkOrg(u, "AI"); project = await h.mkProject(u, org, "https://acme.ae/");
    cohort = (await h.http.post(`/api/projects/${project}/cohorts`).set(h.as(u, org)).send({ name: "core", lang: "en", region: "AE", prompts: ["best accounting software", "acme pricing"], aliases: [{ alias: "Acme" }] })).body.id;
    prompts = (await withTenant(org, (db) => db.query("SELECT id FROM prompts WHERE cohort_id = $1 ORDER BY text", [cohort]), h.pool)).rows.map((r: { id: string }) => r.id);
    const ins = (prompt: string, surface: string, method: string, status: string, mention: boolean) => withTenant(org, (db) => db.query(
      `INSERT INTO ai_answers (org_id, project_id, cohort_id, prompt_id, surface, method, status, cohort_version, observed_at, answer_text, citations, extraction)
       VALUES ($1,$2,$3,$4,$5,$6,$7,1,now(),$8,'[]',$9)`, [org, project, cohort, prompt, surface, method, status, status === "ok" ? "answer" : null, status === "ok" ? JSON.stringify({ mentions: mention ? ["acme"] : [], mentionsBrand: mention, citedDomains: [], extractor: "rules-v1" }) : null]), h.pool);
    await ins(prompts[0]!, "chatgpt", "ai_interface", "ok", true); await ins(prompts[1]!, "chatgpt", "ai_interface", "ok", true);
    await ins(prompts[0]!, "chatgpt", "ai_model_api", "ok", false); await ins(prompts[1]!, "chatgpt", "ai_model_api", "failed", false);
  });
  afterAll(async () => { await h.close(); });

  it("interface and model-API answers stay separate series; denominators and failed collections are visible", async () => {
    const m = (await h.http.get(`/api/cohorts/${cohort}/metrics`).set(h.as(u, org))).body;
    const iface = m.series.find((s: { method: string }) => s.method === "ai_interface"), api = m.series.find((s: { method: string }) => s.method === "ai_model_api");
    expect(m.series).toHaveLength(2);
    expect(iface.mentionRate).toMatchObject({ numerator: 2, denominator: 2 });
    expect(api.mentionRate).toMatchObject({ numerator: 0, denominator: 1 });                       // the failed answer is not in the denominator…
    expect(api.coverage).toMatchObject({ numerator: 1, denominator: 2 }); expect(api.coverage.failures).toMatchObject({ failed: 1 });   // …and the failure is visible
    expect(iface.info_class).toBe("observed");
  });

  it("every stored answer keeps its method, surface and cohort version; a failed answer cannot carry text; a new cohort version does not restate history", async () => {
    const rows = (await withTenant(org, (db) => db.query("SELECT method, surface, cohort_version, cohort_id FROM ai_answers WHERE project_id = $1", [project]), h.pool)).rows;
    expect(rows.every((r: { method: string; surface: string; cohort_version: number }) => r.method && r.surface && r.cohort_version === 1)).toBe(true);
    await expect(withTenant(org, (db) => db.query("INSERT INTO ai_answers (org_id, project_id, cohort_id, prompt_id, surface, method, status, cohort_version, observed_at, answer_text) VALUES ($1,$2,$3,$4,'gemini','ai_interface','failed',1,now(),'text')", [org, project, cohort, prompts[0]]), h.pool)).rejects.toThrow();
    const v2 = (await h.http.post(`/api/projects/${project}/cohorts`).set(h.as(u, org)).send({ name: "core", lang: "en", region: "AE", prompts: ["changed prompt"], aliases: [{ alias: "Acme" }] })).body;
    expect(v2.version).toBe(2);
    const old = (await h.http.get(`/api/cohorts/${cohort}/metrics`).set(h.as(u, org))).body;
    expect(old.cohort.version).toBe(1); expect(old.series.find((s: { method: string }) => s.method === "ai_interface").mentionRate.denominator).toBe(2);
  });

  it("an analyst correction overrides the generated extraction without deleting it", async () => {
    const ans = (await h.http.get(`/api/cohorts/${cohort}/answers`).set(h.as(u, org))).body.find((a: { method: string; status: string }) => a.method === "ai_model_api" && a.status === "ok");
    expect((await h.http.post(`/api/answers/${ans.id}/correct`).set(h.as(u, org)).send({ mentionsBrand: true })).status).toBe(201);
    const m = (await h.http.get(`/api/cohorts/${cohort}/metrics`).set(h.as(u, org))).body.series.find((s: { method: string }) => s.method === "ai_model_api");
    expect(m.mentionRate).toMatchObject({ numerator: 1, denominator: 1 });
    const row = (await withTenant(org, (db) => db.query("SELECT extraction, corrected FROM ai_answers WHERE id = $1", [ans.id]), h.pool)).rows[0];
    expect(row.extraction.mentionsBrand).toBe(false); expect(row.corrected.mentionsBrand).toBe(true);
  });
});
