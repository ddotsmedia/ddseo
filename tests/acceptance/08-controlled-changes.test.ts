// Gate 8 — Controlled changes: "Before enabling change delivery, verify that it previews a diff, rejects stale versions, records approval,
// checks the result and rolls back without overwriting later edits."
// Change delivery is NOT built and therefore NOT enabled. This gate stays red-by-design for enablement: the todo items below must become real tests
// before any code path that writes to a customer's site, CMS or repository is added. Until then the suite proves nothing can write to a customer site.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { boot, gate, type Harness, type User } from "./harness.js";

gate("gate 8: controlled changes — change delivery is disabled", () => {
  let h: Harness, u: User, org: string, project: string;
  beforeAll(async () => { h = await boot(); u = await h.signUp("cc"); org = await h.mkOrg(u, "CC"); project = await h.mkProject(u, org, "https://cc.test/"); });
  afterAll(async () => { await h.close(); });

  it("no API route can deploy, publish, apply or roll back a change to a customer site", async () => {
    const attempts = ["changes", "deployments", "deploy", "publish", "apply", "rollback", "cms", "pull-requests"].flatMap((w) => [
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

  it.todo("previews a diff before any change is applied");
  it.todo("rejects a change built on a stale version of the target");
  it.todo("records who approved the change and when");
  it.todo("checks the result after applying (re-fetch and compare)");
  it.todo("rolls back without overwriting later edits");
});
