import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push() {}, refresh() {} }), usePathname: () => "/en/welcome" }));
vi.mock("next-intl", () => ({ useLocale: () => "en", useTranslations: () => (k: string) => k }));

import { explain, type InstantCheck } from "@/lib/instant-text";
import { DataTable, Dialog } from "./admin-table";
import { Stat, BarChart, DetailTabs, tableLabels, weekCaption } from "./admin-server";
import { InstantCheck as InstantCheckForm } from "./instant-check";
import { LocaleToggle } from "./shell-client";
import { Explainer } from "./public-sections";

const c = (id: InstantCheck["id"], status: InstantCheck["status"], facts: InstantCheck["facts"] = {}): InstantCheck => ({ id, status, facts });
const JARGON = /\b(robots\.txt|noindex|json-ld|canonical|serp|crawl budget|http 2)\b/i;

describe("instant check wording", () => {
  it("every id and status has an English and Arabic sentence; Arabic is real Arabic", () => {
    const ids: InstantCheck["id"][] = ["indexable", "ai_crawlers", "title_meta", "mobile_speed", "schema"];
    for (const id of ids) for (const status of ["good", "warn", "bad", "unknown"] as const) {
      const f = { httpStatus: 404, noindex: false, robotsBlocked: false, blocked: 2, total: 7, titleLength: 5, descriptionLength: 0, responseMs: 1200, pageKb: 400, viewport: true, types: "Organization", count: 1 };
      for (const l of ["en", "ar"] as const) { const e = explain(c(id, status, f), l); expect(e.title.length).toBeGreaterThan(8); expect(e.text.length).toBeGreaterThan(5); expect(e.text).not.toMatch(/undefined|NaN|null/); }
      expect(explain(c(id, status, f), "ar").title).toMatch(/[؀-ۿ]/);
    }
  });
  it("first-view text is plain: short sentences, no jargon in titles", () => {
    for (const id of ["indexable", "ai_crawlers", "title_meta", "mobile_speed", "schema"] as const) expect(explain(c(id, "good", { total: 7, blocked: 0, responseMs: 100, pageKb: 10, types: "Org" }), "en").title).not.toMatch(JARGON);
  });
  it("speed says it is an estimate; the facts drive the text", () => {
    expect(explain(c("mobile_speed", "good", { responseMs: 250, pageKb: 90 }), "en").text).toMatch(/250 ms.*estimated/);
    expect(explain(c("ai_crawlers", "warn", { blocked: 2, total: 7 }), "en").text).toContain("2 of 7");
    expect(explain(c("indexable", "bad", { noindex: true }), "en").text).toMatch(/not to list/);
  });
});

describe("home-page pieces render in both languages", () => {
  it("instant check: field, button, trust ticks", () => {
    const en = renderToString(<InstantCheckForm locale="en" />), ar = renderToString(<InstantCheckForm locale="ar" />);
    expect(en).toContain("Free check"); expect(en).toContain("Free, no card"); expect(en).toContain("example.com");
    expect(ar).toMatch(/فحص مجاني/); expect(ar).toContain("بلا بطاقة");
  });
  it("explainer: SEO, AEO and GEO, each with an example", () => {
    const en = renderToString(<Explainer locale="en" />);
    for (const k of ["SEO", "AEO", "GEO"]) expect(en).toContain(k);
    expect((en.match(/Example:/g) ?? []).length).toBe(3);
    expect((renderToString(<Explainer locale="ar" />).match(/مثال:/g) ?? []).length).toBe(3);
  });
  it("language toggle is a real link to the other language", () => {
    const html = renderToString(<LocaleToggle locale="en" label="العربية" prominent />);
    expect(html).toContain('href="/ar/welcome"'); expect(html).toContain('lang="ar"'); expect(html).toContain("btn-on-dark");
  });
});

describe("admin table", () => {
  const rows = [{ id: "r1", email: "a@x.test", state: "pending" }, { id: "r2", email: "b@x.test", state: "approved" }];
  const cols = [{ key: "email", label: "Email" }, { key: "state", label: "State", type: "badge" as const }];
  const L = tableLabels("en");
  it("renders a table for desktop and one card per row for phones", () => {
    const html = renderToString(<DataTable labels={L} cols={cols} rows={rows} />);
    expect(html).toContain("<table"); expect(html).toContain('data-testid="admin-cards"'); expect(html).toContain("hidden overflow-x-auto"); expect(html).toContain("md:hidden");
    expect((html.match(/a@x\.test/g) ?? []).length).toBe(2);   // once in the table, once in the card
  });
  it("shows checkboxes only when bulk actions exist", () => {
    expect(renderToString(<DataTable labels={L} cols={cols} rows={rows} />)).not.toContain('type="checkbox"');
    const html = renderToString(<DataTable labels={L} cols={cols} rows={rows} bulk={[{ label: "Approve selected", path: "/x" }]} />);
    expect((html.match(/type="checkbox"/g) ?? []).length).toBeGreaterThanOrEqual(3);
  });
  it("non-destructive actions have no confirm step in the markup; destructive ones carry their own dialog text only when opened", () => {
    const html = renderToString(<DataTable labels={L} cols={cols} rows={rows} actions={[{ label: "Approve", path: "/a", undo: true }, { label: "Disable", path: "/d", danger: true, confirm: "plain words" }]} />);
    expect(html).toContain("Approve"); expect(html).toContain("Disable"); expect(html).not.toContain("plain words"); expect(html).not.toContain('data-testid="admin-dialog"');
  });
  it("dialog is labelled and has Cancel and the action", () => {
    const html = renderToString(<Dialog title="Disable" text="This signs the user out." okLabel="Disable" cancelLabel="Cancel" danger onOk={() => {}} onCancel={() => {}} />);
    expect(html).toContain('aria-labelledby="adm-dlg-h"'); expect(html).toContain("This signs the user out."); expect(html).toContain("Cancel");
  });
});

describe("admin explanations", () => {
  it("chart caption is one sentence with the change", () => {
    const up = [...Array(7).fill({ n: 1 }), ...Array(7).fill({ n: 2 })];
    expect(weekCaption(up, "sign-ups", "تسجيلاً", "en")).toBe("14 sign-ups in the last 7 days, up from 7 the 7 days before.");
    expect(weekCaption([...up].reverse(), "sign-ups", "تسجيلاً", "en")).toContain("down from 14");
    expect(weekCaption(Array(14).fill({ n: 1 }), "crawls", "عملية", "en")).toContain("the same as");
    expect(weekCaption(up, "sign-ups", "تسجيلاً", "ar")).toMatch(/[؀-ۿ]/);
  });
  it("stats and charts can carry a help tip; tabs mark the current one", () => {
    expect(renderToString(<Stat label="Signups" value={3} tip="New accounts today." />)).toContain("New accounts today.");
    const data = Array.from({ length: 14 }, (_, i) => ({ day: `2026-12-${String(i + 1).padStart(2, "0")}`, n: i }));
    const html = renderToString(<BarChart title="Signups" data={data} caption="a caption" tip="a tip" />);
    expect(html).toContain("a caption"); expect(html).toContain("a tip");
    const tabs = renderToString(<DetailTabs base="/en/admin/users/1" tabs={[["overview", "Overview"], ["emails", "Emails"]]} current="emails" label="x" />);
    expect(tabs).toContain('href="/en/admin/users/1?tab=emails"'); expect(tabs).toMatch(/is-active[^>]*aria-current="page"|aria-current="page"[^>]*is-active/);
  });
});
