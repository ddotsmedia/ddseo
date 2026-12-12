"use client";
import { useEffect, useState } from "react";

type T = { id: number; text: string; kind: "ok" | "error" };
const EVENT = "ddseo:toast";
let seq = 0;

/** Shows a confirmation (or error) message for a few seconds. Safe to call from any client component. */
export function toast(text: string, kind: "ok" | "error" = "ok") {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENT, { detail: { id: ++seq, text, kind } }));
}

export const TOAST_MAX_VISIBLE = 2;
export const TOAST_DEDUPE_MS = 3000;

/** True when the same text+kind was already announced less than TOAST_DEDUPE_MS ago (records the time when it returns true). Pure. */
export function shouldShowToast(seen: Map<string, number>, text: string, kind: "ok" | "error", now: number): boolean {
  const key = `${kind}:${text}`;
  const last = seen.get(key);
  if (last !== undefined && now - last < TOAST_DEDUPE_MS) return false;
  seen.set(key, now);
  return true;
}

/** Keeps the newest TOAST_MAX_VISIBLE toasts. Pure. */
export function capToasts<X>(items: X[], max = TOAST_MAX_VISIBLE): X[] { return items.slice(-max); }

/** Mounted once in the app shell; polite live region so screen readers hear confirmations. */
export function Toaster() {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    const seen = new Map<string, number>();
    const on = (e: Event) => {
      const t = (e as CustomEvent<T>).detail;
      if (!shouldShowToast(seen, t.text, t.kind, Date.now())) return;
      setItems((x) => capToasts([...x, t]));
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== t.id)), t.kind === "error" ? 7000 : 4000);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return (
    <div className="toaster" role="status" aria-live="polite" data-testid="toaster">
      {items.map((i) => <div key={i.id} className={`toast toast-${i.kind}`}>{i.text}</div>)}
    </div>
  );
}
