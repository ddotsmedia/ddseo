import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard/monitor", useRouter: () => ({ refresh() {}, push() {} }), useSearchParams: () => new URLSearchParams("") }));

import { MonitorPanel, type MonitorData } from "./p2-monitor";
import { Board, type BoardData } from "./p2-board";
import { IntegrationsManager } from "./p2-integrations";
import { CompetitorWatchView, ContentChecker, MigrationTool, OpportunityList, BrandVariants } from "./p2-tools";
import { ReferralPanel, UpdateTimeline, TableCsv, csvOf } from "./p2-misc";
import { GUIDE, HELP_FOR } from "@/lib/guide-content";
import { tabGroups } from "@/lib/nav-config";
import { PUBLIC } from "@/lib/public-routes";
import { PUBLIC_PATHS } from "@/lib/seo";

const appDir = join(__dirname, "../app/[locale]/(app)"), pubDir = join(__dirname, "../app/[locale]/(public)");
const AR = /[؀-ۿ]/;
const monitor: MonitorData = { enabled: true, uptimeOn: true, extraPages: [], pageCap: 3, host: "ex.com", schedulers: false, pages: [{ url: "https://ex.com/", status: 200, title: "Home", fetched: true }], sslExpiresAt: null, domainExpiresAt: null, lastDailyAt: null, lastUptimeAt: null, uptime: { d7: { checks: 0, upPct: null, avgMs: null, lastDownAt: null }, d30: { checks: 4, upPct: 75, avgMs: 120, lastDownAt: null } }, events: [{ id: "1", url: "https://ex.com/", kind: "noindex_added", severity: "critical", text: { en: "noindex added", ar: "أُضيف noindex" }, created_at: "2026-12-11T00:00:00Z" }] };
const card = (id: string, o: object = {}) => ({ id, title: `Card ${id}`, status: "todo", column: "todo" as const, hasFinding: false, dueDate: null, assigneeId: null, assignee: null, severity: null, priority: 50, notes: null, comments: 0, overdue: false, ...o });
const board: BoardData = { columns: { todo: [card("a", { overdue: true, dueDate: "2020-01-01", severity: "critical" })], in_progress: [], verify: [card("b", { column: "verify", status: "awaiting_verification", hasFinding: true })], done: [] }, members: [{ userId: "u1", email: "a@b.com" }] };

describe("plan 2T UI: English and Arabic render with the same structure", () => {
  for (const locale of ["en", "ar"] as const) {
    it(`monitor, board, integrations, tools render in ${locale}`, () => {
      const ar = locale === "ar";
      const m = renderToString(<MonitorPanel org="o" project="p" locale={locale} data={monitor} />);
      expect(m).toContain('data-testid="monitor-panel"'); expect(m).toContain('data-testid="uptime-7"'); expect(m).toContain("—"); expect(m).toContain("75%");   // no checks = a dash, never 0%
      expect(m).toContain(ar ? "أُضيف noindex" : "noindex added"); expect(AR.test(m)).toBe(ar); expect(m).toContain("ex.com");
      const b = renderToString(<Board org="o" project="p" locale={locale} data={board} canWrite hooks={[{ id: "h", kind: "webhook", name: "Zap", host: "z.com" }]} />);
      for (const c of ["todo", "in_progress", "verify", "done"]) expect(b).toContain(`data-testid="col-${c}"`);
      expect(b).toContain('data-testid="board-add"'); expect(b).toContain('draggable="true"'); expect(b).toContain(ar ? "للتحقق" : "Verify"); expect(AR.test(b)).toBe(ar);
      expect(b).toContain("Trello (CSV)"); expect(b).toContain("Jira (CSV)");
      expect(renderToString(<Board org="o" project="p" locale={locale} data={board} canWrite={false} hooks={[]} />)).not.toContain('data-testid="board-add"');   // viewers cannot add
      const i = renderToString(<IntegrationsManager org="o" locale={locale} data={{ endpoints: [{ id: "e", kind: "slack", name: "Alerts", host: "hooks.slack.com", events: ["finding.created"], active: true, lastStatus: "ok", lastAt: null, failures: 0 }], keys: [{ id: "k", name: "Looker", prefix: "ddk_abc", last_used_at: null, revoked_at: null, created_at: "2026-12-11" }], sheets: [], projects: [{ id: "p", name: "Site" }], canManage: true, project: "p", base: "https://ddotsseo.com" }} />);
      for (const t of ["hooks", "api-keys", "looker", "sheets", "extension-card"]) expect(i, t).toContain(`data-testid="${t}"`);
      expect(i).toContain("hooks.slack.com"); expect(i).toContain("ddk_abc"); expect(i).not.toMatch(/secret.*whsec_/i); expect(AR.test(i)).toBe(ar);
      expect(renderToString(<IntegrationsManager org="o" locale={locale} data={{ endpoints: [], keys: [], sheets: [], projects: [], canManage: false, project: null, base: "" }} />)).not.toContain('data-testid="hook-form"');
      expect(renderToString(<ContentChecker org="o" locale={locale} />)).toContain('data-testid="content-checker"');
      expect(renderToString(<MigrationTool org="o" project="p" locale={locale} runs={[{ id: "r1", status: "completed", pages_crawled: 5, created_at: "2026-12-01T00:00:00Z" }]} />)).toContain('data-testid="migration-tool"');
      const o = renderToString(<OpportunityList org="o" project="p" locale={locale} data={{ methodology: { en: "Estimated, not measured", ar: "تقدير وليس قياسًا" }, items: [{ keyword: "crm", position: 8, demand: 3000, basis: "search_console", extraClicksLow: 100, extraClicksHigh: 700, url: null, hasAction: false }], unsized: [], sources: { searchConsole: true, rankTracker: false } }} />);
      expect(o).toContain(ar ? "تقديري" : "Estimated"); expect(o).toContain(ar ? "تقدير وليس قياسًا" : "Estimated, not measured");   // always labelled estimated, method one click away
      expect(renderToString(<OpportunityList org="o" project="p" locale={locale} data={{ methodology: { en: "", ar: "" }, items: [], unsized: [], sources: { searchConsole: false, rankTracker: false } }} />)).toContain('data-testid="opp-empty"');
      const w = renderToString(<CompetitorWatchView org="o" project="p" locale={locale} data={{ competitors: ["rival.com"], lastRunAt: null, lastStatus: null, newPages: [{ domain: "rival.com", count: 2, sample: ["https://rival.com/a"] }], rankJumps: [{ keyword: "k", domain: "rival.com", from: 9, to: 2, kind: "entered_top3" }], citations: [] }} />);
      expect(w).toContain("rival.com"); expect(AR.test(w)).toBe(ar);
      const v = renderToString(<BrandVariants org="o" project="p" locale={locale} data={{ brand: "Al Noor", existing: [{ alias: "Al Noor", script: "latin" }], suggestions: [{ alias: "النور", script: "transliterated", reason: "Arabic spelling" }], note: "generated" }} />);
      expect(v).toContain("النور"); expect(v).toContain('data-testid="brand-variants"');
      const r = renderToString(<ReferralPanel org="o" locale={locale} data={{ code: "ABCD2345", link: "https://ddotsseo.com/sign-up?ref=ABCD2345", days: 30, max: 12, rewarded: 1, creditDays: 30, claims: [{ id: "c", status: "rewarded", rewardDays: 30, claimedAt: "2026-12-01T00:00:00Z" }], referredBy: false, canManage: true }} />);
      expect(r).toContain("ABCD2345"); expect(r).toContain('data-testid="referral-claim"'); expect(AR.test(r)).toBe(ar);
      expect(renderToString(<ReferralPanel org="o" locale={locale} data={{ code: null, link: null, days: 30, max: 12, rewarded: 0, creditDays: 0, claims: [], referredBy: true, canManage: false }} />)).not.toContain('data-testid="referral-code"');
      expect(renderToString(<UpdateTimeline org="o" project="p" locale={locale} />)).toBe("");   // nothing until the data has loaded
    });
  }
  it("CSV helper neutralises formulas and quotes", () => {
    expect(csvOf([["a", "=SUM(1)"], ["b,c", 'he said "hi"']])).toBe("﻿a,'=SUM(1)\r\n\"b,c\",\"he said \"\"hi\"\"\"\r\n");
  });
  it("every new page exists, is in the navigation or a tab, and its help section exists", () => {
    for (const p of ["monitor", "migration", "content-check", "opportunities", "competitor-watch", "board", "integrations", "referral", "admin/updates"]) expect(existsSync(join(appDir, p.startsWith("admin") ? "." : "dashboard", ...p.split("/"), "page.tsx")), p).toBe(true);
    expect(existsSync(join(pubDir, "api-docs", "page.tsx"))).toBe(true); expect(PUBLIC.test("/api-docs")).toBe(true); expect(PUBLIC_PATHS).toContain("/api-docs");
    const tabs = tabGroups("en").flatMap((g) => g.tabs.map((t) => t.href));
    for (const p of ["/monitor", "/migration", "/content-check", "/opportunities", "/competitor-watch"]) expect(tabs, p).toContain(p);
    const ids = new Set(GUIDE.map((g) => g.id));
    for (const p of ["/monitor", "/migration", "/content-check", "/opportunities", "/competitor-watch", "/board", "/integrations", "/referral"]) expect(ids.has(HELP_FOR[p]!), p).toBe(true);
    for (const g of GUIDE) expect(AR.test(g.body.ar.join("")), g.id).toBe(true);
    const shell = readFileSync(join(__dirname, "shell.tsx"), "utf8");
    for (const p of ["/board", "/integrations", "/referral"]) expect(shell).toContain(`L("${p}")`);
    expect(shell).toContain("<TableCsv"); expect(shell).toContain("<PwaRegister");
  });
  it("PWA: manifest, service worker (offline page + push) and icons are in place", () => {
    const pub = join(__dirname, "../../public");
    for (const f of ["sw.js", "offline.html", "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png"]) expect(existsSync(join(pub, f)), f).toBe(true);
    const sw = readFileSync(join(pub, "sw.js"), "utf8");
    expect(sw).toContain("addEventListener(\"push\""); expect(sw).toContain("notificationclick"); expect(sw).toContain("/api/");   // API calls are never cached
    expect(readFileSync(join(__dirname, "../app/manifest.ts"), "utf8")).toMatch(/display: "standalone"/);
  });
});

describe("hydration safety (React #418)", () => {
  it("TableCsv renders nothing on the server and only touches the DOM after a delay, so it cannot race hydration", () => {
    expect(renderToString(<TableCsv locale="en" />)).toBe("");
    expect(renderToString(<TableCsv locale="en" />)).toBe(renderToString(<TableCsv locale="en" />));
    const src = readFileSync(join(__dirname, "p2-misc.tsx"), "utf8");
    const body = src.slice(src.indexOf("export function TableCsv"), src.indexOf("export function PwaRegister") > 0 ? src.indexOf("export function PwaRegister") : undefined);
    expect(body).toMatch(/setTimeout\(\(\) => document\.querySelectorAll/);
    expect(body).toMatch(/clearTimeout\(timer\)/);
  });
});
