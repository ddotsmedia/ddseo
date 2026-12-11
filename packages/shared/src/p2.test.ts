import { describe, it, expect } from "vitest";
import * as S from "./index.js";

const snap = (o: Partial<S.PageSnapshot> = {}): S.PageSnapshot => ({ fetched: true, status: 200, title: "Home", metaDescription: "Desc", metaRobots: "index,follow", canonical: "https://a.com/", noindex: false, schemaTypes: ["Organization", "WebSite"], ...o });

describe("site monitor", () => {
  it("first snapshot is a baseline; changes produce graded events", () => {
    expect(S.diffSnapshot("https://a.com/", undefined, snap())).toEqual([]);
    const kinds = (b: Partial<S.PageSnapshot>) => S.diffSnapshot("https://a.com/", snap(), snap(b)).map((e) => e.kind);
    expect(kinds({})).toEqual([]);
    expect(kinds({ title: "New" })).toEqual(["title_changed"]);
    expect(kinds({ status: 404 })).toEqual(["status_changed"]);
    expect(S.diffSnapshot("https://a.com/", snap(), snap({ status: 500 }))[0]!.severity).toBe("critical");
    expect(kinds({ noindex: true, metaRobots: "noindex" })).toEqual(["noindex_added"]);
    expect(kinds({ schemaTypes: ["WebSite"] })).toEqual(["schema_removed"]);
    expect(S.diffSnapshot("https://a.com/", snap(), snap({ schemaTypes: [] }))[0]!.severity).toBe("high");
    expect(kinds({ canonical: "https://a.com/x" })).toEqual(["canonical_changed"]);
  });
  it("an unreachable page is one event, never a change of every field; unknown values never count as changes", () => {
    expect(S.diffSnapshot("u", snap(), snap({ fetched: false, status: null, title: null })).map((e) => e.kind)).toEqual(["page_unreachable"]);
    expect(S.diffSnapshot("u", snap({ fetched: false, status: null }), snap({ fetched: false, status: null }))).toEqual([]);
    expect(S.diffSnapshot("u", snap(), snap({ title: null, schemaTypes: null, noindex: null, metaRobots: null }))).toEqual([]);
  });
  it("only the own host and its www twin may be pinged", () => {
    expect(S.isOwnHost("https://example.com/a", "example.com")).toBe(true);
    expect(S.isOwnHost("https://www.example.com/", "example.com")).toBe(true);
    expect(S.isOwnHost("https://evil.com/", "example.com")).toBe(false);
    expect(S.isOwnHost("https://example.com.evil.com/", "example.com")).toBe(false);
    expect(S.isOwnHost("https://sub.example.com/", "example.com")).toBe(false);
    expect(S.isOwnHost("http://127.0.0.1/", "example.com")).toBe(false);
    expect(S.isOwnHost("ftp://example.com/", "example.com")).toBe(false);
    expect(S.isOwnHost("https://user:pw@example.com/", "example.com")).toBe(false);
  });
  it("expiry steps announce once per step and escalate", () => {
    expect([40, 30, 20, 14, 10, 7, 5, 3, 2, 1, 0, -1].map(S.expiryStep)).toEqual([null, 30, 30, 14, 14, 7, 7, 3, 3, 1, 1, 0]);
    expect(S.expiryStep(null)).toBeNull();
    expect(S.expiryEvent("ssl_expiring", "a.com", 25, undefined)?.severity).toBe("medium");
    expect(S.expiryEvent("ssl_expiring", "a.com", 20, 30)).toBeNull();
    expect(S.expiryEvent("ssl_expiring", "a.com", 12, 30)?.detail).toMatchObject({ step: 14 });
    expect(S.expiryEvent("domain_expiring", "a.com", 2, 7)?.severity).toBe("critical");
    expect(S.expiryEvent("ssl_expiring", "a.com", 90, undefined)).toBeNull();
  });
  it("uptime: no checks is unknown; down after two failures; recovery after", () => {
    const now = new Date("2026-12-11T12:00:00Z");
    expect(S.uptimeSummary([], now, 7)).toMatchObject({ checks: 0, upPct: null });
    const rows = [{ ok: true, ms: 100, checked_at: "2026-12-11T11:00:00Z" }, { ok: false, ms: null, checked_at: "2026-12-11T10:00:00Z" }, { ok: true, ms: 300, checked_at: "2026-12-01T10:00:00Z" }];
    expect(S.uptimeSummary(rows, now, 7)).toMatchObject({ checks: 2, upPct: 50, avgMs: 100 });
    expect(S.uptimeTransition([{ ok: false }, { ok: true }])).toBeNull();
    expect(S.uptimeTransition([{ ok: false }, { ok: false }, { ok: true }])).toBe("down");
    expect(S.uptimeTransition([{ ok: false }, { ok: false }, { ok: false }])).toBeNull();
    expect(S.uptimeTransition([{ ok: true }, { ok: false }, { ok: false }])).toBe("recovered");
  });
});

describe("migration assistant", () => {
  const oldP: S.MigPage[] = [{ url: "https://a.com/blog/seo-tips", title: "10 SEO tips for Dubai shops" }, { url: "https://a.com/about", title: "About" }, { url: "https://a.com/zzz-unrelated", title: "Zzz" }, { url: "https://a.com/products/blue-shoes.html", title: "Blue shoes" }];
  const newP: S.MigPage[] = [{ url: "https://b.com/about", title: "About us" }, { url: "https://b.com/articles/seo-tips-dubai", title: "10 SEO tips for Dubai shops" }, { url: "https://b.com/shop/blue-shoes", title: "Blue shoes | Shop" }];
  it("maps by path, title and path similarity; low confidence maps to nothing", () => {
    const m = S.buildRedirectMap(oldP, newP), by = (u: string) => m.find((r) => r.from.endsWith(u))!;
    expect(by("/about")).toMatchObject({ to: "https://b.com/about", method: "same_path", confidence: 1 });
    expect(by("/blog/seo-tips").to).toBe("https://b.com/articles/seo-tips-dubai");
    expect(by("blue-shoes.html").to).toBe("https://b.com/shop/blue-shoes");
    expect(by("/zzz-unrelated")).toMatchObject({ to: null, method: "none" });
  });
  it("simhash similarity counts bits and treats missing as unknown", () => {
    expect(S.simhashSimilarity("0000000000000000", "0000000000000000")).toBe(1);
    expect(S.simhashSimilarity("ffffffffffffffff", "0000000000000000")).toBe(0);
    expect(S.simhashSimilarity(null, "00")).toBeNull();
    expect(S.simhashSimilarity("0000000000000000", "00000000000000ff")).toBeCloseTo(1 - 8 / 64);
  });
  it("compares crawls and lists lost-traffic risks sorted by clicks", () => {
    const before: S.MigPage[] = [{ url: "/a", status: 200, title: "A", noindex: false }, { url: "/b", status: 200, title: "B" }, { url: "/c", status: 200 }, { url: "/d", status: 200, noindex: false }];
    const after: S.MigPage[] = [{ url: "/a", status: 200, title: "A2", noindex: false }, { url: "/c", status: 404 }, { url: "/d", status: 200, noindex: true }, { url: "/new", status: 200 }];
    const d = S.compareCrawls(before, after);
    expect(d).toMatchObject({ lost: ["/b"], added: ["/new"], newlyNoindex: ["/d"], unchanged: 0 });
    expect(d.statusChanged).toEqual([{ url: "/c", before: 200, after: 404 }]);
    expect(d.titleChanged).toEqual([{ url: "/a", before: "A", after: "A2" }]);
    const risks = S.lostTrafficRisks([{ page: "/b", clicks: 50, impressions: 900 }, { page: "/c", clicks: 80, impressions: 1000 }, { page: "/d", clicks: 5, impressions: 40 }, { page: "/a", clicks: 99, impressions: 1 }, { page: "/zero", clicks: 0, impressions: 10 }], after);
    expect(risks.map((r) => [r.url, r.reason])).toEqual([["/c", "error_status"], ["/b", "missing_in_new_crawl"], ["/d", "noindex"]]);
    const mapped = S.lostTrafficRisks([{ page: "/b", clicks: 50, impressions: 9 }, { page: "/q", clicks: 3, impressions: 9 }], after, [{ from: "/b", to: "/a" } as S.MapRow, { from: "/q", to: null } as S.MapRow]);
    expect(mapped.map((r) => [r.url, r.reason])).toEqual([["/q", "no_redirect_target"]]);
  });
  it("renders redirect rules only for confident, unambiguous rows", () => {
    const rows = [{ from: "https://a.com/x.html", to: "https://b.com/x", ambiguous: false }, { from: "https://a.com/y", to: "https://b.com/y", ambiguous: true }, { from: "https://a.com/z", to: null, ambiguous: false }] as S.MapRow[];
    expect(S.redirectRules(rows, "apache")).toBe("Redirect 301 /x.html https://b.com/x\n");
    expect(S.redirectRules(rows, "nginx")).toBe("rewrite ^/x\\.html$ https://b.com/x permanent;\n");
  });
});

describe("content checker", () => {
  const draft = `# How to choose a CRM in Dubai\n\nChoose a CRM by listing the three tasks your team repeats every day, then test two tools on exactly those tasks for a week. Price matters less than fit.\n\n## What is a CRM?\n\nA CRM stores customer contacts and history in one place.\n\n## How much does a CRM cost?\n\nFrom free plans to about 50 dollars per user a month.\n\n## Do I need one?\n\nIf you track leads in spreadsheets, yes.`;
  it("passes a well-formed draft and gives no score", () => {
    const items = S.checkContent(S.docFromText(draft));
    const st = (id: string) => items.find((i) => i.id === id)?.status;
    expect(st("h1")).toBe("pass"); expect(st("answer-first")).toBe("pass"); expect(st("question-headings")).toBe("pass"); expect(st("short-answers")).toBe("pass");
    expect(st("terms-vs-results")).toBe("unknown");   // nothing is guessed without pages to compare
    expect(items.some((i) => "score" in i)).toBe(false);
  });
  it("flags warm-ups, no headings and missing terms against competitor text", () => {
    const bad = S.checkContent(S.docFromText("In today's fast world, many businesses wonder about software. ".repeat(3)), { competitorTexts: ["Salesforce HubSpot pipeline automation integrates with Zapier. Salesforce HubSpot pipeline.", "HubSpot pipeline Salesforce reports"] });
    expect(bad.find((i) => i.id === "h1")!.status).toBe("fail");
    expect(bad.find((i) => i.id === "answer-first")!.status).toBe("fail");
    const t = bad.find((i) => i.id === "terms-vs-results")!;
    expect(t.status).toBe("fail"); expect(t.items).toContain("hubspot");
  });
  it("suggests schema from the content", () => {
    expect(S.suggestSchema(S.docFromText(draft)).type).toBe("FAQPage");
    expect(S.suggestSchema(S.docFromText("# Blue shoes\n\nBuy blue shoes for AED 199 today.")).type).toBe("Product");
    expect(S.suggestSchema(S.docFromText("# Guide\n\nSome text.")).type).toBe("Article");
  });
  it("Arabic: dir/lang, numerals and punctuation", () => {
    const ar = "# دليل اختيار نظام إدارة العملاء\n\nاختر النظام بحسب المهام اليومية لفريقك ثم جرّب أداتين لمدة أسبوع كامل قبل القرار النهائي في الشركة. السعر 100 و ٢٠٠ ريال، هل هذا مناسب?";
    const doc = { ...S.docFromText(ar), lang: "en", dir: "ltr" };
    const items = S.checkContent(doc), st = (id: string) => items.find((i) => i.id === id)?.status;
    expect(st("rtl")).toBe("fail"); expect(st("numerals")).toBe("fail"); expect(st("punctuation")).toBe("info");
    expect(S.checkContent({ ...doc, lang: "ar", dir: "rtl" }).find((i) => i.id === "rtl")!.status).toBe("pass");
    expect(S.checkContent(S.docFromText("# English only\n\nHello there friend.")).some((i) => i.id === "rtl")).toBe(false);
  });
});

describe("arabic helpers", () => {
  it("normalises for matching", () => { expect(S.normaliseArabic("أَحْمَد")).toBe(S.normaliseArabic("احمد")); expect(S.normaliseArabic("مدرسة")).toBe(S.normaliseArabic("مدرسه")); });
  it("suggests spelling variants in both directions, never the brand itself", () => {
    const v = S.brandVariants("Al Noor Dental");
    expect(v.some((x) => x.script === "transliterated" && /[؀-ۿ]/.test(x.alias))).toBe(true);
    expect(v.map((x) => x.alias)).toContain("AlNoorDental");
    expect(v.map((x) => x.alias)).not.toContain("Al Noor Dental");
    const a = S.brandVariants("مركز النور");
    expect(a.some((x) => x.script === "transliterated" && /^[a-z ]+$/.test(x.alias))).toBe(true);
    expect(S.brandVariants("")).toEqual([]);
    expect(S.swapBrand("best Acme dentist", "Acme", "أكمي")).toBe("best أكمي dentist");
    expect(S.swapBrand("x", "Acme", "y")).toBeNull();
  });
  it("counts script and mixed numerals", () => { const s = S.scriptStats("مرحبا ١٢٣ hello 456 world"); expect(s.mixedNumerals).toBe(true); expect(s.arabicWords).toBe(1); });
});

describe("opportunity sizing", () => {
  it("CTR curve decreases and is bounded", () => { const c = [1, 2, 3, 5, 10, 11, 20, 30, 80].map(S.ctrAt); for (let i = 1; i < c.length; i++) expect(c[i]!).toBeLessThanOrEqual(c[i - 1]!); expect(S.ctrAt(0)).toBe(0); expect(S.ctrAt(NaN)).toBe(0); });
  it("sizes a range, scales GSC to 30 days, skips unknowns and top-3 keywords, sorts by size", () => {
    const rows = S.rankOpportunities([
      { keyword: "a", position: 8, impressions: 2800, windowDays: 28 },       // 3000/month
      { keyword: "b", position: 15, volume: 500 },
      { keyword: "c", position: 2, impressions: 9999 },                      // already top 3
      { keyword: "d", position: null, impressions: 9999 },                   // unknown position
      { keyword: "e", position: 9 },                                         // no demand
    ]);
    expect(rows.map((r) => r.keyword)).toEqual(["a", "b"]);
    expect(rows[0]).toMatchObject({ basis: "search_console", demand: 3000, info_class: "estimated" });
    expect(rows[0]!.extraClicksLow).toBe(Math.round(3000 * (S.ctrAt(3) - S.ctrAt(8)))); expect(rows[0]!.extraClicksHigh).toBeGreaterThan(rows[0]!.extraClicksLow);
    expect(rows[1]!.basis).toBe("search_volume");
    expect(S.OPPORTUNITY_METHODOLOGY.en).toMatch(/Estimated/);
    expect(S.opportunityPriority(0)).toBe(1); expect(S.opportunityPriority(10_000)).toBe(100);
  });
});

describe("competitor watch", () => {
  it("finds new URLs, rank jumps and new citations", () => {
    expect(S.newUrls(new Set(["a", "b"]), ["a", "c", "c", "d"])).toEqual(["c", "d"]);
    const j = S.competitorRankJumps("seo", [{ domain: "x.com", rank: 8 }, { domain: "y.com", rank: 4 }, { domain: "z.com", rank: 5 }], [{ domain: "x.com", rank: 2 }, { domain: "y.com", rank: 9 }], ["x.com", "y.com", "z.com", "w.com"]);
    expect(j.map((x) => [x.domain, x.kind])).toEqual([["x.com", "entered_top3"], ["y.com", "jump_down"], ["z.com", "dropped_out"]].filter((r) => r[0] !== "z.com" || true));
    const c = S.newCompetitorCitations([{ promptId: "p1", surface: "chatgpt", citedDomains: ["x.com"], observedAt: "" }], [{ promptId: "p1", surface: "chatgpt", citedDomains: ["x.com", "y.com"], observedAt: "" }, { promptId: "p2", surface: "claude", citedDomains: ["x.com"], observedAt: "" }], ["x.com", "y.com"]);
    expect(c).toEqual([{ domain: "x.com", count: 1, surfaces: ["claude"] }, { domain: "y.com", count: 1, surfaces: ["chatgpt"] }]);
    expect(S.competitorDigestText({ newPages: [{ domain: "x.com", count: 2, sample: ["https://x.com/p"] }], rankJumps: [], citations: [] }, "ar")[0]).toContain("x.com");
  });
  it("update markers", () => {
    const u: S.SearchUpdate[] = [{ starts_on: "2024-03-05", name: "Mar", kind: "core" }, { starts_on: "2024-08-15", name: "Aug", kind: "core" }];
    expect(S.updatesInRange(u, "2024-03-01", "2024-04-01").map((x) => x.name)).toEqual(["Mar"]);
    expect(S.updateNear(u, "2024-03-12")?.name).toBe("Mar"); expect(S.updateNear(u, "2024-05-01")).toBeNull(); expect(S.updateNear(u, "2024-02-01")).toBeNull();
  });
});

describe("board", () => {
  it("move rules protect verification", () => {
    expect(S.moveRule({ status: "todo", hasFinding: true }, "in_progress")).toEqual({ allowed: true, status: "in_progress" });
    expect(S.moveRule({ status: "in_progress", hasFinding: true }, "done").allowed).toBe(false);
    expect(S.moveRule({ status: "in_progress", hasFinding: true }, "verify").allowed).toBe(false);
    expect(S.moveRule({ status: "in_progress", hasFinding: false }, "done")).toEqual({ allowed: true, status: "done" });
    expect(S.moveRule({ status: "in_progress", hasFinding: false }, "verify").allowed).toBe(false);
    expect(S.moveRule({ status: "done", hasFinding: false }, "todo")).toEqual({ allowed: true, status: "todo" });
    expect(S.moveRule({ status: "failed_verification", hasFinding: true }, "in_progress")).toEqual({ allowed: true, status: "in_progress" });
    expect(S.moveRule({ status: "awaiting_verification", hasFinding: true }, "todo").allowed).toBe(false);
    expect(S.moveRule({ status: "verified", hasFinding: true }, "todo").allowed).toBe(false);
    expect(S.columnOf("failed_verification")).toBe("verify"); expect(S.columnOf("verified")).toBe("done"); expect(S.columnOf("done")).toBe("done");
  });
  it("exports each tool's import layout and neutralises spreadsheet formulas", () => {
    const cards: S.BoardCardRow[] = [{ id: "1", title: "=HYPERLINK(\"x\")", status: "in_progress", dueDate: "2026-12-20", assignee: "a@b.com", severity: "critical", priority: 80, notes: "n" }];
    expect(S.boardCsv(cards, "trello").split("\r\n")[0]).toBe("Card Name,Card Description,List,Due Date,Members,Labels");
    expect(S.boardCsv(cards, "asana").split("\r\n")[0]).toBe("Name,Description,Assignee Email,Due Date,Section/Column,Priority");
    expect(S.boardCsv(cards, "jira").split("\r\n")[1]).toContain("Highest");
    expect(S.boardCsv(cards, "csv").split("\r\n")[1]).toContain("'=HYPERLINK");
    expect(S.boardCsv([], "csv")).toBe("");
    expect(S.boardWebhookPayload(cards, "jira")[0]).toMatchObject({ fields: { priority: { name: "Highest" } } });
  });
});

describe("webhooks, API keys, referral", () => {
  it("signs and verifies; rejects tampering", () => {
    const sig = S.signWebhook("whsec_x", "123", '{"a":1}');
    expect(S.verifyWebhook("whsec_x", "123", '{"a":1}', `sha256=${sig}`)).toBe(true);
    expect(S.verifyWebhook("whsec_x", "123", '{"a":2}', sig)).toBe(false);
    expect(S.verifyWebhook("other", "123", '{"a":1}', sig)).toBe(false);
  });
  it("endpoint URLs: https only, chat hooks on their vendor's host only", () => {
    expect(S.endpointUrlProblem("webhook", "https://hooks.zapier.com/x")).toBeNull();
    expect(S.endpointUrlProblem("webhook", "http://example.com/x")).not.toBeNull();
    expect(S.endpointUrlProblem("webhook", "https://u:p@example.com/x")).not.toBeNull();
    expect(S.endpointUrlProblem("slack", "https://hooks.slack.com/services/T/B/x")).toBeNull();
    expect(S.endpointUrlProblem("slack", "https://evil.com/services/T/B/x")).not.toBeNull();
    expect(S.endpointUrlProblem("slack", "https://hooks.slack.com.evil.com/x")).not.toBeNull();
    expect(S.endpointUrlProblem("gchat", "https://chat.googleapis.com/v1/spaces/x/messages?key=k")).toBeNull();
    expect(S.endpointUrlProblem("teams", "https://contoso.webhook.office.com/webhookb2/x")).toBeNull();
    expect(S.endpointUrlProblem("teams", "https://internal.local/x")).not.toBeNull();
  });
  it("chat lines in both languages", () => { expect(S.chatLine({ event: "rank.changed", data: { keyword: "k", from: 5, to: 9 } }, "P", "en")).toContain("moved 5 -> 9"); expect(S.chatLine({ event: "crawl.completed", data: { pages: 3 } }, "P", "ar")).toContain("اكتمل"); });
  it("API keys: shape, hash, uniqueness; the OpenAPI document lists the read endpoints", () => {
    const a = S.newApiKey(), b = S.newApiKey();
    expect(S.API_KEY_RE.test(a.key)).toBe(true); expect(a.key).not.toBe(b.key); expect(a.hash).toBe(S.hashApiKey(a.key)); expect(a.hash).not.toContain(a.key.slice(-10));
    const spec = S.openApiSpec("https://x.com");
    expect(Object.keys(spec.paths)).toEqual(expect.arrayContaining(["/api/v1/projects", "/api/v1/projects/{projectId}/findings", "/api/v1/projects/{projectId}/ranks", "/api/v1/projects/{projectId}/ai-metrics"]));
  });
  it("referral codes", () => { const c = S.makeReferralCode(); expect(S.isReferralCode(c)).toBe(true); expect(S.normaliseReferralCode(" ab-cd ")).toBe("ABCD"); expect(S.isReferralCode("abc")).toBe(false); });
});
