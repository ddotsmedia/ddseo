"use client";
import { useState } from "react";
import { post } from "@/lib/client";

/** Sends the verification email (starts the 7-day trial once confirmed). Outside production without a mail provider the API returns the link, shown here for testing. */
export function VerifyEmailButton({ org, labels }: { org: string; labels: { button: string; sent: string; devLink: string; failed: string } }) {
  const [state, setState] = useState<"idle" | "busy" | "sent" | "failed">("idle");
  const [link, setLink] = useState<string | null>(null);
  async function go() {
    setState("busy");
    const r = await post("/api/account/verify-email", org);
    if (!r.ok) { setState("failed"); return; }
    setLink(typeof r.data?.devLink === "string" ? r.data.devLink : null); setState("sent");
  }
  return (
    <span className="flex flex-wrap items-center gap-2">
      <button type="button" className="font-medium text-[var(--accent)] underline" onClick={go} disabled={state === "busy"} data-testid="verify-email-btn">{labels.button}</button>
      {state === "sent" && <span role="status">{labels.sent}</span>}
      {state === "failed" && <span role="alert" className="text-[var(--danger)]">{labels.failed}</span>}
      {link && <a href={link} className="underline" data-testid="verify-dev-link">{labels.devLink}</a>}
    </span>
  );
}
