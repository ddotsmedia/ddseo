import { cookies, headers } from "next/headers";
import { cache } from "react";
// Server-side client for @ddseo/api. Forwards the browser's session cookie; tenant scope is sent as x-org-id and checked by the API.
const API_URL = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";
export const CTX_COOKIE = "ddseo_ctx"; // "<orgId>:<projectId>"

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number };

export async function apiGet<T>(path: string, orgId?: string): Promise<ApiResult<T>> {
  try {
    const cookie = (await cookies()).getAll().map((c) => `${c.name}=${c.value}`).join("; ");
    const fwd = (await headers()).get("x-forwarded-host") ?? (await headers()).get("host");
    const res = await fetch(`${API_URL}${path}`, {
      cache: "no-store",
      headers: { ...(fwd ? { "x-forwarded-host": fwd } : {}), ...(orgId ? { "x-org-id": orgId } : {}), ...(cookie ? { cookie } : {}) },
    });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, status: 503 };
  }
}

export type Project = { id: string; name: string; root_url: string; domain: string; is_demo: boolean };

/** Active projects of an org, memoised per request (Shell and pages both need them). */
export const getProjects = cache((org: string) => apiGet<Project[]>("/api/projects", org));

/** Selected org/project: URL params, else the cookie, else the first org/project of the signed-in user. */
export async function resolveCtx(sp: { org?: string; project?: string } = {}): Promise<{ org?: string; project?: string }> {
  if (sp.org && sp.project) return sp;
  const [co, cp] = ((await cookies()).get(CTX_COOKIE)?.value ?? "").split(":");
  let org = sp.org ?? co;
  if (!org) {
    const orgs = await apiGet<{ id: string }[]>("/api/orgs");
    org = orgs.ok ? orgs.data[0]?.id : undefined;
  }
  if (!org) return {};
  // The remembered project may have been archived: fall back to the first active one.
  const projects = await getProjects(org);
  const wanted = sp.project ?? cp;
  const valid = projects.ok && projects.data.some((p) => p.id === wanted);
  return { org, project: valid ? wanted : projects.ok ? projects.data[0]?.id : wanted };
}
