import { describe, it, expect } from "vitest";
import { answerHistory, answerReady, aioPresence, assignTopic, citationCsv, citationOpportunities, paaTree, presenceChecklist, PRESENCE_PLATFORMS, promptSuggestions, questionExplorer, sentimentOf, snippetOpportunities, topicVisibility, whereYouAppear, type SerpRow } from "./visibility.js";

const row = (o: Partial<SerpRow> & { items?: SerpRow["items"] }): SerpRow => ({ topic: "seo", keyword: "seo dubai", engine: "google", device: "desktop", status: "ok", rank: 4, url: "https://a.test/x", items: [], observedAt: "2026-12-01", ...o });
const paa = (t: string, d?: string) => ({ rank: 3, type: "people_also_ask", title: t, ...(d ? { sources: [{ url: `https://${d}/`, domain: d }] } : {}) });

describe("A1 AEO", () => {
  it("explorer merges PAA, labs and GSC questions; ownAnswered is null without sources", () => {
    const q = questionExplorer([row({ items: [paa("What is SEO?", "a.test"), paa("How much does SEO cost?")] })], "a.test", { gsc: [{ query: "how to rank", impressions: 40 }, { query: "seo tools", impressions: 90 }], labs: [{ keyword: "why seo", volume: null }], topics: new Map([["seo", ["seo dubai"]]]) });
    expect(q.find((x) => x.question === "What is SEO?")).toMatchObject({ sources: ["paa"], ownAnswered: true, seenIn: 1 });
    expect(q.find((x) => x.question === "How much does SEO cost?")!.ownAnswered).toBeNull();
    expect(q.find((x) => x.question === "how to rank")!.sources).toEqual(["gsc"]);
    expect(q.find((x) => x.question === "why seo")).toMatchObject({ sources: ["labs"], volume: null, topic: "seo" });
    expect(q.some((x) => x.question === "seo tools")).toBe(false);
    expect(assignTopic("zzz", new Map([["seo", ["seo dubai"]]]))).toBe("");
  });
  it("PAA tree groups questions per keyword and skips failed checks", () => {
    const t = paaTree([row({ items: [paa("Q1", "b.test")] }), row({ keyword: "x", status: "failed", items: [paa("Q2")] })], "a.test");
    expect(t).toHaveLength(1);
    expect(t[0]!.questions[0]).toMatchObject({ question: "Q1", ownCited: false, answerDomains: ["b.test"] });
  });
  it("snippet opportunities need rank 2-10 and a snippet that is not yours", () => {
    const sn = (domain: string) => [{ rank: 0, type: "featured_snippet", domain, url: `https://${domain}/s` }];
    const r = snippetOpportunities([row({ rank: 5, items: sn("c.test") }), row({ keyword: "k2", rank: 1, items: sn("c.test") }), row({ keyword: "k3", rank: 12, items: sn("c.test") }), row({ keyword: "k4", rank: 6, items: sn("a.test") }), row({ keyword: "k5", rank: null, items: sn("c.test") }), row({ keyword: "k6", rank: 3, status: "failed", items: sn("c.test") })], "a.test");
    expect(r.opportunities.map((o) => o.keyword)).toEqual(["seo dubai"]);
    expect(r).toMatchObject({ owned: 1, checked: 5 });
  });
  it("AI Overview presence and citation", () => {
    const a = aioPresence([row({ items: [{ rank: 1, type: "ai_overview", sources: [{ url: "u", domain: "a.test" }] }] }), row({ keyword: "n", items: [] })], "a.test");
    expect(a.find((x) => x.keyword === "seo dubai")).toMatchObject({ shown: true, ownCited: true });
    expect(a.find((x) => x.keyword === "n")).toMatchObject({ shown: false, ownCited: false });
  });
  it("answer-ready checklist: unknown for unmeasured signals, never a score", () => {
    const c = answerReady({ url: "u", title: "t", schemaTypes: ["FAQPage"], signals: { questionHeadings: 2, questionAnswerWords: [40, 5], wordCount: 800 } });
    const by = Object.fromEntries(c.map((x) => [x.id, x.state]));
    expect(by).toMatchObject({ "question-headings": "pass", "short-answer": "pass", "faq-schema": "pass", "not-thin": "pass", summary: "unknown", author: "unknown", dated: "unknown" });
    expect(answerReady({ url: "u", title: null, schemaTypes: [], signals: null }).filter((x) => x.state === "unknown").length).toBeGreaterThan(4);
    expect(answerReady({ url: "u", title: null, schemaTypes: [], signals: { questionHeadings: 0 } }).find((x) => x.id === "short-answer")!.state).toBe("unknown");
  });
});

describe("G1 prompt tracker gaps", () => {
  it("sentiment reads only brand sentences; null when not mentioned", () => {
    expect(sentimentOf("Acme is a trusted and excellent agency. Other firms exist.", ["Acme"])).toBe("positive");
    expect(sentimentOf("Acme is a leading name but has problems.", ["Acme"])).toBe("neutral");
    expect(sentimentOf("Acme has complaints and poor support.", ["Acme"])).toBe("negative");
    expect(sentimentOf("Best agencies in Dubai include Beta.", ["Acme"])).toBeNull();
    expect(sentimentOf("شركة أكمي هي الأفضل وموثوق بها.", ["أكمي"])).toBe("positive");
    expect(sentimentOf(null, ["Acme"])).toBeNull();
  });
  it("answer history diffs consecutive answers", () => {
    const d = answerHistory([
      { observedAt: "d1", mentionsBrand: false, mentions: ["B"], citedDomains: ["x.test"], sentiment: null, text: "Beta is good" },
      { observedAt: "d2", mentionsBrand: true, mentions: ["B", "Acme"], citedDomains: ["y.test"], sentiment: "positive", text: "Acme and Beta are good" },
    ]);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ brand: "gained", citedAdded: ["y.test"], citedRemoved: ["x.test"], mentionsAdded: ["acme"], sentiment: { from: null, to: "positive" } });
    expect(d[0]!.wordsChanged).toBeGreaterThan(0);
    expect(answerHistory([])).toEqual([]);
  });
  it("prompt suggestions skip existing prompts, use questions, en and ar", () => {
    const s = promptSuggestions({ keywords: ["seo agency", "how to rank"], questions: ["What is AEO"], region: "AE", lang: "en", existing: ["What are the best seo agency in the UAE?"] });
    expect(s.map((x) => x.text)).toEqual(["What is AEO?", "Can you recommend seo agency in the UAE?", "how to rank?"]);
    expect(promptSuggestions({ keywords: ["وكالة سيو"], questions: [], region: "SA", lang: "ar", existing: [] })[0]!.text).toContain("السعودية");
  });
});

describe("G2 citation opportunities", () => {
  const ans = (prompt: string, domains: string[], surface = "chatgpt") => ({ prompt, topic: "seo", surface, citations: domains.map((d) => ({ url: `https://${d}/p`, domain: d })) });
  it("lists cited domains where you are absent; skips own, competitors and answers that cite you", () => {
    const o = citationOpportunities([ans("p1", ["blog.test", "rival.test", "a.test"]), ans("p2", ["blog.test", "medium.com", "rival.test"], "gemini"), ans("p3", ["other.test", "a.test"])], "a.test", ["rival.test"]);
    expect(o.map((x) => x.domain)).toEqual(["blog.test", "medium.com"]);
    expect(o[0]).toMatchObject({ answers: 1, surfaces: ["gemini"], competitorsCitedWith: ["rival.test"] });
    expect(o[1]!.type).toBe("publishing");
    expect(citationCsv(o).split("\r\n")[0]).toContain("outreach_status");
    expect(citationCsv([]).startsWith("domain,")).toBe(true);
  });
});

describe("S4 presence checklist", () => {
  it("covers 10 platforms; found is unknown until sameAs or you say so", () => {
    expect(PRESENCE_PLATFORMS).toHaveLength(10);
    const r = presenceChecklist(["https://www.linkedin.com/company/acme", "https://x.com/acme"], [{ platform: "tiktok", profile_url: null, found: false, name_ok: null, description_ok: null, last_activity: null, checked_at: null }, { platform: "instagram", profile_url: "https://instagram.com/a", found: true, name_ok: true, description_ok: false, last_activity: "2026-11-30", checked_at: "2026-12-01" }], "a.test");
    const by = Object.fromEntries(r.map((x) => [x.id, x]));
    expect(by.linkedin).toMatchObject({ found: true, foundBy: "sameAs", linkedFromSite: true });
    expect(by.facebook).toMatchObject({ found: null, foundBy: null, linkedFromSite: false });
    expect(by.tiktok!.found).toBe(false);
    expect(by.instagram).toMatchObject({ found: true, foundBy: "you", descriptionOk: false, lastActivity: "2026-11-30" });
    expect(by.website!.found).toBe(true);
    expect(by.wikidata!.activityPublic).toBe(false);
    expect(presenceChecklist(null, [], "a.test").find((x) => x.id === "x")!.linkedFromSite).toBeNull();
  });
});

describe("S5 where you can appear + S1 topic visibility", () => {
  const items = [{ rank: 1, type: "ai_overview", sources: [{ url: "u", domain: "a.test" }] }];
  const serps = [row({ items, rank: 3 }), row({ engine: "bing", rank: null, keyword: "b" }), row({ topic: "other", keyword: "z", status: "failed", rank: null }), row({ topic: "vid", engine: "youtube", rank: 2, keyword: "v" })];
  const answers = [{ topic: "SEO", surface: "chatgpt", status: "ok", mentionsBrand: true }, { topic: "seo", surface: "gemini", status: "ok", mentionsBrand: false }, { topic: "seo", surface: "claude", status: "failed", mentionsBrand: false }];
  it("states per surface; missing data is unknown, not missing", () => {
    const w = whereYouAppear(["seo", "other", "vid"], serps, answers, { bing: true, youtube: false }, "a.test");
    const seo = w[0]!.cells;
    expect(seo.google.state).toBe("present");
    expect(seo.bing.state).toBe("missing");
    expect(seo.aio.state).toBe("present");
    expect(seo.chatgpt.state).toBe("present");
    expect(seo.gemini.state).toBe("missing");
    expect(seo.claude.state).toBe("unknown");
    expect(seo.perplexity.state).toBe("unknown");
    expect(seo.youtube.state).toBe("unknown");
    expect(seo.youtube.evidence).toMatch(/switched off/);
    expect(w[1]!.cells.google.state).toBe("unknown");
    expect(w[1]!.cells.aio.state).toBe("unknown");
    expect(w[2]!.cells.youtube.state).toBe("present");
    const noAio = whereYouAppear(["seo"], [row({})], [], { bing: false, youtube: false }, "a.test")[0]!.cells.aio;
    expect(noAio.state).toBe("eligible");
    expect(whereYouAppear(["seo"], [row({ items: [{ rank: 1, type: "ai_overview", sources: [{ url: "u", domain: "c.test" }] }] })], [], { bing: false, youtube: false }, "a.test")[0]!.cells.aio.state).toBe("missing");
  });
  it("topic visibility has no combined score and counts only successful checks", () => {
    const v = topicVisibility(["seo", "other"], serps, [{ topic: "seo", surface: "chatgpt", method: "ai_interface", status: "ok", mentionsBrand: true, citedOwn: true, sentiment: "positive" }, { topic: "seo", surface: "chatgpt", method: "ai_model_api", status: "ok", mentionsBrand: false, citedOwn: false, sentiment: null }], "a.test");
    expect(v[0]!.google).toEqual({ keywords: 1, checked: 1, top3: 1, top10: 1, best: 3 });
    expect(v[0]!.aio).toEqual({ checked: 1, shown: 1, citesYou: 1 });
    expect(v[0]!.ai).toHaveLength(2);
    expect(v[0]!.ai[0]).toMatchObject({ method: "ai_interface", mentions: 1, positive: 1 });
    expect(v[1]!.aio).toBeNull();
    expect(Object.keys(v[0]!)).not.toContain("score");
  });
});
