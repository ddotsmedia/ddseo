"use client";
/** Public (no login) API calls. Errors are friendly text; no status codes shown. */
export async function pub(path: string, body?: unknown, method: "POST" | "GET" = "POST"): Promise<{ ok: boolean; data?: any; error?: string }> {
  try {
    const res = await fetch(path, { method, headers: { "content-type": "application/json" }, body: method === "POST" ? JSON.stringify(body ?? {}) : undefined, cache: "no-store" });
    const data = await res.json().catch(() => undefined);
    if (res.ok) return { ok: true, data };
    const m = data?.message;
    const text = Array.isArray(m) ? m.join("; ") : typeof m === "string" ? m : "Something went wrong. Please try again.";
    return { ok: false, data, error: data?.retryAfterSec ? `${text} (try again in ${Math.ceil(data.retryAfterSec / 60)} min)` : text };
  } catch { return { ok: false, error: "Could not reach the server. Try again shortly." }; }
}
