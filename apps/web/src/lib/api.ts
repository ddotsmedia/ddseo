import { cookies } from "next/headers";
// Server-side client for @ddseo/api. Forwards the browser's session cookie; tenant scope is sent as x-org-id and checked by the API.
const API_URL = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";
export const CTX_COOKIE = "ddseo_ctx"; // "<orgId>:<projectId>"

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number };

export async function apiGet<T>(path: string, orgId?: string): Promise<ApiResult<T>> {
  try {
    const cookie = (await cookies()).getAll().map((c) => `${c.name}=${c.value}`).join("; ");
    const res = await fetch(`${API_URL}${path}`, {
      cache: "no-store",
      headers: { ...(orgId ? { "x-org-id": orgId } : {}), ...(cookie ? { cookie } : {}) },
    });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, status: 503 };
  }
}

export type Project = { id: string; name: string; root_url: string; is_demo: boolean };

/** Selected org/project: URL params, else the cookie, else the first org/project of the signed-in user. */
export async function resolveCtx(sp: { org?: string; project?: string } = {}): Promise<{ org?: string; project?: string }> {
  if (sp.org && sp.project) return sp;
  const [co, cp] = ((await cookies()).get(CTX_COOKIE)?.value ?? "").split(":");
  if (co && cp) return { org: co, project: cp };
  const orgs = await apiGet<{ id: string }[]>("/api/orgs");
  const org = sp.org ?? (orgs.ok ? orgs.data[0]?.id : undefined);
  if (!org) return {};
  const projects = await apiGet<Project[]>("/api/projects", org);
  return { org, project: sp.project ?? (projects.ok ? projects.data[0]?.id : undefined) };
}
