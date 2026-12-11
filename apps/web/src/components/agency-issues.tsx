"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { bi } from "@/lib/bi";
import { post } from "@/lib/client";
import { toast } from "./toast";
import { SeverityChip } from "./chips";

export type CrossIssue = { key: string; ruleId: string; templateKey: string | null; title: string; severity: string; guide: string; clientCount: number; totalAffected: number; clients: { orgId: string; name: string; affected: number; state: string }[] };
export type CrossData = { eligible: boolean; issues: CrossIssue[] };
type Result = { orgId: string; status: string; reason?: string };

const REASON: Record<string, { en: string; ar: string }> = {
  no_write_access: { en: "you cannot edit this workspace", ar: "لا تملك صلاحية التعديل في هذه المساحة" },
  action_exists: { en: "already has an action", ar: "لديها إجراء بالفعل" },
  finding_closed: { en: "issue already closed", ar: "المشكلة مغلقة بالفعل" },
  workspace_suspended: { en: "workspace suspended", ar: "المساحة معلّقة" },
};

/** Same finding on several client workspaces: one shared fix guide, then one action per selected client (each written inside that client's own workspace). */
export function AgencyIssues({ org, locale, data, canWrite }: { org: string; locale: string; data: CrossData; canWrite: boolean }) {
  const x = bi(locale), router = useRouter();
  const [sel, setSel] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [out, setOut] = useState<Record<string, Result[]>>({});
  const names = (i: CrossIssue) => new Map(i.clients.map((c) => [c.orgId, c.name]));
  const toggle = (k: string, id: string) => setSel((s) => ({ ...s, [k]: (s[k] ?? []).includes(id) ? (s[k] ?? []).filter((v) => v !== id) : [...(s[k] ?? []), id] }));
  async function create(i: CrossIssue) {
    const ids = sel[i.key] ?? [];
    if (!ids.length) return;
    setBusy(i.key);
    const r = await post("/api/agency/cross-issues/actions", org, { ruleId: i.ruleId, templateKey: i.templateKey, clientOrgIds: ids });
    setBusy(null);
    if (r.ok && r.data) { setOut((o) => ({ ...o, [i.key]: r.data!.results })); toast(x(`${r.data.created} action(s) created`, `تم إنشاء ${r.data.created} إجراء`)); router.refresh(); } else toast(r.error ?? "", "error");
  }
  if (!data.eligible) return <section className="card max-w-xl" data-testid="agency-issues-locked"><p>{x("Cross-client issues are for agency licence holders. Add client workspaces on the Agency page first.", "المشكلات المشتركة لحاملي رخصة الوكالات. أضف مساحات العملاء من صفحة الوكالة أولاً.")}</p></section>;
  if (!data.issues.length) return <section className="card max-w-xl" data-testid="agency-issues-empty"><p>{x("No open issues on your client workspaces yet. Run a crawl in each client workspace.", "لا توجد مشكلات مفتوحة في مساحات عملائك بعد. شغّل زحفاً في كل مساحة عميل.")}</p></section>;
  return (
    <div className="grid gap-4" data-testid="agency-issues">
      {data.issues.map((i) => (
        <article key={i.key} className="card" data-testid="agency-issue">
          <div className="flex flex-wrap items-center gap-2"><SeverityChip severity={i.severity} /><h2 className="font-medium">{i.title}</h2><span className="text-xs text-[var(--muted)]">{x(`${i.clientCount} client workspace(s), ${i.totalAffected} pages`, `${i.clientCount} مساحة عميل، ${i.totalAffected} صفحة`)}</span></div>
          <p className="mt-2 text-sm"><b>{x("Shared fix", "الإصلاح المشترك")}:</b> {i.guide}</p>
          <fieldset className="mt-3 grid gap-1 text-sm"><legend className="text-xs text-[var(--muted)]">{x("Create an action in", "إنشاء إجراء في")}</legend>
            {i.clients.map((c) => <label key={c.orgId} className="flex items-center gap-2"><input type="checkbox" disabled={!canWrite} checked={(sel[i.key] ?? []).includes(c.orgId)} onChange={() => toggle(i.key, c.orgId)} /> {c.name} <span className="text-xs text-[var(--muted)]">({c.affected})</span></label>)}
          </fieldset>
          {canWrite && <button type="button" className="btn mt-3" disabled={busy === i.key || !(sel[i.key] ?? []).length} onClick={() => create(i)}>{x("Create actions", "إنشاء الإجراءات")}</button>}
          {out[i.key] && <ul className="mt-2 grid gap-0.5 text-sm" data-testid="bulk-result">{out[i.key]!.map((r) => <li key={r.orgId}>{names(i).get(r.orgId)}: {r.status === "created" ? x("created", "تم الإنشاء") : `${x("skipped", "تم التخطي")} (${REASON[r.reason ?? ""] ? x(REASON[r.reason!]!.en, REASON[r.reason!]!.ar) : r.reason})`}</li>)}</ul>}
        </article>
      ))}
    </div>
  );
}
