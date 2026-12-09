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
