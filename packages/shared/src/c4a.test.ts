import { describe, it, expect } from "vitest";
import { collapseRedirects, chainPairs, redirectExport, bestLiveTarget, cwvFixes, cwvSort, canonicalPlan, buildClientAudit, parsePsi, CWV_SAMPLE } from "./c4a.js";

describe("C4a redirect cleanup (S7)", () => {
  it("collapses chains to one hop and reports loops instead of exporting them", () => {
    const r = collapseRedirects([
      { from: "https://x.com/a", to: "https://x.com/b" }, { from: "https://x.com/b", to: "https://x.com/c" }, { from: "https://x.com/c", to: "https://x.com/d" },
      { from: "https://x.com/p", to: "https://x.com/q" }, { from: "https://x.com/q", to: "https://x.com/p" },
    ]);
    expect(r.rows).toEqual([
      { from: "https://x.com/a", to: "https://x.com/d", hops: 3, status: 301 },
      { from: "https://x.com/b", to: "https://x.com/d", hops: 2, status: 301 },
      { from: "https://x.com/c", to: "https://x.com/d", hops: 1, status: 301 },
    ]);
    expect(r.loops.sort()).toEqual(["https://x.com/p", "https://x.com/q"]);
  });
  it("chainPairs turns an ordered chain into from/to pairs", () => {
    expect(chainPairs(["/a", "/b", "/c"])).toEqual([{ from: "/a", to: "/b" }, { from: "/b", to: "/c" }]);
    expect(chainPairs(["/a"])).toEqual([]);
  });
  it("exports every platform format; query-string rows only in full-URL formats", () => {
    const q = { from: "https://x.com/old.html?x", to: "https://x.com/new", hops: 1, status: 301 as const };
    const p = { from: "https://x.com/old.html", to: "https://x.com/new", hops: 1, status: 301 as const };
    expect(redirectExport([q], "nginx").body).toBe("");
    expect(redirectExport([q], "nginx").note).toContain("1 query-string");
    expect(redirectExport([p], "nginx").body).toContain("rewrite ^/old\\.html$ https://x.com/new permanent;");
    expect(redirectExport([p], "apache").body).toBe("Redirect 301 /old.html https://x.com/new\n");
    expect(redirectExport([q], "cloudflare").body.split("\r\n")[1]).toContain("https://x.com/old.html?x,https://x.com/new,301");
    expect(JSON.parse(redirectExport([p], "vercel").body).redirects[0]).toEqual({ source: "/old.html", destination: "https://x.com/new", permanent: true });
    expect(redirectExport([p], "netlify").body).toBe("/old.html https://x.com/new 301\n");
    expect(redirectExport([q, p], "wordpress").body).toContain("source,target,code");
    expect(redirectExport([], "cloudflare").rules).toBe(0);
  });
  it("suggests a live target only above the similarity threshold", () => {
    expect(bestLiveTarget("https://x.com/blog/red-chairs", ["https://x.com/blog/red-chairs-guide", "https://x.com/about"]).to).toBe("https://x.com/blog/red-chairs-guide");
    expect(bestLiveTarget("https://x.com/zzz", ["https://x.com/about"]).to).toBeNull();
  });
});

describe("C4a Core Web Vitals fix list (S8)", () => {
  it("orders fixes by estimated saving, labels them, and rates metrics", () => {
    const r = cwvFixes(CWV_SAMPLE[0]!);
    expect(r.status).toBe("ok");
    expect(r.fixes.map((f) => f.fixId)).toEqual(["uses-optimized-images", "render-blocking-resources", "modern-image-formats", "font-display"]);
    expect(r.fixes.every((f) => f.info_class === "estimated")).toBe(true);
    expect(r.lcp.rating).toBe("needs_work");
    expect(cwvFixes(CWV_SAMPLE[0]!, "ar").fixes[0]!.text).toContain("صور");
  });
  it("unknown savings are null, not 0; empty pages are no_data", () => {
    const r = cwvFixes({ url: "https://x.com/", device: "mobile", audits: [{ id: "font-display" }] });
    expect(r.fixes[0]!.estimatedSavingMs).toBeNull();
    expect(cwvFixes({ url: "https://x.com/", device: "desktop", audits: [] }).status).toBe("no_data");
  });
  it("sorts poor pages first and no_data last", () => {
    const rows = [cwvFixes({ url: "https://x.com/z", device: "mobile", audits: [] }), cwvFixes(CWV_SAMPLE[1]!), cwvFixes(CWV_SAMPLE[0]!)];
    expect(cwvSort(rows).map((r) => r.url)).toEqual(["https://example.com/products/chair", "https://example.com/", "https://x.com/z"]);
  });
  it("parses a PSI v5 response and leaves missing metrics null", () => {
    const p = parsePsi({ lighthouseResult: { requestedUrl: "https://x.com/", audits: { "largest-contentful-paint": { numericValue: 2100 }, "unused-javascript": { details: { overallSavingsMs: 300, overallSavingsBytes: 5000 } } } } });
    expect(p).toMatchObject({ url: "https://x.com/", lcpMs: 2100, cls: null, inpMs: null, audits: [{ id: "unused-javascript", savingsMs: 300 }] });
    expect(parsePsi({})).toBeNull();
  });
});

describe("C4a duplicate canonical (S9)", () => {
  it("picks the healthy clean URL and points the rest at it", () => {
    const p = canonicalPlan([{ url: "https://x.com/shoes?utm=1", status: 200, inSitemap: false }, { url: "https://x.com/shoes", status: 200, inSitemap: true }, { url: "https://x.com/Shoes/", status: 200 }]);
    expect(p?.target).toBe("https://x.com/shoes");
    expect(p?.members.every((m) => m.pointsTo === "https://x.com/shoes")).toBe(true);
    expect(p?.info_class).toBe("generated");
  });
  it("does not choose a target when no member is 200; single URLs give no plan", () => {
    expect(canonicalPlan([{ url: "https://x.com/a", status: 404 }, { url: "https://x.com/b", status: 500 }])?.target).toBeNull();
    expect(canonicalPlan([{ url: "https://x.com/a" }])).toBeNull();
  });
});

describe("C4a six-step client audit (S10)", () => {
  it("returns six steps in order, no_data when not measured, and a top plan without a score", () => {
    const a = buildClientAudit([
      { key: "crawl", available: true, issues: [{ severity: "high", count: 3, title: "Pages return 4xx or 5xx", fix: "Fix or redirect the broken pages", source: "crawl" }, { severity: "medium", count: 0, title: "x", fix: "y", source: "crawl" }] },
      { key: "titles", available: true, issues: [] },
      { key: "speed", available: false, issues: [] },
    ]);
    expect(a.steps.map((s) => s.key)).toEqual(["crawl", "speed", "titles", "content", "links", "plan"]);
    expect(a.steps[0]).toMatchObject({ status: "issues", issueCount: 1, fix: "Fix or redirect the broken pages" });
    expect(a.steps[1]!.status).toBe("no_data");
    expect(a.steps[2]!.status).toBe("ok");
    expect(a.steps[3]!.status).toBe("no_data");
    expect(JSON.stringify(a)).not.toMatch(/score/i);
    expect(a.plan).toHaveLength(1);
  });
});
