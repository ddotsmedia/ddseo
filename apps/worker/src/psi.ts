import { parsePsi, type PsiPage } from "@ddseo/shared";
import { storeTaskObservation, type TaskHandler } from "./tasks.js";

/** Injected so tests and keyless environments never touch the network. */
export type PsiFetch = (url: string, strategy: "mobile" | "desktop") => Promise<unknown | null>;
export interface PsiDeps { apiKey?: string; fetchPsi?: PsiFetch; maxPages?: number }

const ENDPOINT = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
/** Real PageSpeed Insights call (lab + audits). Returns null on any error: the page is recorded as "unavailable", never as zeros. */
export const livePsiFetch = (apiKey: string, fetchFn: typeof fetch = fetch): PsiFetch => async (url, strategy) => {
  try {
    const r = await fetchFn(`${ENDPOINT}?url=${encodeURIComponent(url)}&strategy=${strategy}&category=performance&key=${encodeURIComponent(apiKey)}`, { signal: AbortSignal.timeout(60_000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
};

/**
 * Task "psi_collect": stores real PSI results (subject_type psi_page) for the project's root page and its top crawled pages (default 5).
 * Inert without PAGESPEED_API_KEY (nothing is stored, the Fixes page keeps showing the labelled sample).
 */
export const psiTask = (deps: PsiDeps = {}): TaskHandler => async (ctx) => {
  const key = deps.apiKey ?? process.env.PAGESPEED_API_KEY;
  const fetchPsi = deps.fetchPsi ?? (key ? livePsiFetch(key) : null);
  if (!fetchPsi) return { status: "needs_key" };
  const max = deps.maxPages ?? 5;
  const urls = await ctx.tx(async (db) => {
    const root = (await db.query<{ root_url: string }>("SELECT root_url FROM projects WHERE id = $1 AND archived_at IS NULL", [ctx.projectId])).rows[0]?.root_url;
    if (!root) return [] as string[];
    const run = (await db.query<{ id: string }>("SELECT id FROM crawl_runs WHERE project_id = $1 AND status = 'completed' ORDER BY created_at DESC LIMIT 1", [ctx.projectId])).rows[0]?.id;
    const pages = run ? (await db.query<{ url: string }>("SELECT url FROM crawl_pages WHERE crawl_run_id = $1 AND status_code = 200 AND fetch_status = 'ok' ORDER BY depth, url LIMIT $2", [run, max])).rows.map((r) => r.url) : [];
    return [...new Set([root, ...pages])].slice(0, max);
  });
  let ok = 0, failed = 0;
  for (const url of urls) {
    const page: PsiPage | null = parsePsi(await fetchPsi(url, "mobile"), "mobile");
    if (page) { page.url = url; await ctx.tx((db) => storeTaskObservation(db, ctx.orgId, ctx.projectId, "psi_page", url, "ok", page, { source: "pagespeed", infoClass: "observed", method: "connector_api" })); ok++; }
    else { await ctx.tx((db) => storeTaskObservation(db, ctx.orgId, ctx.projectId, "psi_page", url, "unavailable", null, { source: "pagespeed", infoClass: "observed", method: "connector_api" })); failed++; }
  }
  return { status: "ok", ok, failed };
};
