import { describe, it, expect } from "vitest";
import { findCitedPassage, sectionsFromBlocks } from "./passages.js";

describe("cited passage finder", () => {
  const sections = sectionsFromBlocks(["intro text about our agency culture and values", "# Pricing", "Our SEO packages start from AED 1,500 per month and include audits, reporting and link building", "# Contact", "Call our Dubai office on weekdays for a free consultation about growth"]);
  it("splits at headings", () => { expect(sections.map((s) => s.heading)).toEqual([null, "Pricing", "Contact"]); });
  it("finds the section whose content the answer reuses; null when nothing matches", () => {
    const hit = findCitedPassage("Ddotsmedia SEO packages start from AED 1,500 per month with audits and reporting.", sections);
    expect(hit).toMatchObject({ index: 1, heading: "Pricing" });
    expect(hit!.score).toBeGreaterThan(0.4);
    expect(findCitedPassage("Completely unrelated text about cooking pasta", sections)).toBeNull();
  });
});
