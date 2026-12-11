import { describe, it, expect } from "vitest";
import { ASSISTANTS, EMPTY_VOICE, aiMentionChange, assistantCards, buildMergePlans, checkVoice, digestExtraLines, inviteEmailText, normEmail, outreachLink, page2Opportunities, parseVoice, prefillSite, rankDrops, validColour, validLogo, voiceFlagsFor } from "./p1.js";

describe("page-2 finder", () => {
  it("keeps positions 11-20, trusts the tracker over averaged Search Console data, never treats a missing rank as page 2", () => {
    const rows = page2Opportunities(
      [{ keyword: "A", rank: 14, url: "https://x.test/a" }, { keyword: "b", rank: 5, url: null }, { keyword: "c", rank: null, url: null }, { keyword: "d", rank: 21, url: null }],
      [{ query: "a", page: "https://x.test/a2", position: 13, impressions: 100, clicks: 3 }, { query: "b", page: "https://x.test/b", position: 12, impressions: 50, clicks: 1 }, { query: "e", page: "https://x.test/e", position: 11.4, impressions: 80, clicks: 0 }, { query: "e", page: "https://x.test/e", position: 25, impressions: 0, clicks: 0 }, { query: "f", page: "https://x.test/f", position: 9, impressions: 10, clicks: 1 }]);
    expect(rows.map((r) => [r.keyword, r.position, r.gap, r.source])).toEqual([["e", 11, 1, "search_console"], ["a", 14, 4, "both"]]);
    expect(rows[1]!.url).toBe("https://x.test/a");   // the tracker's URL wins
    expect(rows[1]!.info_class).toBe("observed");
  });
});

describe("merge plans", () => {
  const can = [{ query: "crm pricing", pages: [{ page: "https://x.test/crm-pricing", impressions: 500, clicks: 30 }, { page: "https://x.test/pricing-old", impressions: 100, clicks: 2 }] }, { query: "crm cost", pages: [{ page: "https://www.x.test/pricing-old/", impressions: 60, clicks: 1 }, { page: "https://x.test/crm-cost", impressions: 40, clicks: 0 }] }];
  it("groups pages that share a query, keeps the best performer, and lists a 301 map", () => {
    const p = buildMergePlans({ cannibalisation: can, weak: [], known: [], lang: "en" });
    expect(p).toHaveLength(1);
    expect(p[0]!.keeper).toBe("https://x.test/crm-pricing"); expect(p[0]!.topic).toBe("crm pricing");
    expect(p[0]!.members.map((m) => m.url).sort()).toEqual(["https://x.test/crm-cost", "https://x.test/pricing-old"]);
    expect(p[0]!.redirects.every((r) => r.status === 301 && r.to === p[0]!.keeper)).toBe(true);
    expect(p[0]!.outline.length).toBeGreaterThan(3);
    expect(buildMergePlans({ cannibalisation: can, weak: [], known: [], lang: "ar" })[0]!.outline[0]).toMatch(/[؀-ۿ]/);
  });
  it("attaches thin pages to the best page on the same topic, ignores unrelated ones", () => {
    const known = [{ url: "https://x.test/blog/crm-guide", clicks: 40, impressions: 800 }, { url: "https://x.test/blog/crm-guide-short", clicks: 0, impressions: 5 }, { url: "https://x.test/about", clicks: 9, impressions: 90 }];
    const p = buildMergePlans({ cannibalisation: [], weak: [{ url: "https://x.test/blog/crm-guide-short", reason: "thin" }, { url: "https://x.test/contact", reason: "thin" }], known, lang: "en" });
    expect(p).toHaveLength(1);
    expect(p[0]!.keeper).toBe("https://x.test/blog/crm-guide"); expect(p[0]!.members[0]).toMatchObject({ reason: "thin" });
    expect(buildMergePlans({ cannibalisation: [], weak: [], known: [], lang: "en" })).toEqual([]);
  });
});

describe("brand voice", () => {
  const v = parseVoice({ avoid: ["cheap", "Guarantee"], use: ["workspace"], tone: "formal", maxSentenceWords: 8, allowExclamation: false, example: "We help teams understand search. We explain each fix in plain words. We never promise rankings." });
  it("flags avoided terms, exclamations, tone and long sentences; flags only", () => {
    const kinds = (t: string, k: "draft" | "title" = "draft") => checkVoice(t, v, k).map((f) => f.kind);
    expect(kinds("A cheap plan, we GUARANTEE it!", "title")).toEqual(["avoid_term", "avoid_term", "exclamation"]);
    expect(kinds("It's fine.", "title")).toEqual([]);
    expect(kinds("It's awesome. " + "word ".repeat(30) + ".")).toContain("tone_formal");
    expect(kinds("word ".repeat(30) + ".")).toContain("long_sentences");
    expect(kinds("short.")).toEqual([]);
    expect(checkVoice("ok", EMPTY_VOICE)).toEqual([]);
  });
  it("missing preferred terms are only flagged on long drafts; Arabic avoid terms work", () => {
    expect(checkVoice("a b c", v, "draft").some((f) => f.kind === "missing_term")).toBe(false);
    expect(checkVoice(("Our team helps. ".repeat(30)), v, "draft").some((f) => f.kind === "missing_term")).toBe(true);
    const ar = parseVoice({ avoid: ["رخيص"] });
    expect(checkVoice("سعر رخيص جدا", ar, "title")[0]!.message.ar).toContain("رخيص");
  });
  it("sentence length vs the example text, and parse is defensive", () => {
    const p = parseVoice({ example: v.example + " We keep our promises. We reply fast.", tone: "neutral" });
    expect(checkVoice(("This sentence keeps going and going without any rest for the reader at all so it is much longer than the example. ").repeat(4), p).some((f) => f.kind === "example_length")).toBe(true);
    expect(parseVoice("junk")).toEqual(EMPTY_VOICE);
    expect(parseVoice({ maxSentenceWords: 1000, tone: "weird", avoid: [1, "", "x"] })).toMatchObject({ maxSentenceWords: null, tone: "neutral", avoid: ["1", "x"] });
  });
  it("AI outputs: one list per title option, one list for a brief", () => {
    const o = voiceFlagsFor("title_meta", [{ title: "Cheap CRM", description: "d" }, { title: "CRM guide", description: "d" }], v)!;
    expect(o.perOption!.map((x) => x.length)).toEqual([1, 0]);
    expect(voiceFlagsFor("brief", { title: "t", outline: [{ heading: "Cheap", points: [] }] }, v)!.text!.some((f) => f.kind === "avoid_term")).toBe(true);
    expect(voiceFlagsFor("long_tail", [], v)).toBeNull();
  });
});

describe("free AI check cards", () => {
  it("one card per assistant; untested stays untested", () => {
    expect(ASSISTANTS.map((a) => a.name)).toEqual(["ChatGPT", "Gemini", "Claude", "Perplexity", "Google AI Overviews"]);
    expect(assistantCards(null).every((c) => c.status === "not_tested")).toBe(true);
    expect(assistantCards([{ mentioned: true, cited: false }]).every((c) => c.status === "not_tested")).toBe(true);   // no assistant named: nothing is attributed
    const c = Object.fromEntries(assistantCards([
      { assistant: "ChatGPT", mentioned: false, cited: false }, { assistant: "chatgpt", mentioned: true, cited: false },
      { assistant: "claude", mentioned: true, cited: true, recommended: true }, { assistant: "gemini", mentioned: false, cited: false },
      { assistant: "google_ai_mode", mentioned: false, cited: true }].map((s) => s)).map((x) => [x.id, x.status]));
    expect(c).toEqual({ chatgpt: "mentions", gemini: "not_mentioned", claude: "recommends", perplexity: "not_tested", google_ai_overviews: "mentions" });
  });
  it("personalised links accept a plain host only and carry UTM tags", () => {
    expect(prefillSite("https://www.Example.com/a?b=1")).toBe("example.com");
    expect(prefillSite("javascript:alert(1)")).toBeNull(); expect(prefillSite("<script>.com")).toBeNull(); expect(prefillSite("localhost")).toBeNull(); expect(prefillSite(null)).toBeNull();
    const u = new URL(outreachLink("https://ddotsseo.com/", "shop.ae", "ar", "Summer Push!")!);
    expect(u.pathname).toBe("/ar/free-ai-check"); expect(u.searchParams.get("utm_campaign")).toBe("summer-push"); expect(u.searchParams.get("site")).toBe("shop.ae");
    expect(outreachLink("https://ddotsseo.com", "nope", "en", "x")).toBeNull();
  });
});

describe("alerts", () => {
  it("rank drops need two real checks (or falling out of the checked depth); small moves and missing data are not drops", () => {
    expect(rankDrops([
      { keyword: "a", previous: 4, current: 16 }, { keyword: "b", previous: 6, current: 7 }, { keyword: "c", previous: 8, current: null }, { keyword: "d", previous: null, current: 30 }, { keyword: "e", previous: 40, current: null },
    ])).toEqual([{ keyword: "a", from: 4, to: 16 }, { keyword: "c", from: 8, to: null }]);
  });
  it("AI mention change needs enough answers in both windows", () => {
    expect(aiMentionChange({ mentioned: 8, total: 8 }, { mentioned: 6, total: 8 })).toEqual({ prevPct: 100, curPct: 75, deltaPoints: -25 });
    expect(aiMentionChange({ mentioned: 1, total: 2 }, { mentioned: 6, total: 8 })).toBeNull();
  });
  it("digest extras only list what was measured", () => {
    expect(digestExtraLines({ newCritical: [], drops: [], ai: null }, "en")).toEqual([]);
    const l = digestExtraLines({ newCritical: [{ title: "X", pages: 2 }], drops: [{ keyword: "k", from: 3, to: null }], ai: { prevPct: 50, curPct: 20, deltaPoints: -30 } }, "en").join("\n");
    expect(l).toContain("New critical issues"); expect(l).toContain("not in the checked results"); expect(l).toContain("-30 points");
  });
});

describe("team and agency helpers", () => {
  it("emails, colours, logos and invitation text", () => {
    expect(normEmail(" Ali@Example.COM ")).toBe("ali@example.com"); expect(normEmail("nope")).toBeNull(); expect(normEmail("a@b")).toBeNull();
    expect(validColour("#0f766e")).toBe(true); expect(validColour("teal")).toBe(false); expect(validColour("#fff")).toBe(false);
    expect(validLogo("data:image/png;base64,AAAA")).toBe(true); expect(validLogo("data:image/svg+xml;base64,AAAA")).toBe(false); expect(validLogo("https://x.test/a.png")).toBe(false);
    const en = inviteEmailText({ workspace: "Acme", inviter: "Sara", role: "analyst", link: "https://x/y", days: 7, lang: "en" });
    expect(en.subject).toContain("Sara"); expect(en.body).toContain("Analyst"); expect(en.body).toContain("https://x/y");
    expect(inviteEmailText({ workspace: "Acme", inviter: "Sara", role: "client_viewer", link: "https://x/y", days: 7, lang: "ar" }).body).toMatch(/[؀-ۿ]/);
  });
});
