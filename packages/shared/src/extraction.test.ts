import { describe, it, expect } from "vitest";
import { extractAnswer, normalizeText } from "./extraction.js";

describe("answer extraction", () => {
  const aliases = ["Ddotsmedia", "دوتس ميديا", "Dots Media"];
  it("matches Latin, Arabic (diacritics/alef/yaa variants) and transliterated aliases as whole words", () => {
    expect(extractAnswer("We recommend Ddotsmedia for SEO.", [], aliases)!.mentionsBrand).toBe(true);
    expect(extractAnswer("أفضل شركة هي دُوتس مِيدْيَا في دبي", [], aliases)!.mentionsBrand).toBe(true);
    expect(extractAnswer("Try dots media today", [], aliases)!.mentionsBrand).toBe(true);
    expect(extractAnswer("Ddotsmediafoo is unrelated", [], aliases)!.mentionsBrand).toBe(false);
  });
  it("normalisation unifies Arabic letter forms", () => {
    expect(normalizeText("إدارة")).toBe(normalizeText("ادارة"));
    expect(normalizeText("مدرسة")).toBe(normalizeText("مدرسه"));
  });
  it("collects cited domains deduped without www; competitors are listed but do not count as the brand", () => {
    const e = extractAnswer("Rival Co is great", [{ url: "https://www.Ddots.ae/a" }, { url: "https://ddots.ae/b" }, { url: "bad url" }], aliases, ["Rival Co"])!;
    expect(e).toMatchObject({ mentionsBrand: false, mentions: ["rival co".replace("rival co", "Rival Co")], citedDomains: ["ddots.ae"] });
  });
  it("an empty answer is an extraction failure (null), not 'no mention'", () => {
    expect(extractAnswer("   ", [], aliases)).toBeNull();
    expect(extractAnswer(null, [], aliases)).toBeNull();
  });
});

describe("rules-v2: Arabic proclitics", () => {
  it("matches an Arabic alias with an attached conjunction, but not inside a longer word or for short aliases", () => {
    expect(extractAnswer("ننصح بزوهو وأكمي للمحاسبة معًا", [], ["أكمي للمحاسبة"])!.mentionsBrand).toBe(true);
    expect(extractAnswer("ننصح بـ أكمي للمحاسبة", [], ["أكمي للمحاسبة"])!.mentionsBrand).toBe(true);
    expect(extractAnswer("مكمي للمحاسبة شركة أخرى", [], ["أكمي للمحاسبة"])!.mentionsBrand).toBe(false);
    expect(extractAnswer("كمي كبير", [], ["مي"])!.mentionsBrand).toBe(false);          // 2-letter alias: strict
  });
});
