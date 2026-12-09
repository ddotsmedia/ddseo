import { describe, it, expect } from "vitest";
import { parseHtml } from "./parse.js";

describe("SXO conversion signals", () => {
  it("counts conversion CTAs and forms, ignoring unrelated links", () => {
    const html = `<html><body><a href="/about">About us</a><a href="/q">Get a quote</a><button>Book now</button><input type="submit" value="Request call"><form><input name="x"></form></body></html>`;
    const s = parseHtml(html, "https://example.ae/services").signals;
    expect(s.ctaCount).toBe(3);
    expect(s.formCount).toBe(1);
  });
});

describe("generator meta", () => {
  it("records the generator meta content, null when absent", () => {
    expect(parseHtml(`<html><head><meta name="generator" content="WordPress 6.5; Yoast SEO 22"></head></html>`, "https://e.ae/").signals.generator).toBe("WordPress 6.5; Yoast SEO 22");
    expect(parseHtml(`<html><head></head></html>`, "https://e.ae/").signals.generator).toBeNull();
  });
});
