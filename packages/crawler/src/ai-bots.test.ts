import { describe, it, expect } from "vitest";
import { checkAiBots, AI_BOTS, llmsTxtPresence } from "./ai-bots.js";
import { parseHtml } from "./parse.js";

describe("llms.txt presence and per-bot meta robots (evidence only)", () => {
  it("llms.txt: 200 present, other status absent, null unknown", () => {
    expect(llmsTxtPresence(200)).toBe("present");
    expect(llmsTxtPresence(404)).toBe("absent");
    expect(llmsTxtPresence(null)).toBe("unknown");
  });

  it("parseHtml captures per-AI-bot meta robots and ignores other names", () => {
    const html = `<html><head><meta name="GPTBot" content="NoIndex"><meta name="description" content="x"><meta name="googlebot" content="noindex"></head><body></body></html>`;
    const parsed = parseHtml(html, "https://example.ae/");
    expect(parsed.botMetaRobots).toEqual({ gptbot: "noindex" });
  });
});

const ORIGIN = "https://example.ae";
const statusOf = (rows: { bot: string; status: string }[], bot: string) => rows.find((r) => r.bot === bot)?.status;

describe("AI crawler robots.txt checks", () => {
  it("lists the seven AI crawlers including meta-externalagent and meta-externalfetcher", () => {
    expect([...AI_BOTS].sort()).toEqual(
      ["CCBot", "ClaudeBot", "GPTBot", "Google-Extended", "PerplexityBot", "meta-externalagent", "meta-externalfetcher"].sort(),
    );
  });

  it("reports unknown for every bot when robots.txt was not fetched (missing data, not allowed)", () => {
    const rows = checkAiBots(null, ORIGIN);
    expect(rows.every((r) => r.status === "unknown")).toBe(true);
  });

  it("marks bots allowed when robots.txt has no AI-specific rule", () => {
    const rows = checkAiBots("User-agent: *\nDisallow: /private\n", ORIGIN);
    expect(rows.every((r) => r.status === "allowed")).toBe(true);
  });

  it("marks a named bot blocked at the site root and leaves the others allowed", () => {
    const rows = checkAiBots("User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\n", ORIGIN);
    expect(statusOf(rows, "GPTBot")).toBe("blocked");
    expect(statusOf(rows, "ClaudeBot")).toBe("allowed");
  });

  it("handles meta-externalagent and meta-externalfetcher as separate tokens", () => {
    const rows = checkAiBots("User-agent: meta-externalfetcher\nDisallow: /\n", ORIGIN);
    expect(statusOf(rows, "meta-externalfetcher")).toBe("blocked");
    expect(statusOf(rows, "meta-externalagent")).toBe("allowed");
  });

  it("treats Google-Extended blocking as a separate control from Googlebot", () => {
    const rows = checkAiBots("User-agent: Google-Extended\nDisallow: /\n\nUser-agent: Googlebot\nAllow: /\n", ORIGIN);
    expect(statusOf(rows, "Google-Extended")).toBe("blocked");
  });
});
