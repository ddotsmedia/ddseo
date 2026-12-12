import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";

let mockPath = "/en/geo/prompts";
vi.mock("next/navigation", () => ({ usePathname: () => mockPath, useRouter: () => ({ push() {}, refresh() {} }) }));

import { ModuleTabs } from "./nav";
import { tabGroups } from "@/lib/nav-config";
import { UsageMeters } from "./usage-meters";
import { ChecklistWidget } from "./checklist-widget";
import { Breadcrumbs } from "./breadcrumbs";
import en from "../../messages/en.json";
import ar from "../../messages/ar.json";

describe("free-tier UI (plan 3A)", () => {
  it("GEO has the simple nav: Overview, Prompts, Sources, Models, Competitors; only the exact tab is active", () => {
    for (const l of ["en", "ar"]) {
      mockPath = `${l === "ar" ? "/ar" : ""}/dashboard/geo/sources`;
      const html = renderToString(<ModuleTabs groups={tabGroups(l)} locale={l} />);
      for (const h of ["/geo", "/geo/prompts", "/geo/sources", "/geo/models", "/geo/competitors"]) expect(html).toContain(`href="${l === "ar" ? "/ar" : ""}/dashboard${h}"`);
      expect(html.match(/aria-current="page"/g)).toHaveLength(1);
      expect(html).toMatch(new RegExp(`href="${l === "ar" ? "/ar" : ""}/dashboard/geo/sources"[^>]*aria-current|aria-current="page"[^>]*href="${l === "ar" ? "/ar" : ""}/dashboard/geo/sources"`));
    }
    mockPath = "/dashboard/geo";
    expect(renderToString(<ModuleTabs groups={tabGroups("en")} locale="en" />).match(/aria-current="page"/g)).toHaveLength(1);
  });
  it("usage meters write the numbers out, in both languages, and flag full bars", () => {
    const m = [{ kind: "crawledPagesPerMonth", used: 100, limit: 100, remaining: 0 }, { kind: "keywordLookupsPerDay", used: 3, limit: 10, remaining: 7 }];
    const e = renderToString(<UsageMeters meters={m} locale="en" />).replace(/<!-- -->/g, "");
    expect(e).toContain("Pages audited"); expect(e).toContain("100 / 100"); expect(e).toContain("bg-[var(--danger)]"); expect(e).toContain("per day");
    expect(renderToString(<UsageMeters meters={m} locale="ar" />)).toContain("صفحات تم فحصها");
  });
  it("checklist shows open steps as links and disappears when everything is done", () => {
    const labels = { title: "Get set up", done: "done", dismiss: "Hide", show: "Show", steps: Object.fromEntries(["site", "audit", "google", "keywords", "prompts", "team"].map((k) => [k, { label: k, href: `/${k}` }])) };
    const part = renderToString(<ChecklistWidget locale="en" labels={labels} steps={[{ id: "site", done: true }, { id: "audit", done: false }, { id: "google", done: false }, { id: "keywords", done: false }, { id: "prompts", done: false }, { id: "team", done: false }]} />);
    expect(part.replace(/<!-- -->/g, "")).toContain("1/6</span>"); expect(part).toContain('href="/dashboard/audit"'); expect(part).not.toContain('href="/dashboard/site"');
    expect(renderToString(<ChecklistWidget locale="en" labels={labels} steps={["site", "audit", "google", "keywords", "prompts", "team"].map((id) => ({ id, done: true }))} />)).toBe("");
  });
  it("breadcrumbs: Overview > page, nothing on the Overview itself", () => {
    mockPath = "/ar/plan";
    expect(renderToString(<Breadcrumbs locale="ar" labels={{ "/plan": "الخطة" }} home="نظرة عامة" />)).toMatch(/نظرة عامة[\s\S]*الخطة/);
    mockPath = "/en";
    expect(renderToString(<Breadcrumbs locale="en" labels={{ "/plan": "Plan" }} home="Overview" />)).toBe("");
  });
  it("every new message namespace exists in both languages with the same keys", () => {
    for (const ns of ["signUp", "onboard", "planUi", "toolsUi", "checklist", "hints"]) {
      expect(Object.keys((en as Record<string, object>)[ns] ?? {}).sort()).toEqual(Object.keys((ar as Record<string, object>)[ns] ?? {}).sort());
      expect(Object.keys((en as Record<string, object>)[ns]!).length).toBeGreaterThan(3);
    }
  });
});

import { TrialBanner } from "./trial-banner";
describe("trial banner (en/ar)", () => {
  const labels = (l: "en" | "ar") => ({ daysLeft: (l === "en" ? en : ar).planUi.trialDaysLeft, cta: (l === "en" ? en : ar).planUi.trialCta, ended: (l === "en" ? en : ar).planUi.trialEnded, upgrade: (l === "en" ? en : ar).planUi.upgradeLink });
  it("shows days left; the upgrade / key CTA appears only from day 5", () => {
    const early = renderToString(<TrialBanner trial={{ state: "active", daysLeft: 6, day: 2, cta: false }} labels={{ ...labels("en"), daysLeft: "Trial: 6 days left" }} href="/dashboard/plan" />);
    expect(early).toContain("Trial: 6 days left"); expect(early).not.toContain("trial-cta");
    for (const day of [5, 7]) {
      const h = renderToString(<TrialBanner trial={{ state: "active", daysLeft: 8 - day, day, cta: true }} labels={{ ...labels("ar"), daysLeft: "x" }} href="/ar/dashboard/plan" />);
      expect(h).toContain("trial-cta"); expect(h).toContain(ar.planUi.trialCta); expect(h).toContain('href="/ar/dashboard/plan"');
    }
  });
  it("after the trial it says so and offers upgrade; both languages carry every trial string", () => {
    const h = renderToString(<TrialBanner trial={{ state: "expired", daysLeft: 0, day: 0, cta: false }} labels={labels("en")} href="/dashboard/plan" />);
    expect(h).toContain("trial has ended"); expect(h).toContain("Upgrade");
    for (const k of ["trialDaysLeft", "trialCta", "trialEnded", "verifyPrompt", "verifyButton", "verifySent", "verifyDevLink", "verifyFailed"] as const) { expect(en.planUi[k]).toBeTruthy(); expect(ar.planUi[k]).toBeTruthy(); }
  });
});
