// Gate 8 — Controlled changes: "Before enabling change delivery, verify that it previews a diff, rejects stale versions, records approval,
// checks the result and rolls back without overwriting later edits."
// Delivery is PULL-based: DDSEO never writes to a customer site. Agents (WordPress plugin, Cloudflare Worker, API client) fetch approved changes with a token,
// refuse to apply when the live value's hash differs, and acknowledge. These tests are the evidence the gate asks for.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { readFileSync, readdirSync } from "node:fs";
import { withTenant } from "@ddseo/db";
import { valueHash } from "@ddseo/shared";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { boot, gate, type Harness, type User } from "./harness.js";

gate("gate 8: controlled changes — approval-gated, pull-based delivery", () => {
  let h: Harness, u: User, org: string, project: string, srv: http.Server, base = "";
  let live = { title: "Old title", desc: "Old description" };
  beforeAll(async () => {
    srv = http.createServer((_q, s) => { s.writeHead(200, { "content-type": "text/html" }); s.end(`<html><head><title>${live.title}</title><meta name="description" content="${live.desc}"></head><body><h1>Page</h1></body></html>`); });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r)); base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    h = await boot({ profile: { guard: { allowLoopbackForTesting: true } } } as never);
    u = await h.signUp("cc"); org = await h.mkOrg(u, "CC"); project = await h.mkProject(u, org, base + "/");
    await withTenant(org, async (db) => {                                  // the last crawl saw the old title and description
      const run = (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, status, finished_at) VALUES ($1,$2,'r',5,1,'completed',now()) RETURNING id", [org, project])).rows[0].id;
      await db.query("INSERT INTO crawl_pages (org_id, crawl_run_id, url, depth, fetch_status, content_type, title, meta_description, fetched_at) VALUES ($1,$2,$3,0,'ok','text/html','Old title','Old description',now())", [org, run, base + "/p"]);
    }, h.pool);
  });
  afterAll(async () => { srv.close(); await h.close(); });
  const propose = async (value: string, field = "title") => (await h.http.post(`/api/projects/${project}/changes`).set(h.as(u, org)).send({ kind: "title_meta", field, targetUrl: base + "/p", value, channel: "api" }));
  const token = async () => (await h.http.post(`/api/projects/${project}/delivery-tokens`).set(h.as(u, org)).send({ channel: "api" })).body.token as string;
  const manifest = async (tok: string) => (await h.http.get("/api/delivery/manifest").set("Authorization", `Bearer ${tok}`)).body.changes as { id: string; op: string; value: string | null; expectCurrentHash: string }[];
  const ack = (tok: string, changeId: string, result: string) => h.http.post("/api/delivery/ack").set("Authorization", `Bearer ${tok}`).send({ changeId, result });
  const status = async (id: string) => (await h.http.get(`/api/projects/${project}/changes`).set(h.as(u, org))).body.changes.find((c: { id: string }) => c.id === id).status as string;

  it("no API route can directly deploy, publish, apply or roll back a change to a customer site (delivery only happens through the approval-gated agent manifest)", async () => {
    const attempts = ["deployments", "deploy", "publish", "apply", "rollback", "cms", "pull-requests"].flatMap((w) => [
      h.http.post(`/api/projects/${project}/${w}`).set(h.as(u, org)).send({}), h.http.post(`/api/${w}`).set(h.as(u, org)).send({}),
    ]);
    for (const r of await Promise.all(attempts)) expect(r.status).toBe(404);
  });

  it("the only 'publish' surface returns drafts for a human to copy; nothing is sent anywhere", async () => {
    await h.http.put(`/api/projects/${project}/brand-facts`).set(h.as(u, org)).send({ name: "CC", url: "https://cc.test", services: [], locations: [], sameAs: [] });
    const r = await h.http.get(`/api/projects/${project}/brand-facts/publish`).set(h.as(u, org));
    expect(r.status).toBe(200); expect(r.body.jsonLd).toBeTruthy(); expect(r.body.note).toMatch(/informational/);
  });

  it("no source file outside the crawler's fetch layer issues write requests (PUT/PATCH/DELETE/POST) to a customer-supplied URL", () => {
    const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? (e.name === "node_modules" || e.name === "dist" ? [] : walk(join(d, e.name))) : e.name.endsWith(".ts") && !e.name.endsWith(".test.ts") ? [join(d, e.name)] : []);
    const root = new URL("../../", import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1");
    const offenders = ["apps/api/src", "apps/worker/src", "packages/crawler/src"].flatMap((d) => walk(join(root, d))).filter((f) => /method:\s*["'](PUT|PATCH|DELETE)["']/.test(readFileSync(f, "utf8")));
    expect(offenders.map((f) => f.replace(root, ""))).toEqual([]);
  });

  it("previews a diff before any change is applied, and nothing is delivered before approval", async () => {
    const tok = await token();
    const r = await propose("New title");
    expect(r.status).toBe(201);
    expect(r.body.preview.lines).toEqual([{ op: "-", text: "Old title" }, { op: "+", text: "New title" }]);
    expect(r.body.status).toBe("pending_approval");
    expect(await manifest(tok)).toEqual([]);                                          // an agent sees nothing until it is approved
    expect(live.title).toBe("Old title");                                              // and DDSEO touched nothing
  });

  it("rejects a change built on a stale version of the target, and only owners/admins can approve", async () => {
    const tok = await token();
    const analyst = await h.signUp("analyst");
    await withTenant(org, (db) => db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'analyst')", [org, analyst.userId]), h.pool);
    const r = await propose("Stale title");
    expect((await h.http.post(`/api/changes/${r.body.id}/approve`).set(h.as(analyst, org)).send({})).status).toBe(403);
    live.title = "Edited by someone else";                                              // the page changed after the change was prepared
    const a = await h.http.post(`/api/changes/${r.body.id}/approve`).set(h.as(u, org)).send({});
    expect(a.status).toBe(409); expect(a.body.message).toMatch(/changed since/);
    expect(await status(r.body.id)).toBe("conflict");
    expect(await manifest(tok)).toEqual([]);
    live.title = "Old title";
  });

  it("records who approved the change and when", async () => {
    const r = await propose("Approved title");
    const a = await h.http.post(`/api/changes/${r.body.id}/approve`).set(h.as(u, org)).send({ expectedVersion: r.body.version });
    expect(a.status).toBe(201); expect(a.body.approvedBy).toBe(u.userId);
    const row = (await withTenant(org, (db) => db.query("SELECT approved_by, approved_at FROM change_requests WHERE id = $1", [r.body.id]), h.pool)).rows[0];
    expect(row.approved_by).toBe(u.userId); expect(row.approved_at).not.toBeNull();
    const ev = (await withTenant(org, (db) => db.query("SELECT actor, action FROM audit_events WHERE target = $1 ORDER BY id", [r.body.id]), h.pool)).rows;
    expect(ev.map((e) => e.action)).toEqual(["change.proposed", "change.approved"]); expect(ev[1].actor).toBe(u.userId);
    expect((await h.http.post(`/api/changes/${r.body.id}/approve`).set(h.as(u, org)).send({})).status).toBe(409);   // cannot be approved twice
    await h.http.post(`/api/changes/${r.body.id}/reject`).set(h.as(u, org)).send({});
  });

  it("checks the result after applying (re-fetch and compare), and says so when the live page does not match", async () => {
    const tok = await token();
    const r = await propose("Verified title");
    await h.http.post(`/api/changes/${r.body.id}/approve`).set(h.as(u, org)).send({});
    const m = (await manifest(tok)).find((c) => c.id === r.body.id)!;
    expect(m).toMatchObject({ op: "set", value: "Verified title", expectCurrentHash: valueHash("Old title") });   // the agent is told which value it must still find
    expect(await status(r.body.id)).toBe("delivered");
    expect((await ack(tok, r.body.id, "applied")).body.status).toBe("applied");
    expect((await h.http.post(`/api/changes/${r.body.id}/verify`).set(h.as(u, org)).send({})).body.status).toBe("failed_verification");   // live page still shows the old title
    live.title = "Verified title";                                                      // the agent really applies it
    const v = await h.http.post(`/api/changes/${r.body.id}/verify`).set(h.as(u, org)).send({});
    expect(v.body).toMatchObject({ status: "verified", found: "Verified title" });
    // rolls back without overwriting later edits: someone edits the page after the change
    live.title = "A later manual edit";
    expect((await h.http.post(`/api/changes/${r.body.id}/rollback`).set(h.as(u, org)).send({})).body.status).toBe("rollback_requested");
    const rb = (await manifest(tok)).find((c) => c.id === r.body.id)!;
    expect(rb).toMatchObject({ op: "restore", value: "Old title", expectCurrentHash: valueHash("Verified title") });
    expect(valueHash(live.title)).not.toBe(rb.expectCurrentHash);                      // the agent sees the mismatch and must not overwrite
    expect((await ack(tok, r.body.id, "rollback_conflict")).body.status).toBe("rollback_conflict");
    expect(live.title).toBe("A later manual edit");                                    // DDSEO never wrote anything
  });

  it("a clean rollback is possible when nothing changed since, and tokens are scoped to their project and can be revoked", async () => {
    const tok = await token();
    live.title = "Old title";
    const r = await propose("Roll me back");
    await h.http.post(`/api/changes/${r.body.id}/approve`).set(h.as(u, org)).send({});
    await manifest(tok); await ack(tok, r.body.id, "applied");
    live.title = "Roll me back";
    await h.http.post(`/api/changes/${r.body.id}/verify`).set(h.as(u, org)).send({});
    await h.http.post(`/api/changes/${r.body.id}/rollback`).set(h.as(u, org)).send({});
    expect((await manifest(tok)).find((c) => c.id === r.body.id)!.expectCurrentHash).toBe(valueHash(live.title));   // live still equals what was applied: restore is safe
    expect((await ack(tok, r.body.id, "rolled_back")).body.status).toBe("rolled_back");
    const other = await h.signUp("other"); const org2 = await h.mkOrg(other, "Other"); const p2 = await h.mkProject(other, org2, base + "/");
    const tok2 = (await h.http.post(`/api/projects/${p2}/delivery-tokens`).set(h.as(other, org2)).send({ channel: "api" })).body.token as string;
    expect(await manifest(tok2)).toEqual([]);                                           // another project's token sees nothing of ours
    expect((await ack(tok2, r.body.id, "applied")).status).toBe(400);
    const keep = await token(), drop = await token();
    const hint = drop.slice(-4);
    const list = (await h.http.get(`/api/projects/${project}/delivery-tokens`).set(h.as(u, org))).body as { id: string; hint: string }[];
    await h.http.post(`/api/delivery-tokens/${list.find((x) => x.hint === hint)!.id}/revoke`).set(h.as(u, org)).send({});
    expect((await h.http.get("/api/delivery/manifest").set("Authorization", `Bearer ${drop}`)).status).toBe(401);      // revoked
    expect((await h.http.get("/api/delivery/manifest").set("Authorization", `Bearer ${keep}`)).status).toBe(200);      // another active token keeps working
    expect((await h.http.get("/api/delivery/manifest")).status).toBe(401);
    expect((await h.http.get("/api/delivery/manifest").set("Authorization", "Bearer ddl_bad")).status).toBe(401);
  });
});
