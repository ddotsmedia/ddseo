import { cookies } from "next/headers";
// Server-side client for @ddseo/api. Forwards the browser's session cookie; tenant scope is sent as x-org-id and checked by the API.
const API_URL = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";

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

/** org/project from the URL, else the first org/project of the signed-in user. */
export async function resolveCtx(sp: { org?: string; project?: string }): Promise<{ org?: string; project?: string }> {
  if (sp.org && sp.project) return sp;
  const orgs = await apiGet<{ id: string }[]>("/api/orgs");
  const org = sp.org ?? (orgs.ok ? orgs.data[0]?.id : undefined);
  if (!org) return {};
  const projects = await apiGet<{ id: string }[]>("/api/projects", org);
  return { org, project: sp.project ?? (projects.ok ? projects.data[0]?.id : undefined) };
}
