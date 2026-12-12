"use client";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { pub } from "@/lib/public-client";
import { t2 } from "@/lib/public-content";
import { lp } from "@/lib/paths";

const STATES: Record<string, { title: { en: string; ar: string }; text: { en: string; ar: string } }> = {
  unverified: { title: { en: "Please confirm your email", ar: "يرجى تأكيد بريدك" }, text: { en: "We sent you a link. Open it to confirm your email; your request moves on after that.", ar: "أرسلنا لك رابطاً. افتحه لتأكيد بريدك؛ ينتقل طلبك بعد ذلك." } },
  pending: { title: { en: "Your request is pending", ar: "طلبك قيد المراجعة" }, text: { en: "Your email is confirmed and we are reviewing your request. We email your key when it is approved.", ar: "تم تأكيد بريدك ونراجع طلبك. نرسل مفتاحك بالبريد عند الموافقة." } },
  approved: { title: { en: "Your request is approved", ar: "تمت الموافقة على طلبك" }, text: { en: "Your Growth key was sent to your email. Sign in, open Settings, then Plan, and enter it.", ar: "أُرسل مفتاح Growth إلى بريدك. سجّل الدخول وافتح الإعدادات ثم الخطة وأدخله." } },
  rejected: { title: { en: "We could not approve this request", ar: "تعذرت الموافقة على الطلب" }, text: { en: "You can still use DDSEO free. Reply to our email if you think this is a mistake.", ar: "يمكنك الاستمرار في استخدام DDSEO مجاناً. ردّ على رسالتنا إن رأيت أن هذا خطأ." } },
};

function Status() {
  const locale = useLocale();
  const token = useSearchParams().get("token") ?? "";
  const [state, setState] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { pub(`/api/public/licence-request/status/${encodeURIComponent(token)}`, undefined, "GET").then((r) => (r.ok ? setState(r.data.state) : setErr(r.error ?? null))); }, [token]);
  const s = state ? STATES[state] : null;
  return (
    <div className="mx-auto w-full max-w-md" data-testid="licence-status">
      <h1 className="text-3xl font-semibold">{t2({ en: "Your licence request", ar: "طلب الترخيص" }, locale)}</h1>
      {!state && !err && <p className="mt-3 text-[var(--muted)]">…</p>}
      {err && <p role="alert" className="mt-3 text-[var(--danger)]">{err}</p>}
      {s && <div className="card mt-4 p-4" role="status"><p className="font-medium" data-testid="status-state">{t2(s.title, locale)}</p><p className="mt-1 text-sm">{t2(s.text, locale)}</p></div>}
      <p className="mt-4 text-sm"><Link className="underline" href={`${lp(locale)}/sign-up`}>{t2({ en: "Use DDSEO free now", ar: "استخدم DDSEO مجاناً الآن" }, locale)}</Link></p>
    </div>
  );
}
export default function StatusPage() { return <Suspense fallback={null}><Status /></Suspense>; }
