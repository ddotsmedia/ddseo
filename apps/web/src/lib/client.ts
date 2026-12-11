"use client";
/** Browser-side calls go through the same-origin /api proxy so the session cookie is sent. */
export async function post(path: string, orgId: string, body?: unknown): Promise<{ ok: boolean; status: number; data?: any; error?: string }> {
  try {
    const res = await fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json", "x-org-id": orgId }, body: JSON.stringify(body ?? {}) });
    const data = await res.json().catch(() => undefined);
    return { ok: res.ok, status: res.status, data, error: res.ok ? undefined : describeError(res.status, data) };
  } catch (e) {
    return { ok: false, status: 0, error: "Could not reach the server. Try again shortly." };
  }
}

/** The API's own message (Nest sends { message: string | string[] }), prefixed with the HTTP status. */
export function describeError(status: number, data: any): string {
  const m = data?.message;
  const text = Array.isArray(m) ? m.join("; ") : typeof m === "string" ? m : data?.error ?? "no details";
  const hint = status === 401 ? " Sign in again." : status === 403 ? " You are not a member of this organisation, or your role cannot do this." : status === 0 || status >= 500 ? " Try again shortly." : "";
  return `${text}${hint}`;
}
export async function get(path: string, orgId?: string): Promise<any> {
  const res = await fetch(path, { credentials: "include", headers: orgId ? { "x-org-id": orgId } : {}, cache: "no-store" });
  return res.ok ? res.json() : null;
}
export function setCtx(org: string, project: string) {
  document.cookie = `ddseo_ctx=${org}:${project}; path=/; max-age=31536000; samesite=lax`;
}
export async function put(path: string, orgId: string, body?: unknown): Promise<{ ok: boolean; status: number; data?: any; error?: string }> {
  try {
    const res = await fetch(path, { method: "PUT", credentials: "include", headers: { "content-type": "application/json", "x-org-id": orgId }, body: JSON.stringify(body ?? {}) });
    const data = await res.json().catch(() => undefined);
    return { ok: res.ok, status: res.status, data, error: res.ok ? undefined : describeError(res.status, data) };
  } catch { return { ok: false, status: 0, error: "Could not reach the server. Try again shortly." }; }
}
export async function del(path: string, orgId: string): Promise<{ ok: boolean; status: number; data?: any }> {
  try {
    const res = await fetch(path, { method: "DELETE", credentials: "include", headers: { "x-org-id": orgId } });
    return { ok: res.ok, status: res.status, data: await res.json().catch(() => undefined) };
  } catch { return { ok: false, status: 0 }; }
}
export async function patch(path: string, orgId: string, body?: unknown): Promise<{ ok: boolean; status: number; data?: any; error?: string }> {
  try {
    const res = await fetch(path, { method: "PATCH", credentials: "include", headers: { "content-type": "application/json", "x-org-id": orgId }, body: JSON.stringify(body ?? {}) });
    const data = await res.json().catch(() => undefined);
    return { ok: res.ok, status: res.status, data, error: res.ok ? undefined : describeError(res.status, data) };
  } catch { return { ok: false, status: 0, error: "Could not reach the server. Try again shortly." }; }
}
