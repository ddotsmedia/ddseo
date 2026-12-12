"use client";
import { Suspense, useEffect, useState } from "react";
import { useLocale } from "next-intl";
import { useSearchParams } from "next/navigation";
import { bi, ROLE_NAME } from "@/lib/bi";
import { lp } from "@/lib/paths";

type Peek = { workspace: string; role: string; email: string; matches: boolean };

/** Invitation link: signed-out visitors are asked to sign in or create an account with the invited address; signed-in ones accept in one click. */
function Accept() {
  const locale = useLocale(), x = bi(locale), token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<"loading" | "signedout" | "invalid" | "ready" | "done" | "error">("loading");
  const [info, setInfo] = useState<Peek | null>(null), [err, setErr] = useState("");
  useEffect(() => {
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) { setState("invalid"); return; }
    fetch(`/api/team/invite/${token}`, { credentials: "include" }).then(async (r) => {
      if (r.status === 401) { setState("signedout"); return; }
      if (!r.ok) { setState("invalid"); return; }
      setInfo(await r.json()); setState("ready");
    }).catch(() => setState("invalid"));
  }, [token]);
  async function accept() {
    const r = await fetch(`/api/team/invite/${token}/accept`, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: "{}" });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { document.cookie = `ddseo_ctx=${d.orgId}:; path=/; max-age=31536000; samesite=lax`; setState("done"); window.location.href = `${lp(locale)}/dashboard`; } else { setErr(typeof d.message === "string" ? d.message : x("Could not accept the invitation.", "تعذر قبول الدعوة.")); setState("error"); }
  }
  const next = encodeURIComponent(`${lp(locale)}/accept-invite?token=${token}`);
  return (
    <section className="card mx-auto max-w-md" data-testid="accept-invite">
      <h1 className="text-2xl font-semibold">{x("Workspace invitation", "دعوة إلى مساحة عمل")}</h1>
      {state === "loading" && <p className="mt-3 text-sm text-[var(--muted)]">…</p>}
      {state === "invalid" && <p role="alert" className="mt-3 text-sm">{x("This invitation has expired or was withdrawn. Ask for a new one.", "انتهت هذه الدعوة أو سُحبت. اطلب دعوة جديدة.")}</p>}
      {state === "signedout" && <div className="mt-3 grid gap-3 text-sm"><p>{x("Sign in, or create a free account, using the email address the invitation was sent to.", "سجّل الدخول أو أنشئ حسابًا مجانيًا بعنوان البريد الذي وصلته الدعوة.")}</p><div className="flex gap-2"><a className="btn" href={`${lp(locale)}/sign-in?next=${next}`}>{x("Sign in", "تسجيل الدخول")}</a><a className="btn btn-ghost" href={`${lp(locale)}/sign-up?next=${next}`}>{x("Create account", "إنشاء حساب")}</a></div></div>}
      {(state === "ready" || state === "error") && info && (
        <div className="mt-3 grid gap-3 text-sm">
          <p>{x(`You were invited to "${info.workspace}" as ${ROLE_NAME[info.role]?.en ?? info.role}.`, `تمت دعوتك إلى «${info.workspace}» بدور ${ROLE_NAME[info.role]?.ar ?? info.role}.`)}</p>
          {info.matches ? <button type="button" className="btn w-fit" onClick={accept}>{x("Join workspace", "الانضمام إلى مساحة العمل")}</button> : <p role="alert">{x(`This invitation was sent to ${info.email}. Sign out and sign in with that address.`, `أُرسلت هذه الدعوة إلى ${info.email}. سجّل الخروج ثم الدخول بهذا العنوان.`)}</p>}
          {err && <p role="alert" className="text-[var(--danger)]">{err}</p>}
        </div>)}
      {state === "done" && <p role="status" className="mt-3 text-sm">{x("Joined. Opening the workspace…", "تم الانضمام. جارٍ فتح مساحة العمل…")}</p>}
    </section>
  );
}
export default function AcceptInvite() { return <Suspense fallback={null}><Accept /></Suspense>; }
