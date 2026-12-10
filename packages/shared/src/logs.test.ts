import { describe, it, expect } from "vitest";
import { analyseLogs, classifyBot, crawlBudget, parseLogLine, verifyBot, type Resolver } from "./logs.js";

const G = "66.249.66.1", FAKE = "203.0.113.9", L = (ip: string, path: string, status: number, ua: string, ts = "10/Dec/2026:08:15:00 +0000") => `${ip} - - [${ts}] "GET ${path} HTTP/1.1" ${status} 512 "-" "${ua}"`;
const GUA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const resolver: Resolver = { async reverse(ip) { return ip === G ? ["crawl-66-249-66-1.googlebot.com"] : ip === FAKE ? ["evil.example.net"] : []; }, async forward(h) { return h === "crawl-66-249-66-1.googlebot.com" ? [G] : []; } };

describe("log analysis", () => {
  it("parses combined log lines incl. time zones; rejects junk", () => {
    expect(parseLogLine(L(G, "/a?x=1", 200, GUA, "10/Dec/2026:23:30:00 -0200"))).toMatchObject({ ip: G, path: "/a?x=1", status: 200, at: new Date("2026-12-11T01:30:00Z") });
    expect(parseLogLine("garbage")).toBeNull();
  });
  it("classifies search and AI bots by user agent", () => {
    expect(classifyBot(GUA)).toBe("Googlebot"); expect(classifyBot("Mozilla/5.0 AppleWebKit; compatible; GPTBot/1.1")).toBe("GPTBot");
    expect(classifyBot("Mozilla/5.0 (compatible; bingbot/2.0)")).toBe("Bingbot"); expect(classifyBot("Mozilla/5.0 Chrome/120")).toBeNull();
  });
  it("verifies Googlebot by reverse then forward DNS; a spoofed user agent fails; AI bots have no verification (null)", async () => {
    expect(await verifyBot("Googlebot", G, resolver)).toBe(true);
    expect(await verifyBot("Googlebot", FAKE, resolver)).toBe(false);
    expect(await verifyBot("GPTBot", FAKE, resolver)).toBeNull();
    expect(await verifyBot("Googlebot", "1.1.1.1", { reverse: async () => { throw new Error("dns"); }, forward: async () => [] })).toBe(false);
  });
  it("aggregates per day/bot/verification and never returns IP addresses", async () => {
    const log = [L(G, "/a", 200, GUA), L(G, "/a", 200, GUA), L(G, "/b?p=1", 404, GUA), L(FAKE, "/a", 200, GUA), L(FAKE, "/robots.txt", 200, "GPTBot/1.1"), L("198.51.100.4", "/", 200, "Mozilla/5.0 Chrome"), "bad line"].join("\n");
    const r = await analyseLogs(log, resolver);
    expect(r).toMatchObject({ lines: 7, parsed: 6, botHits: 5 });
    const g = r.days.find((d) => d.bot === "Googlebot" && d.verified === true)!;
    expect(g).toMatchObject({ hits: 3, byStatus: { "200": 2, "404": 1 } }); expect(g.topUrls[0]).toEqual({ path: "/a", hits: 2 });
    expect(r.days.find((d) => d.bot === "Googlebot" && d.verified === false)!.hits).toBe(1);
    expect(r.days.find((d) => d.bot === "GPTBot")!.verified).toBeNull();
    expect(JSON.stringify(r)).not.toContain(G); expect(JSON.stringify(r)).not.toContain(FAKE);
  });
  it("crawl budget: shares over verified Googlebot hits; null without any", async () => {
    const r = await analyseLogs([L(G, "/a", 200, GUA), L(G, "/b?p=1", 404, GUA), L(G, "/old", 200, GUA), L(G, "/a", 200, GUA)].join("\n"), resolver);
    const b = crawlBudget(r.days, new Set(["/a", "/b"]))!;
    expect(b.verifiedGooglebotHits).toBe(4); expect(b.parameterUrlShare).toBe(0.25); expect(b.errorShare).toBe(0.25); expect(b.notInCrawlShare).toBe(0.25);
    expect(crawlBudget((await analyseLogs(L(FAKE, "/a", 200, GUA), resolver)).days, new Set())).toBeNull();
  });
});
