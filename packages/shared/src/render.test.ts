import { describe, it, expect } from "vitest";
import { compareRender, type RenderedView } from "./render.js";

const view = (o: Partial<RenderedView> = {}): RenderedView => ({ words: 500, links: ["/a", "/b", "/c", "/d"], canonical: "/p", robots: null, h1: ["T"], viewport: { width: 1280, height: 800 }, overlayCoverage: 0, heightBefore: 1000, heightAfterScroll: 1000, paginationLinks: 0, a11y: { htmlLangMissing: false, imagesWithoutAlt: 0, unlabelledFields: 0, headingJumps: 0 }, ...o });
const raw = { words: 480, links: ["/a", "/b", "/c", "/d"], canonical: "/p", robots: null, h1: ["T"] };
describe("render comparison", () => {
  it("clean page: no issues anywhere", () => {
    const r = compareRender(raw, view(), view({ viewport: { width: 390, height: 844 } }));
    expect([r.content.issue, r.parity.issue, r.infiniteScroll.issue, r.interstitial.issue]).toEqual([null, null, null, null]);
    expect(r.links.jsOnlyCount).toBe(0); expect(r.canonical.differs).toBe(false);
  });
  it("JavaScript-only content and links, canonical changes, mobile gaps, infinite scroll and interstitials are each reported", () => {
    const r = compareRender({ ...raw, words: 40, links: ["/a"], canonical: null }, view({ words: 600 }), view({ words: 300, links: ["/a"], overlayCoverage: 0.7, heightAfterScroll: 4000 }));
    expect(r.content.shareOnlyAfterJs).toBeCloseTo(560 / 600); expect(r.content.issue).toMatch(/JavaScript/);
    expect(r.links.jsOnly).toEqual(["/b", "/c", "/d"]);
    expect(r.canonical.differs).toBe(true);
    expect(r.parity.issue).toMatch(/mobile/i); expect(r.parity.mobileShare).toBe(0.5);
    expect(r.interstitial.issue).toMatch(/70%/);
    expect(compareRender(raw, view({ heightAfterScroll: 4000 }), view()).infiniteScroll.issue).toMatch(/paginated/);
    expect(compareRender(raw, view({ heightAfterScroll: 4000, paginationLinks: 3 }), view()).infiniteScroll.issue).toBeNull();
  });
});
