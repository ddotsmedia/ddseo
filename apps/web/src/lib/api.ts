// Server-side client for @ddseo/api. Tenant scope is sent as x-org-id; the API checks membership.
const API_URL = process.env.API_INTERNAL_URL ?? "http://127.0.0.1:3001";

export type ApiResult<T> = { ok: true; data: T } | { ok: false; status: number };

export async function apiGet<T>(path: string, orgId?: string): Promise<ApiResult<T>> {
  try {
    const res = await fetch(`${API_URL}${path}`, {
      cache: "no-store",
      headers: orgId ? { "x-org-id": orgId } : {},
    });
    if (!res.ok) return { ok: false, status: res.status };
    return { ok: true, data: (await res.json()) as T };
  } catch {
    return { ok: false, status: 503 };
  }
}
