"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { bi } from "@/lib/bi";
import { get, patch, post } from "@/lib/client";
import { downloadFile } from "./p2-misc";
import { toast } from "./toast";

const COLS = ["todo", "in_progress", "verify", "done"] as const;
type Col = (typeof COLS)[number];
type Card = { id: string; title: string; status: string; column: Col; hasFinding: boolean; dueDate: string | null; assigneeId: string | null; assignee: string | null; severity: string | null; priority: number; notes: string | null; comments: number; overdue: boolean };
export type BoardData = { columns: Record<Col, Card[]>; members: { userId: string; email: string }[] };
type Comment = { id: string; body: string; createdAt: string; author: string | null };
type Hook = { id: string; kind: string; name: string; host: string };

/** Actions board: To do, In progress, Verify, Done. Drag a card or use its Move menu. A card tied to a finding reaches Done only after the re-crawl confirms the fix. */
export function Board({ org, project, locale, data, canWrite, hooks }: { org: string; project: string; locale: string; data: BoardData; canWrite: boolean; hooks: Hook[] }) {
  const x = bi(locale), router = useRouter();
  const [title, setTitle] = useState(""), [due, setDue] = useState(""), [who, setWho] = useState(""), [open, setOpen] = useState<string | null>(null), [drag, setDrag] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const label: Record<Col, string> = { todo: x("To do", "للتنفيذ"), in_progress: x("In progress", "قيد التنفيذ"), verify: x("Verify", "للتحقق"), done: x("Done", "تم") };
  const all = COLS.flatMap((c) => data.columns[c]);
  async function move(card: Card, to: Col) {
    if (to === card.column) return;
    if (to === "verify" && card.hasFinding) {
      const r = await post(`/api/actions/${card.id}/request-verification`, org); if (r.ok) { toast(x("Re-check started: DDSEO is crawling the affected pages.", "بدأت إعادة الفحص: يزحف DDSEO على الصفحات المتأثرة.")); router.refresh(); } else toast(r.error ?? "", "error"); return;
    }
    const r = await post(`/api/board/cards/${card.id}/move`, org, { column: to });
    if (r.ok) router.refresh(); else toast((locale === "ar" && r.data?.messageAr) || r.data?.message || r.error || "", "error");
  }
  async function add(e: React.FormEvent) {
    e.preventDefault(); setBusy(true);
    const r = await post(`/api/projects/${project}/board/cards`, org, { title, dueDate: due || undefined, assigneeId: who || undefined }); setBusy(false);
    if (r.ok) { setTitle(""); setDue(""); setWho(""); router.refresh(); } else toast(r.error ?? "", "error");
  }
  const exp = (f: string) => downloadFile(`/api/projects/${project}/board/export?format=${f}`, org, `ddseo-actions-${f}.csv`).then((ok) => ok || toast(x("Could not build the file.", "تعذر إنشاء الملف."), "error"));
  async function send(f: string, id: string) { const r = await post(`/api/projects/${project}/board/send`, org, { endpointId: id, format: f }); if (r.ok && r.data.ok) toast(x(`Sent ${r.data.sent} card(s).`, `أُرسلت ${r.data.sent} بطاقة.`)); else toast(r.data?.error ?? r.error ?? x("The webhook did not accept it.", "لم يقبل الويبهوك ذلك."), "error"); }
  return (
    <div className="grid gap-4" data-testid="board">
      {canWrite && (
        <form onSubmit={add} className="card grid gap-2 sm:grid-cols-[1fr_auto_auto_auto]" data-testid="board-add">
          <input className="input min-w-0" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={x("New task, for example: rewrite the pricing page", "مهمة جديدة، مثل: أعد كتابة صفحة الأسعار")} aria-label={x("Task", "المهمة")} maxLength={200} />
          <input type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} aria-label={x("Due date", "تاريخ الاستحقاق")} />
          <select className="input" value={who} onChange={(e) => setWho(e.target.value)} aria-label={x("Assignee", "المسؤول")}><option value="">{x("Unassigned", "بلا مسؤول")}</option>{data.members.map((m) => <option key={m.userId} value={m.userId}>{m.email}</option>)}</select>
          <button className="btn" disabled={busy || !title.trim()}>{x("Add card", "أضف بطاقة")}</button>
        </form>)}
      <div className="grid gap-3 lg:grid-cols-4">
        {COLS.map((c) => (
          <section key={c} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2" aria-label={label[c]} data-testid={`col-${c}`}
            onDragOver={(e) => canWrite && e.preventDefault()} onDrop={(e) => { e.preventDefault(); const card = all.find((k) => k.id === drag); setDrag(null); if (card && canWrite) move(card, c); }}>
            <h2 className="flex items-center justify-between px-1 pb-2 text-sm font-semibold">{label[c]}<span className="text-xs font-normal text-[var(--muted)]">{data.columns[c].length}</span></h2>
            <ul className="grid gap-2">
              {data.columns[c].length === 0 && <li className="px-1 text-xs text-[var(--muted)]">{x("Nothing here", "لا شيء هنا")}</li>}
              {data.columns[c].map((k) => (
                <li key={k.id} className="rounded-lg border border-[var(--border)] bg-white p-2 text-sm dark:bg-transparent" draggable={canWrite && k.status !== "awaiting_verification"} onDragStart={() => setDrag(k.id)} data-testid="board-card">
                  <button type="button" className="w-full text-start font-medium" onClick={() => setOpen(open === k.id ? null : k.id)} aria-expanded={open === k.id}>{k.title}</button>
                  <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-[var(--muted)]">
                    {k.severity && <span className={k.severity === "critical" ? "chip chip-fail" : k.severity === "high" ? "chip chip-needs" : "chip chip-neutral"}>{k.severity}</span>}
                    {k.dueDate && <span className={k.overdue ? "font-semibold text-[var(--danger)]" : ""}>{k.overdue ? x("Overdue ", "متأخرة ") : ""}{k.dueDate}</span>}
                    {k.assignee && <span dir="ltr">{k.assignee.split("@")[0]}</span>}
                    {k.status === "awaiting_verification" && <span>{x("re-check running", "إعادة الفحص جارية")}</span>}
                    {k.status === "failed_verification" && <span className="text-[var(--danger)]">{x("not fixed yet", "لم يُصلح بعد")}</span>}
                    {k.comments > 0 && <span>{k.comments} {x("comments", "تعليقات")}</span>}
                  </div>
                  {canWrite && k.status !== "awaiting_verification" && k.status !== "verified" && (
                    <label className="mt-1 block text-xs">{x("Move to", "انقل إلى")} <select className="input ms-1" value={k.column} onChange={(e) => move(k, e.target.value as Col)} aria-label={x("Move card", "نقل البطاقة")}>{COLS.map((o) => <option key={o} value={o} disabled={o === "done" && k.hasFinding}>{label[o]}</option>)}</select></label>)}
                  {open === k.id && <CardDetail org={org} card={k} members={data.members} locale={locale} canWrite={canWrite} />}
                </li>))}
            </ul>
          </section>))}
      </div>
      <section className="card grid gap-2" data-testid="board-export">
        <h2 className="font-medium">{x("Export", "تصدير")}</h2>
        <div className="flex flex-wrap gap-2"><button type="button" className="btn btn-ghost" onClick={() => exp("csv")}>CSV</button><button type="button" className="btn btn-ghost" onClick={() => exp("trello")}>Trello (CSV)</button><button type="button" className="btn btn-ghost" onClick={() => exp("asana")}>Asana (CSV)</button><button type="button" className="btn btn-ghost" onClick={() => exp("jira")}>Jira (CSV)</button></div>
        <p className="text-xs text-[var(--muted)]">{x("Each CSV uses the column names of that tool's own import. To create cards automatically, send the board to one of your outgoing webhooks (Zapier or Make) in Trello, Asana or Jira format.", "يستخدم كل ملف CSV أسماء أعمدة الاستيراد في تلك الأداة. لإنشاء البطاقات تلقائيًا أرسل اللوحة إلى أحد الويبهوكات الصادرة لديك (Zapier أو Make) بصيغة Trello أو Asana أو Jira.")}</p>
        {canWrite && hooks.length > 0 && <div className="flex flex-wrap items-center gap-2">{hooks.map((h) => <span key={h.id} className="flex items-center gap-1 text-sm"><b>{h.name}</b>{(["trello", "asana", "jira"] as const).map((f) => <button key={f} type="button" className="btn btn-ghost" onClick={() => send(f, h.id)}>{f}</button>)}</span>)}</div>}
      </section>
    </div>
  );
}

function CardDetail({ org, card, members, locale, canWrite }: { org: string; card: Card; members: { userId: string; email: string }[]; locale: string; canWrite: boolean }) {
  const x = bi(locale), router = useRouter();
  const [comments, setComments] = useState<Comment[] | null>(null), [text, setText] = useState(""), [due, setDue] = useState(card.dueDate ?? ""), [who, setWho] = useState(card.assigneeId ?? ""), [notes, setNotes] = useState(card.notes ?? "");
  useEffect(() => { if (comments === null) get(`/api/board/cards/${card.id}/comments`, org).then((r) => setComments(r ?? [])); }, [comments, card.id, org]);
  async function save() { const r = await patch(`/api/board/cards/${card.id}`, org, { dueDate: due || null, assigneeId: who || null, notes }); if (r.ok) { toast(x("Saved", "تم الحفظ")); router.refresh(); } else toast(r.error ?? "", "error"); }
  async function comment(e: React.FormEvent) { e.preventDefault(); const r = await post(`/api/board/cards/${card.id}/comments`, org, { body: text }); if (r.ok) { setText(""); setComments(null); router.refresh(); } else toast(r.error ?? "", "error"); }
  return (
    <div className="mt-2 grid gap-2 border-t border-[var(--border)] pt-2 text-xs" data-testid="card-detail">
      {canWrite ? (
        <div className="grid gap-1">
          <label className="grid gap-0.5">{x("Due date", "تاريخ الاستحقاق")}<input type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} /></label>
          <label className="grid gap-0.5">{x("Assignee", "المسؤول")}<select className="input" value={who} onChange={(e) => setWho(e.target.value)}><option value="">{x("Unassigned", "بلا مسؤول")}</option>{members.map((m) => <option key={m.userId} value={m.userId}>{m.email}</option>)}</select></label>
          <label className="grid gap-0.5">{x("Notes", "ملاحظات")}<textarea className="input min-h-14" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} /></label>
          <button type="button" className="btn btn-ghost w-fit" onClick={save}>{x("Save", "حفظ")}</button>
        </div>) : card.notes ? <p>{card.notes}</p> : null}
      <div><h3 className="font-medium">{x("Comments", "التعليقات")}</h3>
        {comments === null ? <p className="text-[var(--muted)]">…</p> : comments.length === 0 ? <p className="text-[var(--muted)]">{x("No comments yet.", "لا تعليقات بعد.")}</p> : <ul className="grid gap-1">{comments.map((c) => <li key={c.id}><b dir="ltr">{c.author?.split("@")[0] ?? "?"}</b> <span className="text-[var(--muted)]">{new Date(c.createdAt).toLocaleDateString(locale)}</span><br />{c.body}</li>)}</ul>}
        {canWrite && <form onSubmit={comment} className="mt-1 flex gap-1"><input className="input min-w-0 flex-1" value={text} onChange={(e) => setText(e.target.value)} aria-label={x("Add a comment", "أضف تعليقًا")} maxLength={2000} /><button className="btn btn-ghost" disabled={!text.trim()}>{x("Post", "نشر")}</button></form>}
      </div>
    </div>
  );
}
