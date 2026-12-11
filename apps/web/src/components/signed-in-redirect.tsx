"use client";
import { useEffect } from "react";
import { useLocale } from "next-intl";
import { signedInTarget } from "@/lib/auth-redirect";

/** Sends a signed-in session away from an auth page. Client-side check against the API session, so a stale cookie never loops. */
export function SignedInRedirect() {
  const locale = useLocale();
  useEffect(() => {
    let live = true;
    fetch("/api/auth/get-session", { credentials: "include" })
      .then((r) => r.json())
      .then((s) => { if (live && s?.user) window.location.replace(signedInTarget(locale, new URLSearchParams(window.location.search).get("next"))); })
      .catch(() => {});
    return () => { live = false; };
  }, [locale]);
  return null;
}
