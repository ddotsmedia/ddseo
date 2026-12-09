import pg from "pg";
import { startFixtureSite } from "@ddseo/crawler/testing";
import { RULESET_VERSION } from "@ddseo/audit-rules";
import { createOrganisation, withTenant, closePool } from "@ddseo/db";
import { createProject, createCrawlRun } from "./repo.js";
import { runCrawlJob } from "./pipeline.js";

/**
 * Idempotent local demo seed (all rows is_demo). `data`: org + project + one completed crawl of the in-process
 * fixture site + actions. `member <email>`: owner membership for an existing user.
 * Lookups use SEED_ADMIN_URL (superuser) because tenant tables are FORCE RLS. Local dev only.
 */
const ORG = "DDSEO Demo";
const admin = new pg.Client({ connectionString: process.env.SEED_ADMIN_URL ?? "postgres://postgres:devsuper@localhost:5440/ddseo" });

async function data() {
  if ((await admin.query("SELECT 1 FROM organisations WHERE name = $1 AND is_demo", [ORG])).rowCount) return console.log("seed: demo data present");
  const site = await startFixtureSite();
  try {
    const orgId = await createOrganisation(ORG, { isDemo: true });
    // Loopback is allowed only here: the target is the in-process fixture server, never a user-supplied URL.
    const { runId } = await withTenant(orgId, async (db) => {
      const projectId = await createProject(db, orgId, "Fixture site (sample)", site.origin + "/", true);
      return { runId: await createCrawlRun(db, orgId, projectId, { ruleVersion: RULESET_VERSION, maxPages: 60, maxDepth: 3 }) };
    });
    const r = await runCrawlJob(orgId, runId, { guard: { allowLoopbackForTesting: true } });
    await withTenant(orgId, async (db) => {
      const fs = (await db.query("SELECT f.id, f.project_id, f.severity, r.title FROM (SELECT id, project_id, severity, evidence->>'title' AS title FROM findings ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 ELSE 2 END LIMIT 5) r JOIN findings f ON f.id = r.id")).rows;
      for (const f of fs) {
        await db.query(
          "INSERT INTO actions (org_id, project_id, finding_id, title, effort, priority_components, priority_score) VALUES ($1,$2,$3,$4,'S',$5,60)",
          [orgId, f.project_id, f.id, `Fix: ${f.title ?? "finding"}`, JSON.stringify({ sample: true })]);
        await db.query("UPDATE findings SET state = 'in_action' WHERE id = $1 AND state = 'open'", [f.id]);
      }
    });
    console.log("seed: done", r);
  } finally { await site.close(); }
}

async function member(email: string) {
  const org = (await admin.query("SELECT id FROM organisations WHERE name = $1 AND is_demo", [ORG])).rows[0];
  const user = (await admin.query("SELECT id FROM users WHERE email = $1", [email])).rows[0];
  if (!org || !user) throw new Error("demo org or user missing");
  await admin.query("INSERT INTO memberships (org_id, user_id, role) VALUES ($1,$2,'owner') ON CONFLICT (org_id, user_id) DO NOTHING", [org.id, user.id]);
  console.log("seed: membership ok");
}

await admin.connect();
try {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "member") await member(arg!); else await data();
} finally { await admin.end(); await closePool(); }
