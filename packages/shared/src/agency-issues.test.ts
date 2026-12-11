import { describe, it, expect } from "vitest";
import { groupCrossIssues, sharedFixGuide } from "./agency-issues.js";
import { auditFromFindings, AUDIT_TEXT } from "./c4a.js";

const row = (org: string, rule: string, sev: string, n: number) => ({ client_org_id: org, client_name: org, finding_id: `f-${org}-${rule}`, project_id: "p", rule_id: rule, template_key: null, severity: sev, affected_count: n, state: "open", title: null });
describe("agency cross-client issues (C4b)", () => {
  it("groups the same rule across clients, worst severity wins, biggest group first", () => {
    const g = groupCrossIssues([row("a", "title-missing", "low", 2), row("b", "title-missing", "high", 3), row("c", "title-missing", "medium", 1), row("a", "redirect-chain", "critical", 9)]);
    expect(g.map((x) => x.ruleId)).toEqual(["title-missing", "redirect-chain"]);
    expect(g[0]).toMatchObject({ clientCount: 3, totalAffected: 6, severity: "high" });
  });
  it("shared fix guide uses the plain fix text, with an Arabic variant and a safe fallback", () => {
    expect(sharedFixGuide("title-missing", AUDIT_TEXT, "en")).toMatch(/title/i);
    expect(sharedFixGuide("title-missing", AUDIT_TEXT, "ar")).toMatch(/عنوان/);
    expect(sharedFixGuide("unknown-rule", AUDIT_TEXT, "en")).toMatch(/evidence/);
  });
  it("six-step audit from raw findings: unmeasured speed is no_data, never ok or zero", () => {
    const a = auditFromFindings([{ rule_id: "title-missing", severity: "high", affected_count: 4 }], { crawl: true, speed: null }, "en");
    expect(a.steps.find((s) => s.key === "speed")!.status).toBe("no_data");
    expect(a.steps.find((s) => s.key === "titles")).toMatchObject({ status: "issues", issueCount: 1 });
    expect(auditFromFindings([], { crawl: false, speed: null }, "ar").steps.find((s) => s.key === "crawl")!.status).toBe("no_data");
  });
});
