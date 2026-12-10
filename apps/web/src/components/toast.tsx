"use client";
import { useEffect, useState } from "react";

type T = { id: number; text: string; kind: "ok" | "error" };
const EVENT = "ddseo:toast";
let seq = 0;

/** Shows a confirmation (or error) message for a few seconds. Safe to call from any client component. */
export function toast(text: string, kind: "ok" | "error" = "ok") {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENT, { detail: { id: ++seq, text, kind } }));
}

/** Mounted once in the app shell; polite live region so screen readers hear confirmations. */
export function Toaster() {
  const [items, setItems] = useState<T[]>([]);
  useEffect(() => {
    const on = (e: Event) => {
      const t = (e as CustomEvent<T>).detail;
      setItems((x) => [...x.slice(-3), t]);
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
