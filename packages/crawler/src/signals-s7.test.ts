import { describe, it, expect } from "vitest";
import { parseHtml, topTermOf } from "./parse.js";

describe("plan §2Q page signals", () => {
  it("splits boilerplate (header/nav/footer/aside) from the page's own words and finds key-action links in raw HTML", () => {
    const html = `<html><body><header><nav><a href="/contact">Contact us</a> <a href="/pricing">Pricing</a></nav></header>
` +
      `<main><p>${"alpha beta gamma delta ".repeat(10)}</p></main>
<footer>Copyright company legal terms</footer></body></html>`;
    const s = parseHtml(html, "https://x.test/").signals;
    expect(s.boilerplateWords).toBe(7);                       // "contact us pricing" + "copyright company legal terms"
    expect(s.wordCount - s.boilerplateWords!).toBe(40);
    expect(s.keyActionLinks).toEqual({ contact: true, pricing: true, booking: false, product: false });
  });
  it("counts unlabelled form fields and detects a price in the text", () => {
    const html = `<html><body><form><label for="a">Name</label><input id="a"><input name="b"><label>Email <input></label><input type="hidden"><input aria-label="Phone"><select></select><input type="submit"></form><p>Only AED 1,200 today</p></body></html>`;
    const s = parseHtml(html, "https://x.test/").signals;
    expect(s.unlabelledFields).toBe(2);                       // the bare input and the select
    expect(s.priceText).toBe(true);
    expect(parseHtml("<html><body><p>No prices here, just words</p></body></html>", "https://x.test/").signals.priceText).toBe(false);
  });
  it("top term: needs 150 content words, ignores stop words, reports the share", () => {
    const words = [...Array(30).fill("dubai"), ...Array.from({ length: 150 }, (_, i) => `word${i}x`), ...Array(40).fill("with")];
    const t = topTermOf(words)!;
    expect(t.term).toBe("dubai");
    expect(Math.round(t.share * 100)).toBe(17);              // 30 of 180 content words; "with" is a stop word
    expect(topTermOf(Array(100).fill("dubai"))).toBeNull();
  });
});
