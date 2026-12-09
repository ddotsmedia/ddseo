import { describe, it, expect, afterAll } from "vitest";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { createOrganisation, withTenant } from "@ddseo/db";
import { sweepExpiredWorkspaces } from "./retention.js";

const url = process.env.DATABASE_URL;
const d = url ? describe : describe.skip;
const DAY = 86_400_000;

d("expiry: notice, then deletion 30 days after expiry", () => {
  const pool = new pg.Pool({ connectionString: url }), ownerPool = new pg.Pool({ connectionString: process.env.DB_OWNER_URL });
  afterAll(async () => { await pool.end(); await ownerPool.end(); });
  const mk = async (daysSinceExpiry: number, o: { suspended?: boolean } = {}) => {
    const email = `ret-${randomUUID()}@test.local`;
    const user = (await pool.query("INSERT INTO users (email, name) VALUES ($1,'r') RETURNING id", [email])).rows[0].id;
    const org = await createOrganisation("Ret " + randomUUID().slice(0, 6), {}, pool);
    const deleted: string[] = [];
    await withTenant(org, async (db) => {
      await db.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'owner')", [org, user]);
      const p = (await db.query("INSERT INTO projects (org_id, name, root_url) VALUES ($1,'p','https://ret.test/') RETURNING id", [org])).rows[0].id;
      const run = (await db.query("INSERT INTO crawl_runs (org_id, project_id, rule_version, max_pages, max_depth, report_key) VALUES ($1,$2,'r1',10,2,'rep-key') RETURNING id", [org, p])).rows[0].id;
      await db.query("INSERT INTO findings (org_id, project_id, rule_id, rule_version, severity, template_key, detection_confidence, affected_count, first_seen_run, last_seen_run, evidence) VALUES ($1,$2,'x',1,'low','/',0.5,1,$3,$3,'{}')", [org, p, run]);
      const set = (await db.query("INSERT INTO keyword_sets (org_id, project_id, name) VALUES ($1,$2,'s') RETURNING id", [org, p])).rows[0].id;
      await db.query("INSERT INTO keywords (org_id, keyword_set_id, text, lang) VALUES ($1,$2,'k','en')", [org, set]);
      await db.query("INSERT INTO brand_facts (org_id, project_id, facts, updated_by) VALUES ($1,$2,'{}',$3)", [org, p, user]);
    }, pool);
    const lic = (await pool.query("INSERT INTO licences (key_hash, key_hint, status, redeemed_by, redeemed_org, redeemed_at, expires_at, org_name, suspended) VALUES ($1,'zzzz','redeemed',$2,$3, now() - interval '120 days', now() - make_interval(days => $4), 'Ret', $5) RETURNING id", [randomUUID(), user, org, daysSinceExpiry, !!o.suspended])).rows[0].id;
    void deleted;
    return { org, lic, email };
  };
  const rows = (org: string, table: string) => withTenant(org, async (db) => (await db.query(`SELECT count(*)::int n FROM ${table}`)).rows[0].n as number, pool);
  const store = () => { const gone: string[] = []; return { gone, s: { put: async () => {}, get: async () => null, delete: async (k: string) => { gone.push(k); } } }; };

  it("before day 25 nothing happens; day 26 sends one notice and keeps the data; day 31 deletes the data, keeps the shell and records it", async () => {
    const a = await mk(10), b = await mk(26), c = await mk(31), other = await mk(5);
    const sent: string[] = [], send = async (m: { kind: string; to: string }) => { sent.push(`${m.kind}:${m.to}`); return true; };
    const st = store();
    const r1 = await sweepExpiredWorkspaces(pool, { ownerPool, store: st.s, send });
    expect(r1.purged).toContain(c.org); expect(r1.purged).not.toContain(a.org); expect(r1.purged).not.toContain(b.org); expect(r1.purged).not.toContain(other.org);
    expect(sent).toContain(`deletion_notice:${b.email}`); expect(sent).toContain(`purged:${c.email}`); expect(sent.filter((s) => s.startsWith("deletion_notice") && s.endsWith(a.email))).toHaveLength(0);
    for (const t of ["projects", "crawl_runs", "findings", "keywords", "keyword_sets", "brand_facts"]) { expect(await rows(c.org, t), `${t} purged`).toBe(0); expect(await rows(b.org, t), `${t} kept`).toBe(1); expect(await rows(a.org, t)).toBe(1); }
    expect(st.gone).toContain("rep-key");                                                           // stored files are removed too
    expect(await rows(c.org, "memberships")).toBe(1);                                               // who belonged stays
    expect((await withTenant(c.org, async (db) => (await db.query("SELECT action FROM audit_events WHERE action = 'workspace.purged'")).rows.length, pool))).toBe(1);
    expect((await pool.query("SELECT purged_at FROM licences WHERE id = $1", [c.lic])).rows[0].purged_at).not.toBeNull();
    // idempotent: a second sweep neither re-notifies nor re-purges
    const r2 = await sweepExpiredWorkspaces(pool, { ownerPool, store: st.s, send });
    expect(r2.purged).not.toContain(c.org); expect(sent.filter((s) => s === `deletion_notice:${b.email}`)).toHaveLength(1);
  });

  it("a renewal (extended expiry) or a suspension stops the deletion", async () => {
    const renewed = await mk(40), held = await mk(40, { suspended: true });
    await pool.query("UPDATE licences SET expires_at = now() + interval '30 days' WHERE id = $1", [renewed.lic]);
    const r = await sweepExpiredWorkspaces(pool, { ownerPool, send: async () => true });
    const noOwner = await sweepExpiredWorkspaces(pool, { send: async () => true });
    expect(noOwner.purged).toEqual([]);                                                              // without the owner role nothing is ever deleted
    expect(r.purged).not.toContain(renewed.org); expect(r.purged).not.toContain(held.org);
    expect(await rows(renewed.org, "projects")).toBe(1); expect(await rows(held.org, "projects")).toBe(1);
    void DAY;
  });
});
