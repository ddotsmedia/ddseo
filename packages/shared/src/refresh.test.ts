import { describe, it, expect } from "vitest";
import { buildRefreshQueue, claimItems, decayItems, rankLosses } from "./refresh.js";

describe("refresh queue", () => {
  it("rank loss: 3+ position drop or leaving the top 10; never for a keyword that was not ranking", () => {
    const r = rankLosses([
      { keyword: "a", previous: 4, latest: 9 }, { keyword: "b", previous: 8, latest: 12 }, { keyword: "c", previous: 3, latest: 4 },
      { keyword: "d", previous: null, latest: 50 }, { keyword: "e", previous: 5, latest: null }, { keyword: "f", previous: 30, latest: 40 },
    ]);
    expect(r.map((x) => x.target).sort()).toEqual(["a", "b", "e", "f"].sort());
    expect(r.find((x) => x.target === "b")!.priority).toBe(1);               // left the top 10
    expect(r.find((x) => x.target === "e")!.why).toMatch(/outside the tracked results/);
  });
  it("decay and outdated claims; duplicate claims collapse; queue sorted by priority", () => {
    const q = buildRefreshQueue(
      decayItems([{ page: "https://x.test/p", baseline: 100, recent: 40, vs: "3m" }]),
      claimItems([{ prompt: "p1", surface: "chatgpt", fact: "price", claim: "AED 50", expected: "AED 99", reason: "price_mismatch" }, { prompt: "p2", surface: "gemini", fact: "price", claim: "AED 50", expected: "AED 99", reason: "price_mismatch" }], "https://x.test/"),
      rankLosses([{ keyword: "k", previous: 2, latest: 6 }]),
    );
    expect(q).toHaveLength(3);
    expect(q[0]!.reason).toBe("outdated_claim"); expect(q.map((x) => x.priority)).toEqual([...q.map((x) => x.priority)].sort((a, b) => b - a));
  });
});
