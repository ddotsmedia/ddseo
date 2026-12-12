"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { post } from "@/lib/client";

export function CreateBatch() {
  const t = useTranslations("adminUi");
  const router = useRouter();
  const [res, setRes] = useState<{ keys: string[]; csv: string } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const r = await fetch("/api/admin/licences", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ count: Number(f.get("count")), batch: f.get("batch") || undefined, email: f.get("email") || undefined, domain: f.get("domain") || undefined }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) { setRes(d); setErr(null); router.refresh(); } else setErr(Array.isArray(d.message) ? d.message.join("; ") : d.message ?? t("failed"));
  }
  const download = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([res!.csv], { type: "text/csv" })); a.download = "ddseo-licences.csv"; a.click(); };
  return (
    <div className="grid gap-3">
      <form onSubmit={submit} className="card grid max-w-xl gap-3">
        <h2 className="font-medium">{t("create")}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">{t("count")}<input name="count" type="number" min={1} max={500} defaultValue={5} className="input" /></label>
          <label className="grid gap-1 text-sm">{t("batch")}<input name="batch" className="input" /></label>
          <label className="grid gap-1 text-sm">{t("bindEmail")}<input name="email" type="email" className="input" /></label>
          <label className="grid gap-1 text-sm">{t("bindDomain")}<input name="domain" className="input" placeholder="company.com" /></label>
        </div>
        <button className="btn w-fit">{t("generate")}</button>
        {err && <p role="alert" className="text-sm text-[var(--danger)]">{err}</p>}
      </form>
      {res && (
        <div className="card max-w-xl">
          <p className="text-sm font-medium">{t("shownOnce")}</p>
          <pre className="mt-2 overflow-x-auto text-xs">{res.keys.join("\n")}</pre>
          <button className="btn mt-2" onClick={download}>{t("csv")}</button>
        </div>
      )}
    </div>
  );
}

export function RowActions({ id, status, suspended }: { id: string; status: string; suspended: boolean }) {
  const t = useTranslations("adminUi");
  const router = useRouter();
  const act = async (a: string, body?: unknown) => { await post(`/api/admin/licences/${id}/${a}`, "", body); router.refresh(); };
  return (
    <span className="flex flex-wrap gap-1">
      {status === "unused" && <button className="btn btn-ghost" onClick={() => { const e = window.prompt("Bind to email (empty = none)"); if (e !== null) act("bind", { email: e || undefined }); }}>Bind</button>}
      {status === "redeemed" && <button className="btn btn-ghost" onClick={() => act("extend", { days: 30 })}>{t("extend")}</button>}
      {status === "redeemed" && <button className="btn btn-ghost" onClick={() => act(suspended ? "unsuspend" : "suspend")}>{suspended ? t("unsuspend") : t("suspend")}</button>}
      {status !== "revoked" && <button className="btn btn-ghost text-[var(--danger)]" onClick={() => { if (confirm(t("confirmRevoke"))) act("revoke"); }}>{t("revoke")}</button>}
    </span>
  );
}
