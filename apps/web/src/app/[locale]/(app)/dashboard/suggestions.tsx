"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { post } from "@/lib/client";
import { SeverityChip } from "@/components/chips";

type S = { findingId: string; title: string; severity: string; affected: number };

/** Top suggested actions from the highest-priority open findings. Accepting one creates a real action. */
export function Suggestions({ org, project, items, ar }: { org: string; project: string; items: S[]; ar: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  async function accept(s: S) {
    setBusy(s.findingId); setErr(false);
    const r = await post(`/api/projects/${project}/actions`, org, { title: s.title, findingId: s.findingId });
    setBusy(null);
    if (r.ok) router.refresh(); else setErr(true);
  }
  if (items.length === 0) return null;
  return (
    <div className="card">
      <h2 className="mb-1 font-medium">{ar ? "إجراءات مقترحة" : "Suggested actions"}</h2>
      <p className="mb-2 text-xs text-[var(--muted)]">{ar ? "من أعلى النتائج أولوية. اقبل ما تريد العمل عليه." : "From your highest-priority findings. Accept the ones you want to work on."}</p>
      <ol className="grid gap-1 text-sm">
        {items.map((s) => (
          <li key={s.findingId} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] py-1.5">
            <span className="flex items-center gap-2"><SeverityChip severity={s.severity} />{s.title}<span className="text-[var(--muted)]">· {s.affected} {ar ? "صفحة" : "pages"}</span></span>
            <button className="btn" disabled={busy !== null} onClick={() => accept(s)}>{ar ? "قبول" : "Accept"}</button>
          </li>
        ))}
      </ol>
      {err && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{ar ? "تعذّر إنشاء الإجراء. حاول مرة أخرى." : "Could not create the action. Please try again."}</p>}
    </div>
  );
}
