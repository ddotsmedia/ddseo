import { describe, it, expect, vi } from "vitest";
import { renderToString } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }), usePathname: () => "/" }));

import { AgencyIssues } from "./agency-issues";
import { ClientAuditView } from "./audit-view";

const issue = { key: "canonical|", ruleId: "canonical-x", templateKey: null, title: "Missing canonical", severity: "high", guide: "Add a canonical tag", clientCount: 2, totalAffected: 12, clients: [{ orgId: "a", name: "Client A", affected: 5, state: "open" }, { orgId: "b", name: "Client B", affected: 7, state: "open" }] };

describe("agency cross-client issues (C4b)", () => {
  it("lists the issue once with the shared fix and a checkbox per client", () => {
    const html = renderToString(<AgencyIssues org="o" locale="en" data={{ eligible: true, issues: [issue] }} canWrite />);
    expect(html.match(/data-testid="agency-issue"/g)?.length).toBe(1);
    expect(html).toContain("Add a canonical tag"); expect(html).toContain("Client A"); expect(html).toContain("Client B");
    expect(html.match(/type="checkbox"/g)?.length).toBe(2);
  });
  it("Arabic labels and a locked state for non-agency workspaces", () => {
    expect(renderToString(<AgencyIssues org="o" locale="ar" data={{ eligible: true, issues: [issue] }} canWrite />)).toContain("إنشاء الإجراءات");
    expect(renderToString(<AgencyIssues org="o" locale="en" data={{ eligible: false, issues: [] }} canWrite />)).toContain("agency-issues-locked");
  });
  it("the shared audit view shows the agency header when a brand is set (share link, print, client audit)", () => {
    const steps = ["crawl", "speed", "titles", "content", "links", "plan"].map((key) => ({ key, status: "no_data" as const, issueCount: 0, top: [], fix: null }));
    const html = renderToString(<ClientAuditView locale="en" audit={{ steps, plan: [], brand: { name: "Acme Agency", logo: null, colour: "#112233" } }} print={false} />);
    expect(html).toContain("Acme Agency"); expect(html).toContain("#112233"); expect(html).not.toContain("Print or save");
  });
});
