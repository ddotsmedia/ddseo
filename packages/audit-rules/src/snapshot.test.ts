import { describe, it, expect } from "vitest";
import { freezeSnapshot, findingId } from "./snapshot.js";
import type { Finding } from "./types.js";

const f = (over: Partial<Finding> = {}): Finding => ({
  ruleId: "title-missing", ruleVersion: 1, severity: "high", confidence: 1, title: "Pages without a <title>",
  recommendation: "Write a title.", templateKey: "/blog/*", urls: [{ url: "https://x.com/blog/a" }], ...over,
});
const meta = { projectName: "Demo <Site>", createdAt: "2026-12-09T00:00:00Z", isDemo: true };

describe("report snapshot v0", () => {
  it("finding ids are stable and independent of URL order", () => {
    const a = f({ urls: [{ url: "https://x.com/1" }, { url: "https://x.com/2" }] });
    const b = f({ urls: [{ url: "https://x.com/2" }, { url: "https://x.com/1" }] });
    expect(findingId(a)).toBe(findingId(b));
    expect(findingId(a)).not.toBe(findingId(f({ ruleVersion: 2 })));
  });

  it("freezes ids in severity order and produces the same snapshot id for the same input", () => {
    const low = f({ ruleId: "h1-missing", severity: "low", urls: [{ url: "https://x.com/n" }] });
    const crit = f({ severity: "critical" });
    const s1 = freezeSnapshot([low, crit], meta);
    const s2 = freezeSnapshot([crit, low], meta);
    expect(s1.snapshotId).toBe(s2.snapshotId);
    expect(s1.findingIds[0]).toBe(findingId(crit));
    expect(s1.findingIds).toHaveLength(2);
  });

  it("renders escaped HTML with the sample badge when is_demo", () => {
    const s = freezeSnapshot([f()], meta);
    expect(s.html).toContain("Demo &lt;Site&gt;");
    expect(s.html).toContain("Sample data");
    expect(s.html).not.toContain("<Site>");
  });

  it("omits the sample badge for real data", () => {
    const s = freezeSnapshot([f()], { ...meta, isDemo: false });
    expect(s.html).not.toContain("Sample data");
  });
});
