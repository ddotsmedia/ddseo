import { describe, it, expect, beforeAll, afterAll } from "vitest";
import pg from "pg";
import { createOrganisation, withTenant } from "@ddseo/db";
import type { AiAnswerProvider, ProviderResult, AiAnswer } from "@ddseo/providers";
import { collectAiAnswers } from "./ai.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const res = (status: ProviderResult<AiAnswer>["status"], data: AiAnswer | null, method: "ai_interface" | "ai_model_api"): ProviderResult<AiAnswer> =>
  ({ data, status, infoClass: "observed", source: "dataforseo", endpoint: method === "ai_interface" ? "llm_scraper" : "llm_responses", method, methodology: "t", observedAt: new Date(), costUnits: 1, costUsd: 0.001, chargeRef: null });

d("collectAiAnswers (stub provider)", () => {
  const pool = new pg.Pool({ connectionString: url });
  let org: string, cohort: string;
  beforeAll(async () => {
    org = await createOrganisation("AI Org", {}, pool);
    await withTenant(org, async (db) => {
      const p = (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'p','https://ddots.ae/') RETURNING id", [org])).rows[0].id;
      cohort = (await db.query("INSERT INTO prompt_cohorts (org_id, project_id, name, lang, region, collection_policy) VALUES ($1,$2,'core','en','AE','{}') RETURNING id", [org, p])).rows[0].id;
      for (const t of ["best seo agency dubai", "who does seo in uae"]) await db.query("INSERT INTO prompts (org_id, cohort_id, text, origin) VALUES ($1,$2,$3,'customer')", [org, cohort, t]);
      await db.query("INSERT INTO brand_aliases (org_id, cohort_id, alias, script) VALUES ($1,$2,'Ddotsmedia','latin'), ($1,$2,'دوتس ميديا','arabic')", [org, cohort]);
    }, pool);
  });
  afterAll(() => pool.end());

  it("stores answers per surface/method with generated extraction; failures and unextractable answers carry no value", async () => {
    const provider: AiAnswerProvider = {
      estimateUsd: (q) => q.length * 0.001,
      fetch: async (q) => q.method === "ai_model_api" ? res("failed", null, q.method)
        : q.prompt.startsWith("best") ? res("ok", { text: "Ddotsmedia is a strong pick.", citations: [{ url: "https://ddots.ae/x", domain: "ddots.ae" }], model: "m" }, q.method)
        : res("ok", { text: "   ", citations: [], model: "m" }, q.method),
    };
    const r = await collectAiAnswers(org, cohort, { provider, surfaces: [{ surface: "chatgpt", method: "ai_interface" }, { surface: "claude", method: "ai_model_api" }], pool });
    expect(r).toMatchObject({ planned: 4, collected: 1, failed: 3 });
    const rows = await withTenant(org, async (db) => (await db.query("SELECT surface, method, status, answer_text, extraction FROM ai_answers ORDER BY surface, status")).rows, pool);
    const ok = rows.find((x) => x.status === "ok")!;
    expect(ok.method).toBe("ai_interface");
    expect(ok.extraction).toMatchObject({ mentionsBrand: true, citedDomains: ["ddots.ae"], extractor: "rules-v1" });
    expect(rows.filter((x) => x.status !== "ok").every((x) => x.answer_text === null && x.extraction === null)).toBe(true);
  });
});
