"use client";
/** Browser-side calls go through the same-origin /api proxy so the session cookie is sent. */
export async function post(path: string, orgId: string, body?: unknown): Promise<{ ok: boolean; data?: any }> {
  const res = await fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json", "x-org-id": orgId }, body: JSON.stringify(body ?? {}) });
  return { ok: res.ok, data: await res.json().catch(() => undefined) };
}
export async function get(path: string, orgId?: string): Promise<any> {
  const res = await fetch(path, { credentials: "include", headers: orgId ? { "x-org-id": orgId } : {}, cache: "no-store" });
  return res.ok ? res.json() : null;
}
export function setCtx(org: string, project: string) {
  document.cookie = `ddseo_ctx=${org}:${project}; path=/; max-age=31536000; samesite=lax`;
}
