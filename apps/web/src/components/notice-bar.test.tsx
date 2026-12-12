import { describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { NoticeBar, type NoticeLabels } from "./notice-bar";
import type { NoticeState } from "@/lib/notice-state";

const labels: NoticeLabels = { trialDaysLeft: "Trial: 6 days left", trialCta: "Upgrade", trialEnded: "Trial ended", upgrade: "Upgrade", verifyPrompt: "Verify your email to start your free 7-day trial", verifyButton: "Send verification email", verifySent: "sent", verifyDevLink: "dev", verifyFailed: "failed", dismiss: "Hide" };
const trial = { state: "active" as const, daysLeft: 6, day: 2, cta: false };

describe("NoticeBar", () => {
  it.each<[NoticeState, object | undefined]>([["emailUnverified", undefined], ["trialActive", trial], ["trialEnded", { state: "expired", daysLeft: 0, day: 0, cta: false }]])("renders one notice for %s", (state, tr) => {
    const h = renderToString(<NoticeBar state={state} org="o1" trial={tr as never} href="/dashboard/plan" labels={labels} />);
    expect(h.match(/data-notice=/g)?.length).toBe(1);
    expect(h.match(/Verify your email/g)?.length ?? 0).toBe(state === "emailUnverified" ? 1 : 0);
    expect(h).toContain("data-testid=\"notice-dismiss\"");
  });
});
