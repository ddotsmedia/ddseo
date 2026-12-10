"use client";
import { useEffect } from "react";

/** After a deploy, an old open tab asks for JS chunks that no longer exist. Reload once (guarded) so links work again instead of staying dead. */
export function isChunkError(x: unknown): boolean {
  const m = String((x as { message?: string; name?: string })?.name ?? "") + " " + String((x as { message?: string })?.message ?? x ?? "");
  return /ChunkLoadError|Loading chunk [^ ]+ failed|Loading CSS chunk|Failed to fetch dynamically imported module|error loading dynamically imported module/i.test(m);
}
export function reloadOnce(now = Date.now(), store: Pick<Storage, "getItem" | "setItem"> | null = typeof sessionStorage === "undefined" ? null : sessionStorage): boolean {
  try {
    const last = Number(store?.getItem("ddseo_chunk_reload") ?? 0);
    if (now - last < 60_000) return false;            // at most one automatic reload a minute: never a reload loop
    store?.setItem("ddseo_chunk_reload", String(now));
  } catch { /* storage blocked: still reload once per mount */ }
  window.location.reload();
  return true;
}
export function ChunkReload() {
  useEffect(() => {
    const onErr = (e: ErrorEvent) => { if (isChunkError(e.error ?? e.message)) reloadOnce(); };
    const onRej = (e: PromiseRejectionEvent) => { if (isChunkError(e.reason)) reloadOnce(); };
    window.addEventListener("error", onErr); window.addEventListener("unhandledrejection", onRej);
    return () => { window.removeEventListener("error", onErr); window.removeEventListener("unhandledrejection", onRej); };
  }, []);
  return null;
}
