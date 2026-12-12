"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

export function LogUpload({ org, project, ar }: { org: string; project: string; ar: boolean }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function send(text: string) {
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/api/projects/${project}/logs`, { method: "POST", headers: { "content-type": "text/plain", "x-org-id": org }, body: text });
      if (res.ok) { const j = await res.json(); setMsg({ ok: true, t: ar ? `قُرئت ${j.parsed} سطرًا، ${j.botHits} زيارة زاحف.` : `Read ${j.parsed} lines, ${j.botHits} bot hits.` }); router.refresh(); }
      else setMsg({ ok: false, t: ar ? "تعذّر قراءة السجل. استخدم الصيغة المدمجة الشائعة." : "The log could not be read. Use the common combined log format." });
    } catch { setMsg({ ok: false, t: ar ? "تعذّر الرفع. حاول مرة أخرى." : "Upload failed. Please try again." }); }
    setBusy(false);
  }
  return (
    <div className="grid gap-2">
      <input type="file" accept=".log,.txt,text/plain" disabled={busy} aria-label={ar ? "ملف السجل" : "Log file"} onChange={async (e) => { const f = e.target.files?.[0]; if (f) await send(await f.text()); }} />
      {msg && <p role={msg.ok ? "status" : "alert"} className={`text-sm ${msg.ok ? "text-[var(--muted)]" : "text-[var(--danger)]"}`}>{msg.t}</p>}
    </div>
  );
}
