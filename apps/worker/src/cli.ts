import { createOrganisation, withTenant, closePool } from "@ddseo/db";
import { RULESET_VERSION } from "@ddseo/audit-rules";
import { createProject, createCrawlRun } from "./repo.js";
import { runCrawlJob } from "./pipeline.js";
import { runOptionsFromEnv } from "./config.js";

/** Usage: node dist/cli.js audit <url> [--org "Name"] [--max-pages 200] [--max-depth 4] */
async function main() {
  const [cmd, url, ...rest] = process.argv.slice(2);
  const flag = (n: string, d: string) => { const i = rest.indexOf(`--${n}`); return i >= 0 ? rest[i + 1]! : d; };
  if (cmd !== "audit" || !url) { console.error('usage: audit <url> [--org "Name"] [--max-pages N] [--max-depth N]'); process.exit(2); }
  const orgId = await createOrganisation(flag("org", "Ddotsmedia"));
  const { projectId, runId } = await withTenant(orgId, async (db) => {
    const projectId = await createProject(db, orgId, new URL(url).host, url);
    const runId = await createCrawlRun(db, orgId, projectId, { ruleVersion: RULESET_VERSION, maxPages: Number(flag("max-pages", "200")), maxDepth: Number(flag("max-depth", "4")) });
    return { projectId, runId };
  });
  const r = await runCrawlJob(orgId, runId, runOptionsFromEnv());
  const rows = await withTenant(orgId, async (db) => (await db.query(
    "SELECT rule_id, severity, template_key, affected_count FROM findings WHERE project_id = $1 ORDER BY CASE severity WHEN 'critical' THEN 0 WHEN 'high' THEN 1 WHEN 'medium' THEN 2 ELSE 3 END, affected_count DESC", [projectId])).rows);
  console.log(JSON.stringify({ orgId, projectId, runId, ...r }));
  console.table(rows);
  await closePool();
}
main().catch(async (e) => { console.error(e); await closePool(); process.exit(1); });
