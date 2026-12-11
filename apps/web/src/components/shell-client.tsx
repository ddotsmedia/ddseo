"use client";
import { useRouter, usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { setCtx } from "@/lib/client";
import { lp } from "@/lib/paths";

export function ProjectSwitcher({ org, current, projects, label }: { org: string; current?: string; projects: { id: string; name: string }[]; label: string }) {
  const router = useRouter();
  useEffect(() => { if (current) setCtx(org, current); }, [org, current]);
  return (
    <select aria-label={label} className="input max-w-[16rem]" value={current ?? ""} onChange={(e) => { setCtx(org, e.target.value); router.refresh(); }}>
      {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  );
}

export function LocaleToggle({ locale, label, prominent = false }: { locale: string; label: string; prominent?: boolean }) {
  const path = usePathname();
  const other = locale === "ar" ? "en" : "ar";
  // The chosen language is remembered in the cookie next-intl reads when someone opens the bare address.
  const remember = () => { try { document.cookie = `NEXT_LOCALE=${other}; path=/; max-age=31536000; samesite=lax`; } catch { /* cookies blocked: the URL still carries the language */ } };
  return <a className={prominent ? "btn btn-on-dark" : "btn btn-ghost"} data-testid="locale-toggle" lang={other} href={other === "ar" ? `/ar${path === "/" ? "" : path}` : path.replace(/^\/ar(?=\/|$)/, "") || "/"} onClick={remember}>{label}</a>;
}

export function UserMenu({ locale, label, signOut }: { locale: string; label: string; signOut: string }) {
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => { fetch("/api/auth/get-session", { credentials: "include" }).then((r) => r.json()).then((s) => setEmail(s?.user?.email ?? null)).catch(() => {}); }, []);
  async function out() {
    await fetch("/api/auth/sign-out", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: "{}" });
    document.cookie = "ddseo_ctx=; path=/; max-age=0";
    window.location.href = `${lp(locale)}/sign-in`;
  }
  return (
    <details className="relative">
      <summary className="btn btn-ghost cursor-pointer list-none">{email ?? label}</summary>
      <div className="absolute end-0 z-10 mt-1 w-56 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-1 shadow">
        {email && <p className="break-all px-3 py-1 text-xs text-[var(--muted)]">{email}</p>}
        <button onClick={out} className="w-full rounded px-3 py-2 text-start text-sm hover:bg-[var(--accent-tint)]">{signOut}</button>
      </div>
    </details>
  );
}

/** Public header actions: signed-out visitors see Sign in / Start free, signed-in users see "Go to dashboard" (session checked in the browser so public pages stay static). */
export function PublicAuthLinks({ locale, labels }: { locale: string; labels: { signIn: string; start: string; dashboard: string } }) {
  const [email, setEmail] = useState<string | null>(null);
  useEffect(() => { fetch("/api/auth/get-session", { credentials: "include" }).then((r) => r.json()).then((s) => setEmail(s?.user?.email ?? null)).catch(() => {}); }, []);
  const p = locale === "ar" ? "/ar" : "";
  if (email) return <a href={`${p}/dashboard`} className="btn" data-testid="go-dashboard">{labels.dashboard}</a>;
  return <><a href={`${p}/sign-in`} className="btn btn-ghost">{labels.signIn}</a><a href={`${p}/sign-up`} className="btn">{labels.start}</a></>;
}
