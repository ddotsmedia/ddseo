/** Browser-side admin call. Always same-origin (/api proxy) so the session cookie travels; returns the API's own message on failure. */
export async function adminCall(path: string, method: string, body?: unknown): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const res = await fetch(path, { method, credentials: "include", headers: { "content-type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });
    const data = await res.json().catch(() => undefined);
    if (res.ok) return { ok: true, data };
    const m = data?.message;
    return { ok: false, data, error: Array.isArray(m) ? m.join("; ") : typeof m === "string" ? m : `Error ${res.status}` };
  } catch { return { ok: false, error: "Could not reach the server. Try again shortly." }; }
}
