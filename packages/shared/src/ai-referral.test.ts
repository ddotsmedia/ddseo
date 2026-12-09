import { describe, it, expect } from "vitest";
import { classifyAiReferral, AI_REFERRAL_RULE } from "./ai-referral.js";

describe("AI referral rule", () => {
  it("classifies listed AI hosts, including subdomains and case", () => {
    expect(classifyAiReferral("chatgpt.com")).toBe("ai_referral");
    expect(classifyAiReferral("WWW.Perplexity.ai")).toBe("ai_referral");
    expect(classifyAiReferral("chat.openai.chatgpt.com")).toBe("ai_referral");
    expect(classifyAiReferral("gemini.google.com")).toBe("ai_referral");
  });
  it("does not match look-alike or unrelated sources", () => {
    expect(classifyAiReferral("notchatgpt.com")).toBe("other");
    expect(classifyAiReferral("google")).toBe("other");
    expect(classifyAiReferral("(direct)")).toBe("other");
  });
  it("ships a versioned rule with its text", () => {
    expect(AI_REFERRAL_RULE.version).toBe(1);
    expect(AI_REFERRAL_RULE.text).toContain("sessionSource");
  });
});
