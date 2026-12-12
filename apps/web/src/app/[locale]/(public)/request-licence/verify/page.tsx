"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLocale } from "next-intl";
import { pub } from "@/lib/public-client";
import { t2 } from "@/lib/public-content";
import { lp } from "@/lib/paths";

function Verify() {
  const locale = useLocale();
  const token = useSearchParams().get("token") ?? "";
  const [res, setRes] = useState<{ key?: string; days?: number; status?: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;   // the link is single-use: never submit it twice
    done.current = true;
    pub("/api/public/licence-request/verify", { token }).then((r) => (r.ok ? setRes(r.data) : setErr(r.error ?? null)));
  }, [token]);
  return (
    <div className="max-w-md">
      <h1 className="text-3xl font-semibold">{t2({ en: "Your free licence key", ar: "مفتاح ترخيصك المجاني" }, locale)}</h1>
      {!res && !err && <p className="mt-3 text-[var(--muted)]">…</p>}
      {err && <p role="alert" className="mt-3 text-[var(--danger)]">{err}</p>}
      {res?.status === "pending_approval" && <div className="card mt-4 p-4" role="status"><p className="font-medium">{t2({ en: "Email confirmed", ar: "تم تأكيد البريد" }, locale)}</p><p className="mt-1 text-sm">{t2({ en: "Your request is being reviewed. We will email your licence key when it is approved.", ar: "طلبك قيد المراجعة. سنرسل مفتاح الترخيص إلى بريدك عند الموافقة." }, locale)}</p></div>}
      {res?.key && (
        <div className="card mt-4 p-4" role="status">
          <p className="text-sm">{t2({ en: "Copy this key now. We also emailed it to you.", ar: "انسخ هذا المفتاح الآن. أرسلناه أيضًا إلى بريدك." }, locale)}</p>
          <p className="mt-2 select-all break-all font-mono text-lg" data-testid="licence-key">{res.key}</p>
          <p className="mt-2 text-sm text-[var(--muted)]">{t2({ en: `Valid for ${res.days} days after you enter it under Settings, then Plan.`, ar: `صالح لمدة ${res.days} يومًا بعد إدخاله في الإعدادات ثم الخطة.` }, locale)}</p>
          <Link href={`${lp(locale)}/sign-in`} className="btn mt-4 inline-flex">{t2({ en: "Sign in and enter the key", ar: "سجّل الدخول وأدخل المفتاح" }, locale)}</Link>
        </div>
      )}
    </div>
  );
}
export default function Page() { return <Suspense fallback={null}><Verify /></Suspense>; }
