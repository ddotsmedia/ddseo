"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { bi, ROLE_NAME } from "@/lib/bi";
import { del, patch, post, put } from "@/lib/client";
import { toast } from "./toast";
import { WhiteLabelButton } from "./p1-misc";
import { lp } from "@/lib/paths";

type Member = { userId: string; email: string; name: string | null; role: string; isYou: boolean };
type Invite = { id: string; email: string; role: string; expiresAt: string; expired: boolean };
export type TeamData = { you: { userId: string; role: string }; canManage: boolean; members: Member[]; invites: Invite[] };
const INVITABLE = ["analyst", "admin", "client_viewer"] as const;

/** Team: members with roles, pending invitations, invite by email. Owner-only actions are hidden for everyone else; the API enforces the same rules. */
export function TeamManager({ org, locale, data }: { org: string; locale: string; data: TeamData }) {
  const x = bi(locale), router = useRouter();
  const [email, setEmail] = useState(""), [role, setRole] = useState<string>("analyst"), [busy, setBusy] = useState(false);
  const [link, setLink] = useState<{ url: string; status: string } | null>(null);
  const isOwner = data.you.role === "owner";
  const rn = (r: string) => (ROLE_NAME[r] ?? ROLE_NAME.client_viewer!)[locale === "ar" ? "ar" : "en"];
  const done = async (r: { ok: boolean; error?: string }, okText: string) => { if (r.ok) { toast(okText); router.refresh(); } else toast(r.error ?? x("Something went wrong.", "حدث خطأ."), "error"); };
  async function invite(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setLink(null);
    const r = await post("/api/team/invites", org, { email, role, locale });
    setBusy(false);
    if (r.ok) { setEmail(""); setLink({ url: `${window.location.origin}${r.data.acceptPath}`, status: r.data.emailStatus }); router.refresh(); } else toast(r.error ?? "", "error");
  }
  return (
    <div className="grid gap-6">
      <section className="card" data-testid="team-members">
        <h2 className="font-medium">{x("Members", "الأعضاء")}</h2>
        <ul className="mt-2 grid gap-1 text-sm">
          {data.members.map((m) => (
            <li key={m.userId} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] py-2">
              <span className="min-w-0 break-all">{m.email}{m.isYou ? ` (${x("you", "أنت")})` : ""}</span>
              <span className="flex items-center gap-2">
                {data.canManage && m.role !== "owner" && !m.isYou && (isOwner || m.role !== "admin")
                  ? <select aria-label={x("Role", "الدور")} className="input" value={m.role} onChange={async (e) => done(await patch(`/api/team/members/${m.userId}`, org, { role: e.target.value }), x("Role updated", "تم تحديث الدور"))}>{INVITABLE.filter((r) => isOwner || r !== "admin").map((r) => <option key={r} value={r}>{rn(r)}</option>)}</select>
                  : <span className="chip chip-neutral">{rn(m.role)}</span>}
                {((data.canManage && m.role !== "owner" && !m.isYou && (isOwner || m.role !== "admin")) || (m.isYou && m.role !== "owner")) &&
                  <button type="button" className="btn btn-ghost" onClick={async () => { if (window.confirm(m.isYou ? x("Leave this workspace?", "مغادرة مساحة العمل هذه؟") : x("Remove this person from the workspace?", "إزالة هذا الشخص من مساحة العمل؟"))) done(await del(`/api/team/members/${m.userId}`, org), x("Removed", "تمت الإزالة")); }}>{m.isYou ? x("Leave", "مغادرة") : x("Remove", "إزالة")}</button>}
              </span>
            </li>))}
        </ul>
      </section>

      <section className="card" data-testid="team-invites">
        <h2 className="font-medium">{x("Pending invitations", "الدعوات المعلّقة")}</h2>
        {data.invites.length === 0 ? <p className="mt-2 text-sm text-[var(--muted)]">{x("No pending invitations.", "لا توجد دعوات معلّقة.")}</p> : (
          <ul className="mt-2 grid gap-1 text-sm">{data.invites.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] py-2">
              <span className="break-all">{i.email} · {rn(i.role)} · <span className="text-[var(--muted)]">{i.expired ? x("expired", "منتهية") : x(`expires ${new Date(i.expiresAt).toLocaleDateString(locale)}`, `تنتهي ${new Date(i.expiresAt).toLocaleDateString(locale)}`)}</span></span>
              {data.canManage && <button type="button" className="btn btn-ghost" onClick={async () => done(await del(`/api/team/invites/${i.id}`, org), x("Invitation withdrawn", "تم سحب الدعوة"))}>{x("Withdraw", "سحب")}</button>}
            </li>))}</ul>)}
        {data.canManage ? (
          <form onSubmit={invite} className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto_auto]" data-testid="invite-form">
            <input type="email" required dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@company.com" aria-label="Email" className="input min-w-0" />
            <select aria-label={x("Role", "الدور")} className="input" value={role} onChange={(e) => setRole(e.target.value)}>{INVITABLE.filter((r) => isOwner || r !== "admin").map((r) => <option key={r} value={r}>{rn(r)}</option>)}</select>
            <button className="btn" disabled={busy}>{x("Send invitation", "إرسال الدعوة")}</button>
          </form>
        ) : <p className="mt-3 text-sm text-[var(--muted)]">{x("Only owners and admins can invite people.", "المالك والمديرون فقط يستطيعون دعوة الآخرين.")}</p>}
        {link && <div role="status" className="mt-3 text-sm"><p>{link.status === "sent" ? x("Invitation emailed. You can also share this link:", "تم إرسال الدعوة بالبريد. يمكنك أيضًا مشاركة هذا الرابط:") : x("Email is not set up yet, so share this link yourself:", "البريد غير مُعدّ بعد، شارك هذا الرابط بنفسك:")}</p><code className="mt-1 block break-all rounded bg-[var(--surface)] p-2 text-xs" dir="ltr">{link.url}</code></div>}
        <ul className="mt-4 grid gap-1 text-xs text-[var(--muted)]">
          <li><b>{rn("admin")}</b>: {x("everything except changing the owner.", "كل شيء عدا تغيير المالك.")}</li>
          <li><b>{rn("analyst")}</b>: {x("runs checks and edits settings, cannot manage people.", "يشغّل الفحوصات ويعدّل الإعدادات ولا يدير الأعضاء.")}</li>
          <li><b>{rn("client_viewer")}</b>: {x("read only.", "قراءة فقط.")}</li>
        </ul>
      </section>
    </div>
  );
}

export type AgencyData = { eligible: boolean; clientOf: string | null; max: number; clients: { id: string; orgId: string; name: string }[]; brand: { name: string; logo: string | null; colour: string } | null; canManage: boolean };

/** Agency: client workspaces (each its own isolated workspace on the agency licence) and the white-label branding used on client reports. */
export function AgencyManager({ org, locale, data, projectId }: { org: string; locale: string; data: AgencyData; projectId?: string }) {
  const x = bi(locale), router = useRouter();
  const [name, setName] = useState(""), [busy, setBusy] = useState(false);
  const [b, setB] = useState({ name: data.brand?.name ?? "", colour: data.brand?.colour ?? "#0f766e", logo: data.brand?.logo ?? "" });
  async function addClient(e: React.FormEvent) { e.preventDefault(); setBusy(true); const r = await post("/api/agency/clients", org, { name }); setBusy(false); if (r.ok) { setName(""); toast(x("Client workspace created", "تم إنشاء مساحة العميل")); router.refresh(); } else toast(r.data?.message ?? r.error ?? "", "error"); }
  async function saveBrand(e: React.FormEvent) { e.preventDefault(); const r = await put("/api/agency/brand", org, { name: b.name, colour: b.colour, logo: b.logo || null }); if (r.ok) toast(x("Saved", "تم الحفظ")); else toast(r.data?.message ?? r.error ?? "", "error"); }
  function pickLogo(f: File | undefined) {
    if (!f) return;
    if (f.size > 150_000 || !/^image\/(png|jpeg|webp)$/.test(f.type)) { toast(x("Use a png, jpeg or webp image under 150 KB.", "استخدم صورة png أو jpeg أو webp أقل من 150 كيلوبايت."), "error"); return; }
    const rd = new FileReader(); rd.onload = () => setB((v) => ({ ...v, logo: String(rd.result) })); rd.readAsDataURL(f);
  }
  const open = (orgId: string) => { document.cookie = `ddseo_ctx=${orgId}:; path=/; max-age=31536000; samesite=lax`; window.location.href = `${lp(locale)}/dashboard`; };
  if (data.clientOf) return <section className="card max-w-xl" data-testid="agency-client"><p>{x("This is a client workspace. It runs on your agency's licence and uses your agency's branding on reports.", "هذه مساحة عميل. تعمل بترخيص وكالتك وتستخدم هويتها على التقارير.")}</p></section>;
  if (!data.eligible) return <section className="card max-w-xl" data-testid="agency-locked"><h2 className="font-medium">{x("Agency workspaces", "مساحات الوكالات")}</h2><p className="mt-2 text-sm">{x(`Run up to ${data.max} client workspaces under one licence, with your own logo on reports and read-only links for clients. Add a licence key to this workspace to turn it on.`, `أدِر حتى ${data.max} مساحات عملاء بترخيص واحد، مع شعارك على التقارير وروابط قراءة فقط للعملاء. أضف مفتاح ترخيص لهذه المساحة لتفعيل ذلك.`)}</p><a className="btn mt-3 w-fit" href={`${lp(locale)}/dashboard/plan`}>{x("Open Plan", "افتح الخطة")}</a></section>;
  return (
    <div className="grid gap-6">
      <section className="card" data-testid="agency-clients">
        <h2 className="font-medium">{x("Client workspaces", "مساحات العملاء")} <span className="text-sm font-normal text-[var(--muted)]">{data.clients.length}/{data.max}</span></h2>
        {data.clients.length === 0 ? <p className="mt-2 text-sm text-[var(--muted)]">{x("No clients yet.", "لا عملاء بعد.")}</p> : (
          <ul className="mt-2 grid gap-1 text-sm">{data.clients.map((c) => <li key={c.id} className="flex items-center justify-between gap-2 border-b border-[var(--border)] py-2"><span>{c.name}</span><button type="button" className="btn btn-ghost" onClick={() => open(c.orgId)}>{x("Open", "فتح")}</button></li>)}</ul>)}
        {data.canManage && <form onSubmit={addClient} className="mt-3 flex flex-wrap gap-2"><input required value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder={x("Client name", "اسم العميل")} aria-label={x("Client name", "اسم العميل")} className="input min-w-0 flex-1" /><button className="btn" disabled={busy || data.clients.length >= data.max}>{x("Add client workspace", "إضافة مساحة عميل")}</button></form>}
        <p className="mt-2 text-xs text-[var(--muted)]">{x("Each client is a separate workspace: its data is never visible from another client. Use the workspace switcher in the top bar to move between them.", "كل عميل مساحة منفصلة: بياناته لا تظهر لعميل آخر. استخدم مبدّل المساحات في الشريط العلوي للتنقل بينها.")}</p>
      </section>
      {data.canManage && (
        <section className="card" data-testid="agency-brand">
          <h2 className="font-medium">{x("White-label reports", "تقارير بعلامتك")}</h2>
          <form onSubmit={saveBrand} className="mt-3 grid max-w-xl gap-3">
            <label className="grid gap-1 text-sm">{x("Agency name", "اسم الوكالة")}<input required maxLength={80} value={b.name} onChange={(e) => setB({ ...b, name: e.target.value })} className="input" /></label>
            <label className="grid gap-1 text-sm">{x("Main colour", "اللون الرئيسي")}<input type="color" value={b.colour} onChange={(e) => setB({ ...b, colour: e.target.value })} className="h-10 w-20" /></label>
            <label className="grid gap-1 text-sm">{x("Logo (png, jpeg or webp, up to 150 KB)", "الشعار (png أو jpeg أو webp حتى 150 كيلوبايت)")}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => pickLogo(e.target.files?.[0])} /></label>
            {b.logo && <div className="flex items-center gap-3"><img src={b.logo} alt="" className="max-h-14 max-w-[10rem]" /><button type="button" className="btn btn-ghost" onClick={() => setB({ ...b, logo: "" })}>{x("Remove logo", "إزالة الشعار")}</button></div>}
            <button className="btn w-fit">{x("Save branding", "حفظ الهوية")}</button>
          </form>
          <p className="mt-3 text-sm text-[var(--muted)]">{x("Open a client's Overview and press White-label report to print or save it as PDF with your logo, name and colour. Client share links show the same branding.", "افتح نظرة عامة للعميل واضغط تقرير بعلامتك لطباعته أو حفظه PDF بشعارك واسمك ولونك. روابط المشاركة تعرض الهوية نفسها.")}</p>
          {projectId && <div className="mt-2"><WhiteLabelButton org={org} project={projectId} locale={locale} label={x("Preview with the current project", "معاينة بالمشروع الحالي")} /></div>}
        </section>
      )}
    </div>
  );
}
