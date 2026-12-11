import { describe, it, expect } from "vitest";
import { aiSurfaces } from "./config.js";

describe("AI surfaces for prompt tracking", () => {
  it("includes Claude by default and honours AI_SURFACES", () => {
    expect(aiSurfaces({}).map((s) => s.surface)).toEqual(["chatgpt", "claude", "perplexity"]);
    expect(aiSurfaces({ AI_SURFACES: "gemini, claude" } as never).map((s) => s.surface)).toEqual(["gemini", "claude"]);
    expect(aiSurfaces({ AI_SURFACES: "grok" } as never).map((s) => s.surface)).toEqual(["chatgpt", "claude", "perplexity"]);   // unknown names are ignored
  });
});
