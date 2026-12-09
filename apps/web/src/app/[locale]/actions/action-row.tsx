"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { get, post } from "@/lib/client";

export type ActionItem = { id: string; title: string; finding_id: string | null; owner_user_id: string | null; due_date: string | null; priority_score: number; technical_status: string };

export function ActionRow({ org, a }: { org: string; a: ActionItem }) {
  const t = useTranslations("actionsUi");
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const editable = ["todo", "in_progress", "failed_verification"].includes(a.technical_status);
  async function run(fn: () => Promise<unknown>) { setBusy(true); await fn(); setBusy(false); router.refresh(); }
  return (
    <tr className="border-b border-[var(--border)] last:border-0">
      <td className="p-3">{a.title}</td>
      <td className="p-3">{a.priority_score}</td>
      <td className="p-3">
        {editable ? (
          <select aria-label="status" className="input" disabled={busy} value={a.technical_status === "in_progress" ? "in_progress" : "todo"}
            onChange={(e) => run(() => post(`/api/actions/${a.id}/status`, org, { status: e.target.value }))}>
            <option value="todo">{t("todo")}</option><option value="in_progress">{t("inProgress")}</option>
          </select>
        ) : t(a.technical_status as "verified")}
      </td>
      <td className="p-3">{a.owner_user_id ? t("assigned") : (
        <button className="btn btn-ghost" disabled={busy} onClick={() => run(async () => { const s = await get("/api/auth/get-session"); if (s?.user?.id) await post(`/api/actions/${a.id}/assign`, org, { userId: s.user.id }); })}>{t("assignMe")}</button>
      )}</td>
      <td className="p-3">{a.finding_id && editable && (
        <button className="btn btn-ghost" disabled={busy} onClick={() => run(() => post(`/api/actions/${a.id}/request-verification`, org))}>{busy ? t("saving") : t("requestVerification")}</button>
      )}</td>
    </tr>
  );
}
