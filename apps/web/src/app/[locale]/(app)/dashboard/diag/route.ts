import { apiGet, API_TIMEOUT_MS } from "@/lib/api";

/**
 * Signed-in self-check of what the SERVER sees when it renders your pages (orgs, projects, account status): HTTP status and time only,
 * never data. Opened in a browser as /dashboard/diag. A page that looks empty but works through the browser API usually shows up here as 503/401.
 */
export const dynamic = "force-dynamic";
export async function GET() {
  const t0 = Date.now();
  const orgs = await apiGet<{ id: string }[]>("/api/orgs");
  const org = orgs.ok ? orgs.data[0]?.id : undefined;
  const [projects, status] = await Promise.all([org ? apiGet<unknown[]>("/api/projects", org) : Promise.resolve(null), apiGet<unknown>("/api/account/status")]);
  const row = (r: { ok: boolean; status?: number; data?: unknown } | null) => (r === null ? "skipped (no org)" : r.ok ? { ok: true, count: Array.isArray(r.data) ? r.data.length : undefined } : { ok: false, status: r.status });
  return Response.json({ timeoutMs: API_TIMEOUT_MS, ms: Date.now() - t0, orgs: row(orgs), projects: row(projects), accountStatus: row(status) }, { headers: { "cache-control": "no-store" } });
}
