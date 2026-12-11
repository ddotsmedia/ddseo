import { describe, it, expect, beforeAll, afterAll } from "vitest";
import request from "supertest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { withTenant } from "@ddseo/db";
import { createApp } from "./app.js";
import { IMPORT_MAX_ROWS, parseKeywordCsv } from "./keyword-import.js";
import type { CollectQueue, CrawlQueue, RankQueue } from "./queue.js";

const H = "keyword,volume,difficulty,cpc";

// Parser unit tests (no database).
describe("keyword CSV parser", () => {
  it("rejects a file without the required columns", () => {
    expect(() => parseKeywordCsv("keyword,volume,difficulty\nseo,100,20")).toThrow(/missing column\(s\): cpc/);
    expect(() => parseKeywordCsv("term,volume,difficulty,cpc\nseo,1,2,3")).toThrow(/missing column\(s\): keyword/);
  });
  it("rejects empty files and header-only files", () => {
    expect(() => parseKeywordCsv("")).toThrow(/empty/);
    expect(() => parseKeywordCsv(H + "\n")).toThrow(/no keyword rows/);
  });
  it("caps the file at 5,000 rows", () => {
    const row = (i: number) => `kw ${i},10,10,0.5`;
    const ok = [H, ...Array.from({ length: IMPORT_MAX_ROWS }, (_, i) => row(i))].join("\n");
    expect(parseKeywordCsv(ok).rows).toHaveLength(IMPORT_MAX_ROWS);
    const over = [H, ...Array.from({ length: IMPORT_MAX_ROWS + 1 }, (_, i) => row(i))].join("\n");
    expect(() => parseKeywordCsv(over)).toThrow(/at most 5,000 rows/);
  });
  it("refuses formula-prefixed text cells, but a minus on a number column is a sign (out of range, not a formula)", () => {
    const r = parseKeywordCsv([H, "=HYPERLINK(\"x\"),1,1,1", "+SUM(1),1,1,1", "-cmd,1,1,1", "@cmd,1,1,1", "good,-5,1,1", "fine,1,1,-0.5", "ok2,1,1,1"].join("\n"));
    expect(r.rows.map((x) => x.keyword)).toEqual(["ok2"]);
    expect(r.skipped.map((x) => x.reason)).toEqual(["formula", "formula", "formula", "formula", "out_of_range", "out_of_range"]);
  });
  it("strips a UTF-8 BOM and reads the header case-insensitively", () => {
    const r = parseKeywordCsv("﻿Keyword,Volume,DIFFICULTY,CPC\r\nseo dubai,1200,45,2.5\r\n");
    expect(r.rows).toEqual([{ keyword: "seo dubai", volume: 1200, difficulty: 45, cpc: 2.5, status: "ok" }]);
  });
  it("keeps Arabic keywords intact and normalises spacing", () => {
    const r = parseKeywordCsv(`${H}\n"  تحسين   محركات البحث ",880,38,1.2\n`);
    expect(r.rows[0]).toMatchObject({ keyword: "تحسين محركات البحث", volume: 880, difficulty: 38, cpc: 1.2 });
  });
  it("leaves missing numbers NULL (never 0) and marks rows with no metrics as no_data", () => {
    const r = parseKeywordCsv(`${H}\nalpha,,,\nbeta,0,,\ngamma,,,\n`);
    expect(r.rows).toEqual([
      { keyword: "alpha", volume: null, difficulty: null, cpc: null, status: "no_data" },
      { keyword: "beta", volume: 0, difficulty: null, cpc: null, status: "ok" },
      { keyword: "gamma", volume: null, difficulty: null, cpc: null, status: "no_data" },
    ]);
  });
  it("handles quoted commas, doubled quotes and embedded newlines", () => {
    const r = parseKeywordCsv(`${H}\n"best ""crm"", for teams",100,30,1.00\n`);
    expect(r.rows[0].keyword).toBe('best "crm", for teams');
  });
  it("skips duplicates (case-insensitive), bad numbers, out-of-range values, empty and too-long keywords, extra columns, with reasons", () => {
    const long = "x".repeat(201);
    const r = parseKeywordCsv([H, "SEO,1,1,1", "seo,2,2,2", "12.5x,1.5,1,1", "a,12.5,1,1", "b,1,101,1", ",1,1,1", `${long},1,1,1`, "c,1,1,-1", "d,1,1,1,extra"].join("\n"));
    expect(r.rows.map((x) => x.keyword)).toEqual(["SEO"]);
    expect(r.skipped.map((x) => x.reason)).toEqual(["duplicate", "bad_number", "bad_number", "out_of_range", "missing_keyword", "keyword_too_long", "out_of_range", "extra_columns"]);
  });
  it("refuses binary content", () => {
    expect(() => parseKeywordCsv("keyword,volume,difficulty,cpc\u0000\nx,1,1,1")).toThrow(/not a text CSV/);
  });
});

// Integration: HTTP + RLS, with the runtime DB role. Skipped without DATABASE_URL.
const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const ORIGIN = "http://localhost:3010";

d("api: CSV keyword import (tenant isolation, NULL metrics, limits)", () => {
  const pool = new pg.Pool({ connectionString: url });
  const rq: RankQueue = { async enqueue() {} };
  let app: Awaited<ReturnType<typeof createApp>>;
  let http: ReturnType<typeof request>;
  const signUp = async (l: string) => {
    const res = await http.post("/api/auth/sign-up/email").set("Origin", ORIGIN).send({ email: `${l}-${randomUUID()}@test.local`, password: "correct-horse-battery", name: l });
    return { cookie: (res.headers["set-cookie"] as unknown as string[]).map((c) => c.split(";")[0]).join("; ") };
  };
  const as = (u: { cookie: string }, org: string) => ({ Cookie: u.cookie, Origin: ORIGIN, "x-org-id": org });
  const CSV = { "content-type": "text/csv; charset=utf-8" };
  let A: { cookie: string }, B: { cookie: string }, orgA: string, orgB: string, projA: string, projB: string, importA: string;

  beforeAll(async () => {
    app = await createApp(pool, { queue: { async enqueue() {} } as CrawlQueue, collectQueue: { async enqueue() {} } as CollectQueue, rankQueue: rq });
    await app.init();
    http = request(app.getHttpServer());
    [A, B] = [await signUp("imp-a"), await signUp("imp-b")];
    orgA = (await http.post("/api/orgs").set({ Cookie: A.cookie, Origin: ORIGIN }).send({ name: "Imp A" })).body.id;
    orgB = (await http.post("/api/orgs").set({ Cookie: B.cookie, Origin: ORIGIN }).send({ name: "Imp B" })).body.id;
    projA = (await http.post("/api/projects").set(as(A, orgA)).send({ name: "a", rootUrl: "https://imp-a.test/" })).body.id;
    projB = (await http.post("/api/projects").set(as(B, orgB)).send({ name: "b", rootUrl: "https://imp-b.test/" })).body.id;
  });
  afterAll(async () => { await app.close(); await pool.end(); });

  it("imports a CSV: counts, skipped reasons, and NULL (not 0) for missing metrics", async () => {
    const body = [H, "seo dubai,1200,45,2.5", "تحسين محركات البحث,,,", "=evil,1,1,1", "seo dubai,5,5,5"].join("\n");
    const r = await http.post(`/api/projects/${projA}/keywords/import?filename=kw.csv`).set({ ...as(A, orgA), ...CSV }).send(body);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ imported: 2, skipped: 2, rowCount: 4, filename: "kw.csv" });
    expect(r.body.skippedRows.map((s: { reason: string }) => s.reason)).toEqual(["formula", "duplicate"]);
    importA = r.body.id;
    const rows = await withTenant(orgA, (db) => db.query("SELECT keyword, volume, difficulty, cpc, status, info_class, source, method FROM keyword_import_rows WHERE import_id = $1", [importA]), pool);
    expect(rows.rows).toHaveLength(2);
    expect(rows.rows.find((x) => x.keyword === "seo dubai")).toMatchObject({ volume: 1200, difficulty: 45, cpc: "2.5", status: "ok", info_class: "connected", source: "csv", method: "user_upload" });
    expect(rows.rows.find((x) => x.status === "no_data")).toMatchObject({ keyword: "تحسين محركات البحث", volume: null, difficulty: null, cpc: null });
  });

  it("lists imports with the imported count and deletes them (rows cascade)", async () => {
    const list = await http.get(`/api/projects/${projA}/keywords/imports`).set(as(A, orgA));
    expect(list.status).toBe(200);
    expect(list.body[0]).toMatchObject({ id: importA, imported: 2, row_count: 4, is_demo: false });
    expect((await http.delete(`/api/projects/${projA}/keywords/imports/${importA}`).set(as(A, orgA))).status).toBe(200);
    const left = await withTenant(orgA, (db) => db.query("SELECT count(*)::int AS n FROM keyword_import_rows WHERE import_id = $1", [importA]), pool);
    expect(left.rows[0].n).toBe(0);
  });

  it("rejects non-CSV bodies, bad headers and more than 5,000 rows", async () => {
    expect((await http.post(`/api/projects/${projA}/keywords/import`).set(as(A, orgA)).send({ keyword: "x" })).status).toBe(415);
    const bad = await http.post(`/api/projects/${projA}/keywords/import`).set({ ...as(A, orgA), ...CSV }).send("term,volume\nx,1");
    expect(bad.status).toBe(400);
    const many = [H, ...Array.from({ length: 5001 }, (_, i) => `kw ${i},1,1,1`)].join("\n");
    expect((await http.post(`/api/projects/${projA}/keywords/import`).set({ ...as(A, orgA), ...CSV }).send(many)).status).toBe(400);
  });

  it("org B cannot import into, list, or delete org A's project or imports (API and RLS)", async () => {
    const body = `${H}\nsecret,1,1,1`;
    const realA = await withTenant(orgA, (db) => db.query("INSERT INTO keyword_imports (org_id, project_id, status) VALUES ($1,$2,'ok') RETURNING id", [orgA, projA]), pool);
    expect((await http.post(`/api/projects/${projA}/keywords/import`).set({ ...as(B, orgB), ...CSV }).send(body)).status).toBe(404);
    expect((await http.get(`/api/projects/${projA}/keywords/imports`).set(as(B, orgB))).status).toBe(404);
    expect((await http.get(`/api/projects/${projB}/keywords/imports`).set(as(B, orgB))).body).toEqual([]);
    expect((await http.delete(`/api/projects/${projA}/keywords/imports/${realA.rows[0].id}`).set(as(B, orgB))).status).toBe(404);
    const mine = await http.post(`/api/projects/${projB}/keywords/import`).set({ ...as(B, orgB), ...CSV }).send(body);
    expect(mine.status).toBe(201);
    expect((await http.get(`/api/projects/${projB}/keywords/imports`).set(as(B, orgB))).body).toHaveLength(1);
    expect((await http.delete(`/api/projects/${projA}/keywords/imports/${mine.body.id}`).set(as(A, orgA))).status).toBe(404);
    // DB level: B's tenant context sees only B's import, never A's; a row cannot reference another tenant's import
    await withTenant(orgB, async (db) => {
      expect((await db.query("SELECT count(*)::int AS n FROM keyword_imports")).rows[0].n).toBe(1);
      expect((await db.query("SELECT count(*)::int AS n FROM keyword_imports WHERE id = $1", [realA.rows[0].id])).rows[0].n).toBe(0);
    }, pool);
    await expect(withTenant(orgB, (db) => db.query("INSERT INTO keyword_imports (org_id, project_id, status) VALUES ($1,$2,'ok')", [orgB, projA]), pool)).rejects.toThrow();
    await expect(withTenant(orgB, (db) => db.query("INSERT INTO keyword_import_rows (org_id, import_id, keyword, status) VALUES ($1,$2,'x','ok')", [orgB, realA.rows[0].id]), pool)).rejects.toThrow();
    expect((await http.delete(`/api/projects/${projB}/keywords/imports/${mine.body.id}`).set(as(B, orgB))).status).toBe(200);
  });
});
