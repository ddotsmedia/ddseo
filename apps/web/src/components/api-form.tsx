"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post, put, describeError } from "@/lib/client";

export interface FormField { name: string; label: string; type?: "text" | "url" | "password" | "textarea" | "number" | "file-text"; required?: boolean; placeholder?: string }
/** Generic form that posts to the API and refreshes the page. `path` may contain {project}. Friendly errors only. */
export function ApiForm({ org, project, path, fields, button, ok, method = "post", disabledReason }: { org: string; project: string; path: string; fields: FormField[]; button: string; ok: string; method?: "post" | "put"; disabledReason?: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setMsg(null);
    const fd = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {};
    for (const f of fields) { const v = fd.get(f.name); if (v !== null && String(v) !== "") body[f.name] = f.type === "number" ? Number(v) : String(v); }
    const url = path.replace("{project}", project);
    const r = method === "put" ? await put(url, org, body) : await post(url, org, body);
    setBusy(false);
    if (r.ok) { setMsg({ ok: true, t: ok }); router.refresh(); } else setMsg({ ok: false, t: describeError(r.status, r.data) });
  }
  return (
    <form onSubmit={submit} className="grid gap-2">
      {fields.map((f) => (
        <label key={f.name} className="grid gap-1 text-sm">{f.label}
          {f.type === "textarea" || f.type === "file-text"
            ? <textarea name={f.name} required={f.required} placeholder={f.placeholder} rows={5} className="input font-mono" />
            : <input name={f.name} type={f.type === "number" ? "number" : f.type ?? "text"} required={f.required} placeholder={f.placeholder} autoComplete="off" className="input" />}
        </label>
      ))}
      <div className="flex flex-wrap items-center gap-3">
        <button className="btn" disabled={busy || !!disabledReason} title={disabledReason}>{button}</button>
        {disabledReason && <span className="text-xs text-[var(--muted)]">{disabledReason}</span>}
        {msg && <span role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-[var(--muted)]" : "text-red-600"}`}>{msg.t}</span>}
      </div>
    </form>
  );
}
